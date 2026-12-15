import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createEditor, editorRoute, preflight, readCudaDraft, windowGeometry } from './editor.js'
import { apply } from './index.js'

test('native whole-window receipt: never guess missing, ambiguous or discarded text', async t => {
  const settings = await mkdtemp(join(tmpdir(), 'dsh-native-test-'))
  t.after(() => rm(settings, { recursive: true, force: true }))
  const draft = join(settings, 'draft.md'), session = 'default.cuda-session'
  const history = name => writeFile(join(settings, 'history.json'), JSON.stringify({ session: name }))
  const receipt = data => writeFile(join(settings, session), JSON.stringify(data))
  const read = () => readCudaDraft(settings, draft)
  await writeFile(draft, '旧存盘')
  await history(session)
  const tab = { file: draft, kind: '', modified: true, text: '' }
  for (const text of ['', '\ufeff@目录/文件\r\n新稿\n  ', '保存后又改了🙂']) {
    await receipt({ '000': { ...tab, text } }); assert.equal(await read(), text)
  }
  for (const data of [{}, { '000': { ...tab, file: draft + '.other' } },
    { '000': { ...tab, text: undefined } }, { '000': { ...tab, text: null } },
    { '000': tab, '001': { ...tab, file: 'unrelated' } }, { '000': { ...tab, pair: tab } },
    { '000': { ...tab, text: 'x'.repeat(1024 * 1024 + 1) } }]) {
    await receipt(data); await assert.rejects(read())
  }
  const clean = enc => receipt({ '000': { file: draft, kind: '', modified: false, enc } })
  await clean('UTF-8'); assert.equal(await read(), '旧存盘')
  await writeFile(draft, '\ufeff\ufeff字'); await clean('UTF-8 with BOM'); assert.equal(await read(), '\ufeff字')
  await clean('UTF-8'); assert.equal(await read(), '\ufeff\ufeff字')
  await writeFile(draft, 'missing signature'); await clean('UTF-8 with BOM'); await assert.rejects(read())
  await clean('UTF-16 LE'); await assert.rejects(read())
  await receipt({ '000': tab }); await history('other.cuda-session'); await assert.rejects(read())
})

test('only the last normally closed window rectangle is shared, including after restart', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-window-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'prefs', 'window-rect'), geometry = windowGeometry(file)
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(name => mkdtemp(join(root, name))))
  const history = dir => join(dir, 'history.json')
  await geometry.restore(a)
  await assert.rejects(readFile(history(a)), { code: 'ENOENT' })
  const save = (dir, main) => writeFile(history(dir), JSON.stringify({ session: 'private', pos: { main }, secret: 'draft' }))
  await save(a, '30,30,1024,800'); await save(b, '-1920,-40,900,700')
  await Promise.all([geometry.remember(a), geometry.remember(b), geometry.restore(c)])
  assert.deepEqual(JSON.parse(await readFile(history(c))), { pos: { main: '-1920,-40,900,700' } })
  await save(b, '30,40,0,800'); await geometry.remember(b)
  assert.equal(await readFile(file, 'utf8'), '-1920,-40,900,700')
  await rm(history(c)); await windowGeometry(file).restore(c)
  assert.deepEqual(JSON.parse(await readFile(history(c))), { pos: { main: '-1920,-40,900,700' } })
  await writeFile(file, 'not a rectangle'); await rm(history(c)); await geometry.restore(c)
  await assert.rejects(readFile(history(c)), { code: 'ENOENT' })
})

