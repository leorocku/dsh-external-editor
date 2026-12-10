import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createEditor, editorRoute, readCudaDraft, windowGeometry } from './editor.js'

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
    await assert.rejects(dispatch({ ...input, op: 'ack', id: randomUUID() }))
    assert.deepEqual(await status(input.sessionId), reply)
    await dispatch({ ...input, op: 'ack' })
    assert.equal(await status(input.sessionId), null)
  }
})
