import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { access, constants, lstat, mkdir, mkdtemp, open, realpath, rename, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { EditorReceipt } from './protocol.js'

const LIMIT = 1024 * 1024
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
class EditorError extends Error {}
function bad(message: string): never { throw new EditorError(message) }
const localDrive = (path: unknown): path is string => typeof path === 'string' && /^[A-Za-z]:[\\/]/.test(path)
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const validSessionId = (id: unknown): id is SessionId => typeof id === 'string' && /^[\w.:-]{1,160}$/.test(id)

const SESSION = 'default.cuda-session'
const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
const decode = (bytes: Buffer, ignoreBOM = true) => new TextDecoder('utf-8', { fatal: true, ignoreBOM }).decode(bytes)
type OwnedFiles = Map<string, BigIntStats>

async function privateFile(path: string) {
  const info = await lstat(path, { bigint: true })
  if (!info.isFile() || info.nlink !== 1n || await realpath(path) !== path) bad('草稿目录内的文件不是独立的普通文件。')
  return info
}

async function boundedFile(path: string, limit: number) {
  const before = await privateFile(path)
  if (before.size > limit) bad('草稿或退出记录超过大小限制。')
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

export async function readCudaDraft(settings: string, draft: string, owned: OwnedFiles = new Map()) {
  const history = await boundedFile(join(settings, 'history.json'), LIMIT)
  const historyData: unknown = JSON.parse(decode(history.bytes, false))
  if (!record(historyData) || historyData.session !== SESSION) bad('关闭时未使用本轮默认会话；不跟随其他会话路径。')
  const path = join(settings, SESSION)
  // JSON can escape one UTF-8 byte as six ASCII bytes; leave room for native metadata.
  const snapshot = await boundedFile(path, 7 * LIMIT)
  if (snapshot.info.mtimeNs < history.info.mtimeNs) bad('会话快照早于关闭记录，不能作为回执。')
  const session: unknown = JSON.parse(decode(snapshot.bytes, false))
  const tab = record(session) ? session['000'] : undefined
  if (!record(session) || !record(tab) || Object.keys(session).some(k => !['000', 'groups', 'grp', 'tab_index', 'panels'].includes(k)) || tab.file !== draft || tab.kind !== '' || Object.hasOwn(tab, 'pair')) bad('请只保留原草稿标签，直接关闭整扇窗口；不能回填其他标签、配对标签或另存的文件。')
  let text: string
  if (tab.modified === true && typeof tab.text === 'string') {
    text = tab.text // Includes the legitimate empty dirty buffer. Never fall back to disk here.
  } else if (tab.modified === false && !Object.hasOwn(tab, 'text')) {
    if (tab.enc !== 'UTF-8' && tab.enc !== 'UTF-8 with BOM') bad('已保存草稿不是可确认的 UTF-8 编码。')
    const disk = await boundedFile(draft, LIMIT + 3)
    if (disk.info.mtimeNs > snapshot.info.mtimeNs) bad('草稿文件在退出记录之后被修改。')
    text = decode(disk.bytes)
    if (tab.enc === 'UTF-8 with BOM') {
      if (!text.startsWith('\uFEFF')) bad('已保存草稿缺少记录中的 UTF-8 签名。')
      text = text.slice(1) // Strip only the signature; a second U+FEFF is user text.
    }
    owned.set(draft, disk.info)
  } else bad('关闭记录未包含可确认的草稿正文；不会使用上次保存的文件。')
  if (!text.isWellFormed() || Buffer.byteLength(text) > LIMIT) bad('只支持不超过 1 MiB 的 Unicode 纯文本。')
  owned.set(path, snapshot.info)
  return text
}

// Only the normal window rectangle crosses edit rounds; a history/session file never does.
const validRect = (value: unknown): value is string => typeof value === 'string' && /^-?\d{1,6},-?\d{1,6},[1-9]\d{0,5},[1-9]\d{0,5}$/.test(value)
export function windowGeometry(file: string) {
  let pending = Promise.resolve()
  return {
    async restore(settings: string) {
      await pending
      try {
        const rect = decode((await boundedFile(file, 32)).bytes)
        if (validRect(rect)) await writeFile(join(settings, 'history.json'), JSON.stringify({ pos: { main: rect } }), { flag: 'wx', mode: 0o600 })
      } catch { /* First run or unavailable preference: use the editor default. */ }
    },
    remember(settings: string) {
      // Preserve close order even when two conversations finish together.
      pending = pending.then(async () => {
        const data = JSON.parse(decode((await boundedFile(join(settings, 'history.json'), LIMIT)).bytes, false))
        const rect: unknown = data?.pos?.main
        if (!validRect(rect)) return
        await mkdir(dirname(file), { recursive: true })
        const temp = `${file}.${randomUUID()}`
        await writeFile(temp, rect, { flag: 'wx', mode: 0o600 })
        try { await rename(temp, file) } finally { await unlink(temp).catch(() => {}) }
      }).catch(() => { /* A window preference must never prevent returning a draft. */ })
      return pending
    },
  }
}
const geometry = windowGeometry(join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'dsh-external-editor', 'window-rect'))

export interface EditorConfig { executable?: string }

export async function preflight(config: EditorConfig, cwd: unknown, platform = process.platform) {
  if (platform !== 'win32') bad('外部编辑只支持 Windows；请在本机 Windows 上打开此对话。')
  if (!localDrive(cwd)) bad('请将原会话的工作目录切换到本机盘符下的绝对路径。')
  if (!(await stat(cwd).catch(() => null))?.isDirectory()) bad('请确认原会话的工作目录存在且可访问，或切换到可用目录。')
  const exe = config.executable || join(homedir(), 'Programs', 'cudatext', 'cudatext.exe')
  if (!localDrive(exe) || !/\.exe$/i.test(exe)) bad('请将插件 executable 设为本机 CudaText .exe 的绝对路径，不要填写命令行。')
  if (!(await stat(exe).catch(() => null))?.isFile()) bad('未找到可用的 CudaText 程序文件；请安装 CudaText 或修正插件 executable。')
  await access(exe, constants.R_OK).catch(() => bad('无法读取 CudaText 程序；请检查 executable 的文件权限。'))
  return exe
}

export async function launchEditor(config: EditorConfig | string, cwd: string, draft: string) {
  const exe = typeof config === 'string' ? config : await preflight(config, cwd)
  // Never search for the executable in the conversation workspace, or pass Host secrets to it.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(systemroot|windir|comspec|temp|tmp|userprofile|homedrive|homepath|appdata|localappdata|programfiles(?:\(x86\))?|commonprogramfiles|path|username|lang)$/i.test(k)))
  const settings = join(dirname(draft), 'settings'), user = join(settings, 'user.json')
  await mkdir(settings)
  await writeFile(user, JSON.stringify({ ui_reopen_session: true, ui_reopen_session_cmdline: true, ui_auto_save_session: true, ui_session_save_interval: 0, ui_backup_sessions: 0, ui_history_disabled: 'U' }), { flag: 'wx', mode: 0o600 })
  const owned = new Map([[user, await privateFile(user)]])
  await geometry.restore(settings)
  const args = ['-n', `-s=${settings}`, cwd, draft]
  await new Promise<void>((resolve, reject) => {
    const child = spawn(exe, args, { cwd: dirname(exe), env, shell: false, stdio: 'ignore' })
    child.once('error', () => reject(new EditorError('无法启动 CudaText；请检查 executable 和运行权限。')))
    child.once('close', code => code === 0 ? resolve() : reject(new EditorError('CudaText 异常退出；请重试并正常关闭整扇窗口。')))
  })
  await geometry.remember(settings)
  return { text: await readCudaDraft(settings, draft, owned), owned }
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
type Launch = (cwd: string, draft: string, result: string) => Promise<{ text?: string; owned?: OwnedFiles } | void>
type EditorOptions = { workspace(id: SessionId): Promise<Workspace> | Workspace; temp?: string } & (
  | { check?: undefined; launch: Launch }
  | { check(cwd: string): Promise<string> | string; launch?: (exe: string, ...args: Parameters<Launch>) => ReturnType<Launch> }
)
interface Row { view: EditorReceipt; dir?: string; owned: OwnedFiles; pending?: Promise<EditorReceipt> }

// Retain the receipt until the original composer confirms the replacement.
export function createEditor(options: EditorOptions) {
  const { workspace, temp = tmpdir() } = options
  const rows = new Map<SessionId, Row>()
  async function run(row: Row, { cwd, title }: Workspace, launch: Launch) {
    try {
      row.dir = await mkdtemp(join(await realpath(temp), 'dsh-editor-'))
      const stem = (title ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80).replace(/[\uD800-\uDBFF]$|[ .]+$/g, '') || '未命名对话'
      const device = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i.test(stem)
      const draft = join(row.dir, `${device ? '_' : ''}${stem}.md`), result = join(row.dir, 'result.txt')
      // Give the decoder a real signature, even when the first character of the draft itself is U+FEFF.
      await writeFile(draft, '\uFEFF' + row.view.base, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      const original = await privateFile(draft)
      const receipt = await launch(cwd, draft, result)
      row.owned = new Map([[draft, original], ...(receipt?.owned ?? [])])
      let text = receipt?.text
      if (text === undefined) { // Injected launchers may supply a standalone UTF-8 receipt instead.
        const file = await boundedFile(result, LIMIT)
        text = decode(file.bytes)
        row.owned.set(result, file.info)
      }
      row.view = { ...row.view, state: 'ready', text }
    } catch (err) {
      const reason = err instanceof EditorError ? err.message : '无法创建或验证本轮草稿；请检查临时目录权限，并正常关闭 CudaText 整扇窗口。'
      row.view = { ...row.view, state: 'error', error: reason + (row.dir ? ` 可在系统临时目录的 ${basename(row.dir)} 中恢复草稿。` : '') }
    }
  }
  return async function dispatch(input: unknown): Promise<EditorReceipt | null> {
    const { op, sessionId, id, base, revision } = record(input) ? input : {}
    if (!validSessionId(sessionId)) bad('无效的会话标识。')
    const row = rows.get(sessionId)
    if (op === 'status') return row?.pending?.catch(() => null) ?? row?.view ?? null
    if (typeof id !== 'string' || !uuid.test(id)) bad('无效的编辑请求标识。')
    if (op === 'ack') {
      if (!row || row.view.id !== id || row.view.state === 'editing') bad('不能确认另一轮或尚未结束的编辑。')
      rows.delete(sessionId)
      if (row.view.state === 'ready' && row.dir !== undefined) {
        // Unknown project/session/backup data and files changed since validation may be unique. Leave them alone.
        for (const [path, before] of row.owned) {
          try { if (sameFile(before, await privateFile(path))) await unlink(path) } catch { /* already gone or no longer owned */ }
        }
        await rmdir(join(row.dir, 'settings')).catch(() => {})
        await rmdir(row.dir).catch(() => {})
      }
      return null
    }
    if (op !== 'open' || typeof base !== 'string' || !base.isWellFormed() || Buffer.byteLength(base) > LIMIT || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) bad('只支持不超过 1 MiB 的纯文本草稿。')
    if (row) {
      if (row.view.id === id && row.view.base === base && row.view.revision === revision) return row.pending ?? row.view
      bad('此对话已有一个外部编辑请求。')
    }
    if (rows.size >= 32) bad('已有 32 个未完成的外部编辑请求，请先返回原会话处理结果。')
    const next: Row = { view: { sessionId, id, base, revision, state: 'editing' }, owned: new Map() }
    rows.set(sessionId, next) // Reserve before the first await: a double-click cannot open two windows.
    next.pending = (async () => {
      try {
        const info = await workspace(sessionId)
        if (options.check) {
          const exe = await options.check(info?.cwd)
          const launch = options.launch ?? launchEditor
          void run(next, info, (cwd, draft, result) => launch(exe, cwd, draft, result))
        } else {
          if (!info?.cwd || !isAbsolute(info.cwd)) bad('原会话的工作目录不可用。')
          void run(next, info, options.launch)
        }
        return next.view
      } catch (err) {
        rows.delete(sessionId)
        if (err instanceof EditorError) throw err
        bad('无法读取原会话的工作目录；请重新打开原对话并检查目录。')
      } finally { delete next.pending }
    })()
    return next.pending
  }
}