test('local owner route: require an exact loopback origin even for a valid operation', async () => {
  const origin = 'http://127.0.0.1:1489'
  const headers = { origin, host: '127.0.0.1:1489', 'x-dsh-external-editor': '1', 'content-type': 'application/json' }
  let calls = 0
  async function status(change, remote = false, bind = origin) {
    const actual = new Headers(headers)
    for (const [name, value] of Object.entries(change)) value === null ? actual.delete(name) : actual.set(name, value)
    const request = new Request('http://dsh.internal/api/external-editor', { method: 'POST', headers: actual, body: '{}' })
    return (await editorRoute(request, bind, remote, () => ++calls)).status
  }
  assert.equal(await status({}), 200)
  for (const change of [{ origin: 'https://example.org' }, { host: 'example.org' }, { 'x-dsh-external-editor': '' }, { 'content-type': 'text/plain' }]) assert.equal(await status(change), 403)
  assert.equal(await status({}, true), 403)
  assert.equal(await status({}, false, 'http://0.0.0.0:1489'), 403)
  // Desktop validates dsh-app://app, then strips Origin and Sec-Fetch-Site before forwarding.
  const desktop = { origin: null, 'x-dsh-external-editor': 'desktop', cookie: 'test-only=fixture' }
  assert.equal(await status(desktop), 200)
  for (const change of [{ origin: null }, { ...desktop, origin: 'null' }, { ...desktop, origin: 'https://example.org' },
    { ...desktop, cookie: null }, { ...desktop, authorization: 'test-only' }, { ...desktop, 'sec-fetch-site': 'cross-site' }, { ...desktop, host: 'localhost:9999' }, { ...desktop, 'content-type': 'text/plain' }]) assert.equal(await status(change), 403)
  assert.equal(await status(desktop, true), 403)
  const invalid = new Request(origin, { method: 'POST', headers, body: 'private malformed body' })
  const reply = await editorRoute(invalid, origin, false, () => ++calls)
  assert.equal(reply.status, 400); assert.doesNotMatch(await reply.text(), /private/)
  assert.equal(calls, 2)
})

test('return only the original session’s live result, including empty text; never substitute a saved file', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-editor-test-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const pending = new Map()
  const titles = { A: '本周/计划', B: '本周/计划', C: 'CON.log' }, dirs = new Set()
  const names = { A: '本周_计划.md', B: '本周_计划.md', C: '_CON.log.md', D: '未命名对话.md' }
  const dispatch = createEditor({ temp, workspace: async id => ({ cwd: temp, title: titles[id] }), launch: async (cwd, draft, result) => {
    assert.equal(cwd, temp)
    const bytes = await readFile(draft)
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    const base = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    assert.equal(basename(draft), names[base[0]])
    assert.equal(dirname(dirname(draft)), temp)
    assert.ok(!dirs.has(dirname(draft))); dirs.add(dirname(draft))
    await writeFile(draft, 'last save, not the screen')
    await new Promise(resolve => pending.set(base, async bytes => {
      if (bytes !== undefined) await writeFile(result, bytes)
      resolve()
    }))
  } })
  const status = (sessionId) => dispatch({ op: 'status', sessionId })
  async function until(f) { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await wait(5) } assert.fail('editor state did not settle') }
  await assert.rejects(dispatch({ op: 'open', sessionId: 'A', id: randomUUID(), revision: -1, base: '' }))
  await assert.rejects(dispatch({ op: 'open', sessionId: 'A', id: randomUUID(), revision: 0, base: '字'.repeat(350000) }))
  await assert.rejects(dispatch({ op: 'open', sessionId: 'A', id: randomUUID(), revision: 0, base: '\ud800' }))
  const sessions = ['A', 'B', 'C', 'D'].map(sessionId => ({ sessionId, id: randomUUID(), base: sessionId + ': @文件.md\n', revision: 0, op: 'open' }))
  for (const input of sessions) {
    assert.equal((await dispatch(input)).state, 'editing')
    assert.equal((await dispatch(input)).id, input.id)
    await assert.rejects(dispatch({ ...input, id: randomUUID() }))
  }
  await until(() => pending.size === sessions.length)
  const cases = [[sessions[1], ''], [sessions[0], '\ufeff@中文\r\n\n  '], [sessions[3], Buffer.from([255])], [sessions[2], undefined]]
  for (const [input, text] of cases) {
    await pending.get(input.base)(text)
    const reply = await until(async () => { const r = await status(input.sessionId); return r.state !== 'editing' && r })
    assert.equal(reply.id, input.id)
    assert.equal(reply.state, typeof text === 'string' ? 'ready' : 'error')
    assert.equal(reply.text, typeof text === 'string' ? text : undefined)
    if (reply.state === 'error') {
      assert.match(reply.error, /系统临时目录的 dsh-editor-/)
      assert.ok(!reply.error.includes(temp))
    }
    await assert.rejects(dispatch({ ...input, op: 'ack', id: randomUUID() }))
    assert.deepEqual(await status(input.sessionId), reply)
    await dispatch({ ...input, op: 'ack' })
    assert.equal(await status(input.sessionId), null)
  }
})

