import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createEditor, editorRoute, preflight } from './editor.js'
import { createCudaTextAdapter, createSublimeAdapter, EditorError } from './editors.js'
import { apply, Config } from './index.js'

function fakeAdapter(launch, check) {
  return {
    id: 'cudatext', name: 'CudaText',
    async prepare(cwd) {
      if (check) await check(cwd)
      return { launch: draft => launch(cwd, draft) }
    },
  }
}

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

test('same names stay isolated, saves are visible before reverse close and snapshots never count', async t => {
  const temp = await tempDir(t), windows = []
  const dispatch = createEditor({ temp, workspace: () => ({ cwd: temp, title: 'CON.log/计划' }),
    editor: () => fakeAdapter(async (cwd, draft) => {
      const exit = Promise.withResolvers()
      windows.push({ draft, exit, cwd })
      return { closed: exit.promise }
    }) })
  for (const base of ['字'.repeat(350000), '\ud800']) await assert.rejects(dispatch({ ...input, base }))
  await assert.rejects(dispatch({ ...input, revision: -1 }))
  const other = { ...input, sessionId: 'other', id: randomUUID() }
  await dispatch(input); await dispatch(other)
  const [a,b] = windows
  assert.notEqual(dirname(a.draft), dirname(b.draft))
  assert.equal(a.cwd, temp)
  assert.match(basename(a.draft), /^_CON\.log_计划_\d{6}_\d{6}\.md$/)
  assert.deepEqual(await readdir(dirname(a.draft)), [basename(a.draft)])
  await writeFile(join(dirname(a.draft), 'default.cuda-session'), '{"000":{"text":"ignored"}}')
  for (const text of ['AB','ABC','', '\ufeff中文\n']) {
    await writeFile(a.draft, text ? '\ufeff'+text : '')
    const row = await dispatch(status)
    assert.equal(row.state, 'editing'); assert.equal(row.text, text)
    await assert.rejects(dispatch(ack))
  }
  b.exit.resolve(true)
  assert.equal((await final(dispatch, other.sessionId)).text, input.base)
  assert.equal((await dispatch(status)).state, 'editing')
  await writeFile(a.draft,'latest'); a.exit.resolve(true)
  assert.equal((await final(dispatch)).text, 'latest')
  await assert.rejects(dispatch({ ...ack, id: other.id }))
  await dispatch(ack); assert.deepEqual(await readdir(dirname(a.draft)), ['default.cuda-session'])
})

async function final(dispatch, sessionId = input.sessionId) {
  for (let i=0; i<200; i++) {
    const row = await dispatch({ op:'status', sessionId })
    if (row.state !== 'editing') return row
    await wait(10)
  }
  assert.fail('no final receipt')
}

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
  const dispatch = createEditor({
    temp, workspace: () => ({ cwd }),
    editor: () => ({ id: 'cudatext', name: 'CudaText', prepare: cwd => preflight(createCudaTextAdapter(() => executable), cwd, platform) }),
  })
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
  await assert.rejects(preflight(createCudaTextAdapter(() => process.execPath), temp), /cudatext\.exe/)
})

test('auto-detects CudaText from the registry without a hash check when executable is unset', async t => {
  if (process.platform !== 'win32') return
  const temp = await tempDir(t), exe = join(temp, 'cudatext.exe')
  await writeFile(exe, 'stub')
  const calls = []
  t.mock.method(childProcess, 'execFile', (_, args, opts, cb) => {
    const script = args[args.length - 1]
    calls.push(script)
    cb(null, exe + '\r\n')
  })
  syncBuiltinESMExports(); t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  await preflight(createCudaTextAdapter(), temp)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('App Paths'))
})

test('caches the auto-detected editor across opens and re-detects after it disappears', async t => {
  if (process.platform !== 'win32') return
  const temp = await tempDir(t), first = join(temp, 'first'), second = join(temp, 'second')
  await mkdir(first); await mkdir(second)
  const one = join(first, 'cudatext.exe'), two = join(second, 'cudatext.exe')
  await writeFile(one, 'stub')
  let found = one, calls = 0
  t.mock.method(childProcess, 'execFile', (_, __, ___, cb) => {
    calls++
    cb(null, found + '\r\n')
  })
  syncBuiltinESMExports(); t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const adapter = createCudaTextAdapter()
  await preflight(adapter, temp)
  await preflight(adapter, temp)
  assert.equal(calls, 1)
  await rm(one)
  await writeFile(two, 'stub'); found = two
  await preflight(adapter, temp)
  assert.equal(calls, 2)
})

