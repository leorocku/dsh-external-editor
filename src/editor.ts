import { setTimeout as wait } from 'node:timers/promises'
import type { BigIntStats } from 'node:fs'
import { lstat, mkdtemp, open, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { EditorReceipt } from './protocol.js'
import { EditorError, bad, localDrive, type EditorAdapter, type EditorLauncher } from './editors.js'

const LIMIT = 1024 * 1024
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const validSessionId = (id: unknown): id is SessionId => typeof id === 'string' && /^[\w.:-]{1,160}$/.test(id)

const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
async function privateFile(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || await realpath(path) !== path) bad('草稿目录内的文件不是独立的普通文件。')
  return info
}

async function boundedFile(path: string, limit: number) {
  const before = await privateFile(path)
  if (before.size > limit) bad('草稿超过大小限制。')
  const file = await open(path, 'r')
  try {
    if (!sameFile(before, await file.stat({ bigint: true }))) bad('读取前草稿目录中的文件已更改。')
    // Never allocate/read beyond the limit, even if the file grows after stat().
    const bytes = Buffer.alloc(Number(before.size) + 1)
    let n = 0
    while (n < bytes.length) {
      const { bytesRead } = await file.read(bytes, n, bytes.length - n, n)
      if (!bytesRead) break
      n += bytesRead
    }
    if (n !== Number(before.size) || !sameFile(before, await file.stat({ bigint: true }))) bad('读取时草稿目录中的文件已更改。')
    return { bytes: bytes.subarray(0, n), info: before }
  } finally { await file.close() }
}

async function savedDraft(path: string) {
  const { bytes, info } = await boundedFile(path, LIMIT + 3)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (text.includes('\0') || Buffer.byteLength(text) > LIMIT) bad('请将草稿保存为不超过 1 MiB 的 UTF-8 纯文本。')
  if (!sameFile(info, await privateFile(path))) bad('读取期间草稿文件已被替换。')
  return { info, text }
}

export async function preflight(adapter: EditorAdapter, cwd: unknown, platform = process.platform): Promise<EditorLauncher> {
  if (platform !== 'win32') bad('外部编辑只支持 Windows；请在本机 Windows 上打开此对话。')
  if (!localDrive(cwd)) bad('请将原会话的工作目录切换到本机盘符下的绝对路径。')
  if (!(await stat(cwd).catch(() => null))?.isDirectory()) bad('请确认原会话的工作目录存在且可访问，或切换到可用目录。')
  return adapter.prepare(cwd)
}