const input = { op: 'open', sessionId: 'test', id: '128a4201-c195-4036-9181-cb65222669b1', revision: 3, base: 'private draft' }
const status = { op: 'status', sessionId: input.sessionId }
const ack = { ...input, op: 'ack' }
async function tempDir(t) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'editor-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('open rejects unsupported environments before creating drafts; neither errors nor status echo paths', async t => {
  const temp = await tempDir(t)
  let platform = 'linux', cwd = temp, executable = 'private-relative.exe'
  const dispatch = createEditor({ temp, workspace: () => ({ cwd }), check: cwd => preflight({ executable }, cwd, platform), launch: assert.fail })
  async function rejected(reason) {
    await assert.rejects(dispatch(input), e => reason.test(e.message) && !e.message.includes('private') && !e.message.includes(temp))
    assert.equal(await dispatch(status), null)
    assert.deepEqual(await readdir(temp), [])
  }
  await rejected(/Windows/)
  platform = 'win32'
  for (cwd of [undefined, '/mnt/work', 'C:relative', '\\\\server\\share', '\\\\?\\C:\\private']) await rejected(/盘符/)
  if (process.platform !== 'win32') return
  cwd = join(temp, 'private-missing'); await rejected(/目录存在/)
  cwd = temp; await rejected(/绝对路径/)
  executable = join(temp, 'private-missing.exe'); await rejected(/安装 CudaText/)
  executable = join(temp, 'folder.exe'); await mkdir(executable)
  await assert.rejects(dispatch(input), /程序文件/)
  assert.deepEqual(await readdir(temp), ['folder.exe'])
  cwd = process.execPath; await assert.rejects(dispatch(input), /目录存在/)
  assert.equal(await preflight({ executable: process.execPath }, temp), process.execPath)
})

test('simultaneous open and status wait for one check, one draft and one receipt', async t => {
  const temp = await tempDir(t), gate = Promise.withResolvers(), started = Promise.withResolvers(), receipt = Promise.withResolvers()
  let checks = 0, launches = 0
  const dispatch = createEditor({ temp, workspace: () => ({ cwd: temp, title: 'con' }), check: () => { checks++; return gate.promise },
    launch: (exe, cwd, draft) => { launches++; started.resolve({ exe, cwd, draft }); return receipt.promise } })
  const first = dispatch(input), duplicate = dispatch(input), recovery = dispatch(status)
  await assert.rejects(dispatch({ ...input, revision: 4 }), /已有/)
  await assert.rejects(dispatch(ack), /尚未结束/)
  assert.deepEqual(await readdir(temp), [])
  gate.resolve('checked.exe')
  for (const row of await Promise.all([first, duplicate, recovery])) assert.deepEqual(row, { sessionId: input.sessionId, id: input.id, revision: 3, base: input.base, state: 'editing' })
  const { exe, cwd, draft } = await started.promise
  assert.equal(exe, 'checked.exe'); assert.equal(cwd, temp); assert.equal(checks, 1); assert.equal(launches, 1)
  assert.equal(await readFile(draft, 'utf8'), '\uFEFF' + input.base)
  await writeFile(join(dirname(draft), 'unknown'), 'keep')
  receipt.resolve({ text: '' })
  let row
  for (let n = 0; n < 100; n++) { row = await dispatch(status); if (row.state === 'ready') break; await wait(5) }
  assert.equal(row.state, 'ready'); assert.equal(row.text, ''); assert.deepEqual(await dispatch(input), row)
  await dispatch(ack); assert.equal(await dispatch(status), null)
  assert.deepEqual(await readdir(dirname(draft)), ['unknown'])
})