test('auto-detects Sublime Text from its registry entry when executable is unset', async t => {
  if (process.platform !== 'win32') return
  const temp = await tempDir(t), exe = join(temp, 'sublime_text.exe')
  await writeFile(exe, 'stub')
  const calls = []
  t.mock.method(childProcess, 'execFile', (_, args, opts, cb) => {
    const script = args[args.length - 1]
    calls.push(script)
    cb(null, exe + '\r\n')
  })
  syncBuiltinESMExports(); t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  await preflight(createSublimeAdapter(), temp)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('Sublime'))
})

test('Sublime Text launches a new window and closes when the window disappears', async t => {
  if (process.platform !== 'win32') return
  const temp = await tempDir(t), exe = join(temp, 'sublime_text.exe'), draft = join(temp, '草稿.md')
  await writeFile(exe, 'stub')
  const spawns = []
  let watcher
  t.mock.method(childProcess, 'spawn', (bin, args, opts) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stdout.setEncoding = () => {}
    child.kill = () => {}
    if (bin === exe) child.pid = 4321
    else watcher = child
    spawns.push({ bin, args, opts })
    return child
  })
  syncBuiltinESMExports(); t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const launcher = await preflight(createSublimeAdapter(() => exe), temp)
  const pending = launcher.launch(draft)
  await wait(0)
  assert.equal(spawns.length, 2)
  assert.equal(spawns[0].bin, exe)
  assert.deepEqual(spawns[0].args, ['-n', draft])
  let done
  watcher.stdout.emit('data', 'BOUND\r\n')
  const { closed } = await pending
  void closed.then(value => { done = value })
  await wait(0)
  assert.equal(done, undefined)
  watcher.emit('close', 0)
  assert.equal(await closed, true)
})