export async function editorRoute(request: Request, bindOrigin: string, remoteEnabled: boolean, dispatch: (input: unknown) => unknown) {
  const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
  const origin = request.headers.get('origin')
  const bind = new URL(bindOrigin)
  const marker = request.headers.get('x-dsh-external-editor')
  // Desktop checks its renderer origin, strips Origin/Sec-Fetch-Site and authenticates with its own cookie.
  const desktop = marker === 'desktop' && origin === null && !request.headers.has('sec-fetch-site') && request.headers.has('cookie') && !request.headers.has('authorization')
  const web = marker === '1' && origin === bind.origin
  if (remoteEnabled !== false || !['127.0.0.1', '[::1]', 'localhost'].includes(bind.hostname)) return reply({ error: '请关闭远程访问，并从本机回环地址使用外部编辑。' }, 403)
  if ((!desktop && !web) || request.headers.get('host') !== bind.host || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply({ error: '请从本机同源的 DSH 页面或桌面应用重新打开外部编辑。' }, 403)
  try { return reply(await dispatch(await request.json())) }
  catch (err) { return reply({ error: err instanceof EditorError ? err.message : '请求无法处理，请刷新原对话后重试。' }, 400) }
}

interface Workspace { cwd: string; title?: string }
type EditorOptions = {
  workspace(id: SessionId): Promise<Workspace> | Workspace
  temp?: string
  /** 选择本轮外部编辑使用的编辑器适配器；阶段二可在这里叠加会话级覆盖。 */
  editor(sessionId: SessionId): EditorAdapter
}
interface Row {
  view: EditorReceipt; draft?: string; owned?: BigIntStats; pending?: Promise<EditorReceipt>
  reading?: Promise<void>; closing?: boolean
}

function filename(title: string | undefined, date = new Date()) {
  const stem = (title ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80).replace(/[\uD800-\uDBFF]$|[ .]+$/g, '') || '未命名'
  const device = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i.test(stem)
  const two = (n: number) => String(n).padStart(2, '0')
  const day = [date.getFullYear() % 100, date.getMonth()+1, date.getDate()].map(two).join('')
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('')
  return `${device ? '_' : ''}${stem}_${day}_${time}.md`
}

export function createEditor(options: EditorOptions) {
  const { workspace, temp = tmpdir() } = options
  const rows = new Map<SessionId, Row>()
  const unbound = new Set<SessionId>()
  async function refresh(row: Row) {
    if (!row.draft || row.closing || row.view.state !== 'editing') return
    if (row.reading) return row.reading
    const path = row.draft
    row.reading = (async () => {
      if (row.owned && sameFile(row.owned, await privateFile(path))) return
      // Let in-place truncation settle; a real zero-byte save is still valid.
      await wait(40)
      const saved = await savedDraft(path)
      if (!row.closing && row.owned && !sameFile(row.owned, saved.info)) {
        row.owned = saved.info
        row.view = { ...row.view, state: 'editing', text: saved.text }
      }
    })().catch(() => { /* Next status retries; never substitute an empty draft. */ }).finally(() => { delete row.reading })
    await row.reading
  }
  async function finish(row: Row, draft: string, normal: boolean) {
    row.closing = true
    await row.reading
    const { id, sessionId, revision, base } = row.view
    const origin = { id, sessionId, revision, base }
    if (normal) {
      for (const delay of [0, 100, 300]) {
        if (delay) await wait(delay)
        try {
          const { text, info } = await savedDraft(draft)
          row.owned = info
          row.view = { ...origin, state: 'ready', text }
          return
        } catch { /* Keep the file for recovery after the last attempt. */ }
      }
    }
    const reason = normal ? '关窗后仍无法读取 UTF-8 草稿。' : '外部编辑器异常退出，已保留当前输入内容。'
    row.view = { ...origin, state: 'error', error: `${reason} 可在系统临时目录的 ${basename(dirname(draft))} 中恢复草稿。` }
  }
  return async function dispatch(input: unknown): Promise<EditorReceipt | null> {
    const { op, sessionId, id, base, revision } = record(input) ? input : {}
    if (!validSessionId(sessionId)) bad('无效的会话标识。')
    const row = rows.get(sessionId)
    if (op === 'status') {
      if (row?.pending) return row.pending.catch(() => null)
      if (row) await refresh(row)
      return rows.get(sessionId)?.view ?? null
    }
    if (typeof id !== 'string' || !uuid.test(id)) bad('无效的编辑请求标识。')
    if (op === 'ack') {
      if (!row || row.view.id !== id || row.view.state === 'editing') bad('不能确认另一轮或尚未结束的编辑。')
      rows.delete(sessionId)
      if (row.view.state === 'ready' && row.draft && row.owned) {
        try {
          if (sameFile(row.owned, await privateFile(row.draft))) await unlink(row.draft)
          await rmdir(dirname(row.draft))
        } catch { /* Leave changed or unknown files alone. */ }
      }
      return null
    }
    if (op !== 'open' || typeof base !== 'string' || !base.isWellFormed() || Buffer.byteLength(base) > LIMIT || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) bad('只支持不超过 1 MiB 的纯文本草稿。')
    if (row) {
      if (row.view.id === id && row.view.base === base && row.view.revision === revision) return row.pending ?? row.view
      bad('此对话已有一个外部编辑请求。')
    }
    if (unbound.has(sessionId)) bad('上次启动的外部编辑器仍在运行，请先关闭该草稿窗口。')
    if (rows.size + unbound.size >= 32) bad('已有 32 个未完成的外部编辑请求，请先返回原会话处理结果。')
    const next: Row = { view: { sessionId, id, base, revision, state: 'editing' } }
    rows.set(sessionId, next) // Reserve before the first await: a double-click cannot open two windows.
    next.pending = (async () => {
      try {
        const info = await workspace(sessionId)
        if (!info?.cwd || !isAbsolute(info.cwd)) bad('原会话的工作目录不可用，请切换到本机盘符下的绝对路径。')
        const launcher = await preflight(options.editor(sessionId), info.cwd)
        const dir = await mkdtemp(join(await realpath(temp), 'dsh-editor-'))
        const draft = join(dir, filename(info.title))
        await writeFile(draft, '\uFEFF' + base, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        next.draft = draft
        next.owned = await privateFile(draft)
        const { closed } = await launcher.launch(draft)
        void closed.then(normal => finish(next, draft, normal), () => finish(next, draft, false))
        return next.view
      } catch (err) {
        rows.delete(sessionId)
        if (err instanceof EditorError && err.unbound) {
          unbound.add(sessionId)
          void err.unbound.then(() => unbound.delete(sessionId))
        }
        if (err instanceof EditorError) throw err
        bad('无法读取原会话的工作目录；请重新打开原对话并检查目录。')
      } finally { delete next.pending }
    })()
    return next.pending
  }
}