test('failed preflight releases concurrent callers and permits a retry', async t => {
  const temp = await tempDir(t), gate = Promise.withResolvers()
  let calls = 0
  const started = Promise.withResolvers()
  const dispatch = createEditor({ temp, workspace: () => ++calls === 1 ? gate.promise : { cwd: temp },
    check: () => 'checked.exe', launch: async () => { started.resolve(); return { text: '' } } })
  const requests = [dispatch(input), dispatch(input)].map(p => assert.rejects(p, e => /重新打开/.test(e.message) && !e.message.includes('private')))
  const recovery = dispatch(status)
  gate.reject(new Error('private workspace details'))
  await Promise.all(requests); assert.equal(await recovery, null); assert.equal(calls, 1)
  assert.deepEqual(await readdir(temp), [])
  assert.equal((await dispatch(input)).state, 'editing'); assert.equal(calls, 2)
  await started.promise
})

test('launch restores the rectangle before spawning and remembers only a clean exit', async t => {
  const temp = await tempDir(t), prefs = join(temp, 'dsh-external-editor'), file = join(prefs, 'window-rect')
  // Isolate the production preference path; never touch the actual user's rectangle.
  const previous = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = temp
  let launchEditor
  try { ({ launchEditor } = await import('./editor.js?isolated-launch')) } finally {
    if (previous === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = previous
  }
  let started
  t.mock.method(childProcess, 'spawn', () => {
    const child = new childProcess.ChildProcess()
    started.resolve(child)
    return child
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  let rect = '0,0,900,600'
  await mkdir(prefs); await writeFile(file, rect)
  for (const code of [0, 1]) {
    const dir = join(temp, `round-${code}`), draft = join(dir, 'private.md'), session = 'default.cuda-session'
    const history = join(dir, 'settings', 'history.json')
    await mkdir(dir)
    started = Promise.withResolvers()
    const result = launchEditor(process.execPath, temp, draft)
    const child = await Promise.race([started.promise, result])
    assert.deepEqual(JSON.parse(await readFile(history, 'utf8')), { pos: { main: rect } })
    const moved = `${code},-42,1280,800`
    await writeFile(history, JSON.stringify({ session, pos: { main: moved }, recent: draft }))
    await writeFile(join(dir, 'settings', session), JSON.stringify({ '000': { file: draft, kind: '', modified: true, text: 'private' } }))
    child.emit('close', code)
    if (!code) { assert.equal((await result).text, 'private'); rect = moved }
    else await assert.rejects(result, /异常退出/)
    assert.equal(await readFile(file, 'utf8'), rect)
  }
})

test('host reads the session directory through a disposed observation instead of inspectSession', async () => {
  const missing = `C:\\__dsh_external_editor_missing_${randomUUID()}__`
  let route, observed = 0, disposed = 0
  const ctx = {
    sessionQuery: {
      async observeSession(id) {
        assert.equal(id, 'test')
        observed++
        return {
          projections: { values: { workingDirectory: missing, title: '项目/计划' } },
          [Symbol.dispose]() { disposed++ },
        }
      },
    },
    workingDirectory: { defaultDirectory: 'C:\\__dsh_external_editor_default__' },
    connection: { allowsRemoteAuthorities: false, fetch: { register(spec) { route = spec } } },
    webServer: { getOrigin: () => 'http://127.0.0.1:1489' },
  }
  apply(ctx, {})
  const origin = 'http://127.0.0.1:1489'
  const reply = await route.fetch(new Request('http://dsh.internal/api/external-editor', {
    method: 'POST',
    headers: { origin, host: '127.0.0.1:1489', 'x-dsh-external-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ ...input, sessionId: 'test', id: randomUUID(), base: '', revision: 0 }),
  }))
  const data = await reply.json()
  assert.equal(reply.status, 400)
  assert.doesNotMatch(data.error, /无法读取原会话的工作目录/)
  assert.match(data.error, /外部编辑只支持 Windows|请确认原会话的工作目录存在且可访问/)
  assert.equal(observed, 1)
  assert.equal(disposed, 1)
})