test('launch uses only verified flags and the session cwd; early exit is not a window receipt', async t => {
  const temp = await tempDir(t), exe = join(temp, 'cudatext.exe'), draft = join(temp, '草稿.md')
  await writeFile(exe, 'stub')
  let call
  t.mock.method(childProcess, 'spawn', (exe,args,opts) => {
    call = {exe,args,opts}
    const child = new childProcess.ChildProcess()
    queueMicrotask(() => child.emit('close',0))
    return child
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const launcher = await preflight(createCudaTextAdapter(() => exe), temp)
  await assert.rejects(launcher.launch(draft), /窗口/)
  assert.deepEqual(call.args,['-n','-nsl','-nss','-nh',draft]); assert.equal(call.opts.cwd,temp)
  assert.deepEqual(await readdir(temp), ['cudatext.exe'])
})

test('failed window binding keeps the session reserved until the orphan exits, without locking input', async t => {
  const temp = await tempDir(t), orphan = Promise.withResolvers()
  let launches = 0
  const dispatch = createEditor({ temp, workspace: () => ({ cwd: temp }), editor: () => ({
    id: 'cudatext', name: 'CudaText',
    async prepare() {
      return { launch: async () => {
        launches++
        if (launches === 1) throw new EditorError('无法确认 CudaText 独立窗口；请检查权限。', orphan.promise)
        return { closed: Promise.resolve(true) }
      } }
    },
  }) })
  await assert.rejects(dispatch(input),/窗口/); assert.equal(await dispatch(status),null)
  await assert.rejects(dispatch({...input,id:randomUUID()}), /仍在运行/)
  orphan.resolve(false); await wait(0)
  assert.equal((await dispatch({ ...input, id: randomUUID() })).state, 'editing')
  assert.equal(launches, 2)
})

test('simultaneous open and status wait for one check, one draft and one receipt', async t => {
  const temp = await tempDir(t), gate = Promise.withResolvers(), started = Promise.withResolvers(), receipt = Promise.withResolvers()
  let checks = 0, launches = 0
  const dispatch = createEditor({ temp, workspace: () => ({ cwd: temp, title: 'con' }), editor: () => ({
    id: 'cudatext', name: 'CudaText',
    async prepare(cwd) {
      checks++
      await gate.promise
      return { launch: draft => { launches++; started.resolve({ cwd, draft }); return { closed: receipt.promise } } }
    },
  }) })
  const first = dispatch(input), duplicate = dispatch(input), recovery = dispatch(status)
  await assert.rejects(dispatch({ ...input, revision: 4 }), /已有/)
  await assert.rejects(dispatch(ack), /尚未结束/)
  assert.deepEqual(await readdir(temp), [])
  gate.resolve()
  for (const row of await Promise.all([first, duplicate, recovery])) assert.deepEqual(row, { sessionId: input.sessionId, id: input.id, revision: 3, base: input.base, state: 'editing' })
  const { cwd, draft } = await started.promise
  assert.equal(cwd, temp); assert.equal(checks, 1); assert.equal(launches, 1)
  assert.equal(await readFile(draft, 'utf8'), '\uFEFF' + input.base)
  await writeFile(join(dirname(draft), 'unknown'), 'keep')
  await writeFile(draft, ''); receipt.resolve(true)
  let row
  for (let n = 0; n < 100; n++) { row = await dispatch(status); if (row.state === 'ready') break; await wait(5) }
  assert.equal(row.state, 'ready'); assert.equal(row.text, ''); assert.deepEqual(await dispatch(input), row)
  await dispatch(ack); assert.equal(await dispatch(status), null)
  assert.deepEqual(await readdir(dirname(draft)), ['unknown'])
})

for (const normal of [true,false]) test(`retry failed reads, retain recovery file on ${normal ? 'final failure' : 'crash'}`, async t => {
  const temp = await tempDir(t), exit = Promise.withResolvers()
  let file
  const dispatch = createEditor({ temp, workspace: () => ({ cwd: temp }), editor: () => fakeAdapter(async (_, draft) => {
    file = draft; return { closed: exit.promise }
  }) })
  await dispatch(input)
  assert.match(basename(file), /^未命名_\d{6}_\d{6}\.md$/)
  await writeFile(file, 'AB'); assert.equal((await dispatch(status)).text,'AB')
  await writeFile(file, Buffer.from([255])); assert.equal((await dispatch(status)).text,'AB')
  await writeFile(file,'ABC'); assert.equal((await dispatch(status)).text,'ABC')
  const last = Buffer.from(normal ? [255] : 'not synchronized')
  await writeFile(file,last); exit.resolve(normal)
  const result = await final(dispatch)
  assert.equal(result.state,'error'); assert.equal(result.text,undefined)
  assert.match(result.error,normal ? /无法读取/ : /异常退出/); assert.ok(result.error.includes(basename(dirname(file))))
  await dispatch(ack); assert.deepEqual(await readFile(file),last)
})

test('failed preflight releases concurrent callers and permits a retry', async t => {
  const temp = await tempDir(t), gate = Promise.withResolvers()
  let calls = 0
  const started = Promise.withResolvers()
  const dispatch = createEditor({ temp, workspace: () => ++calls === 1 ? gate.promise : { cwd: temp },
    editor: () => fakeAdapter(async () => { started.resolve(); return { closed: Promise.resolve(true) } }) })
  const requests = [dispatch(input), dispatch(input)].map(p => assert.rejects(p, e => /重新打开/.test(e.message) && !e.message.includes('private')))
  const recovery = dispatch(status)
  gate.reject(new Error('private workspace details'))
  await Promise.all(requests); assert.equal(await recovery, null); assert.equal(calls, 1)
  assert.deepEqual(await readdir(temp), [])
  assert.equal((await dispatch(input)).state, 'editing'); assert.equal(calls, 2)
  await started.promise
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
  apply(ctx, {
    editor: { get: () => 'cudatext' },
    cudatextExecutable: { get: () => undefined },
    sublimeExecutable: { get: () => undefined },
  })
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

function hostRoute(config, cwd) {
  let route
  const ctx = {
    sessionQuery: {
      async observeSession() {
        return {
          projections: { values: { workingDirectory: cwd, title: '项目/计划' } },
          [Symbol.dispose]() {},
        }
      },
    },
    workingDirectory: { defaultDirectory: cwd },
    connection: { allowsRemoteAuthorities: false, fetch: { register(spec) { route = spec } } },
    webServer: { getOrigin: () => 'http://127.0.0.1:1489' },
  }
  apply(ctx, config)
  return async body => {
    const reply = await route.fetch(new Request('http://dsh.internal/api/external-editor', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:1489', host: '127.0.0.1:1489', 'x-dsh-external-editor': '1', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
    return { status: reply.status, data: await reply.json() }
  }
}

test('editor selection defaults to CudaText, honors Sublime Text, and rejects unknown editors', async t => {
  if (process.platform !== 'win32') return
  const temp = await tempDir(t), missing = join(temp, 'missing.exe')
  const open = { ...input, id: randomUUID(), sessionId: 'test', base: '', revision: 0 }
  const cuda = await hostRoute(Config({ cudatextExecutable: missing }), temp)(open)
  assert.equal(cuda.status, 400); assert.match(cuda.data.error, /CudaText/)
  const sublime = await hostRoute(Config({ editor: 'sublime', sublimeExecutable: missing }), temp)({ ...open, id: randomUUID() })
  assert.equal(sublime.status, 400); assert.match(sublime.data.error, /Sublime Text/)
  const unknown = await hostRoute(Config({ editor: 'weird' }), temp)({ ...open, id: randomUUID() })
  assert.equal(unknown.status, 400); assert.match(unknown.data.error, /不支持的外部编辑器：weird/)
  const parsed = Config({ executable: join(temp, 'old.exe') })
  assert.equal(parsed.editor.get(), 'cudatext')
  assert.equal(parsed.cudatextExecutable.get(), undefined)
  assert.equal(parsed.sublimeExecutable.get(), undefined)
})
