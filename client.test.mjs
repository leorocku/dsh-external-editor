import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'

const code = await readFile(new URL('./client.js', import.meta.url), 'utf8')
const settle = () => new Promise(resolve => setImmediate(resolve))
// Exercise the shipped loader entry, handlers and effects; no Desktop/profile or React installation needed.
function harness(location = { protocol: 'dsh-app:', host: 'app' }, reply, crypto = { randomUUID }) {
  const receipts = new Map()
  let button, shortcut, active, failAck, writes = 0, id = 0, configPage
  const timers = new Map(), cleanup = [], doc = {}, calls = [], sessions = new Map()
  const config = { status: 'ready', value: { editor: 'cudatext', cudatextExecutable: '', sublimeExecutable: '' }, revision: 1, writable: true }
  const mutations = [], configListeners = new Set()
  const configForm = {
    getSnapshot: () => config,
    subscribe(listener) { configListeners.add(listener); return () => configListeners.delete(listener) },
    async mutate(ops, revision) { mutations.push({ ops, revision }); return true },
  }
  const react = {
    createElement(tag, props, ...children) { if (props?.ref) props.ref.current = active.button; return { tag, props, children } },
    useRef() { return active.hooks[active.i++] ??= { current: null } }, useCallback: fn => fn, useSyncExternalStore(_, getSnapshot) { return getSnapshot?.() },
    useState(initial) {
      const i = active.i++, m = active
      if (!(i in m.hooks)) m.hooks[i] = typeof initial === 'function' ? initial() : initial
      return [m.hooks[i], value => { m.hooks[i] = typeof value === 'function' ? value(m.hooks[i]) : value }]
    },
    useEffect(fn, deps) {
      const i = active.i++, hook = active.hooks[i]
      if (hook && deps?.every((d, j) => Object.is(d, hook.deps?.[j]))) return
      const m = active; m.effects.push(() => { hook?.release?.(); m.hooks[i] = { deps, release: fn() } })
    },
  }
  react.useLayoutEffect = react.useEffect
  const ctx = { effect(fn) { cleanup.push(fn()) }, shortcuts: { register(o) { shortcut = o } },
    slots: { inject(_, f) { f() }, entries: () => [{ store: { spec: { persist: 'dsh.conversation' } } }],
      register(o, component) {
        if (o.name === 'conversation.input.right') button = component
        else if (o.name === 'plugins.row.config') { assert.equal(o.key, 'dsh-external-editor#dsh-external-editor'); configPage = component }
        else assert.fail(`unexpected slot ${o.name}`)
        return () => {}
      } },
    configForms: {
      get(id) { assert.equal(id, 'dsh-external-editor'); return configForm },
      whileServed(namespaces, register) {
        assert.deepEqual([...namespaces], ['dsh-external-editor'])
        return register(new Set(namespaces))
      },
    },
    sessions: { retain(s) { return { s, ready: Promise.resolve(), release() {} } } },
    uiSession: { pendingInteractions: { subscribe: () => () => {}, getSnapshot() {
      return new Map([...sessions].filter(([, m]) => m.pending).map(([id]) => [id, { pendingInteraction: true }]))
    } }, bindingSource: ref => ({ getSnapshot() { const m = sessions.get(ref.s); return { key: ref.s, props: { inputActions: m.actions }, hooks: { input: { getSnapshot: () => m.state } } } } }) } }
  vm.runInNewContext(code, { navigator: { clipboard: { async writeText(text) { doc.copied = text } } },
    window: { location, confirm: question => doc.confirm?.(question) ?? true, __ModuleLoader__: { load: bundle => bundle.factory(() => react).apply(ctx) } },
    document: doc, getComputedStyle: () => ({ borderRadius: '16px' }), TextEncoder, crypto, setInterval(fn) { timers.set(++id, fn); return id }, clearInterval: i => timers.delete(i),
    async fetch(_, opts) { assert.equal(opts.headers['X-DSH-External-Editor'], location.protocol === 'http:' ? '1' : 'desktop'); const x = JSON.parse(opts.body); calls.push(x.op)
      assert.ok(['status', 'open', 'ack'].includes(x.op))
      if (reply) return reply(x)
      if (x.op === 'open') receipts.set(x.sessionId, { ...x, state: 'editing' })
      if (x.op === 'ack') { assert.equal(x.id, receipts.get(x.sessionId)?.id); receipts.delete(x.sessionId); if (failAck) throw Error('ack response lost') }
      const row = receipts.get(x.sessionId)
      return { ok: true, json: async () => row ? { ...row } : null }
    } })
  function mount(s = 'origin', draft = '> ordinary Markdown') {
    const m = sessions.get(s) ?? { s, state: { draft, draftRev: 0, phase: 'plain', attachmentIds: [], occurrences: [] }, semantic: draft }
    sessions.set(s, m); m.hooks = []; m.effects = []
    m.actions ??= { captureInsertion: () => ({ draftRev: m.state.draftRev }), persistDraft() {}, insertText(text, span) {
      assert.equal(span.draftRev, m.state.draftRev); assert.equal(span.start, 0); assert.equal(span.end, m.state.draft.length)
      m.semantic = text; m.state = { ...m.state, draft: text, draftRev: span.draftRev + 1 }; writes++; return true
    } }
    const container = { getAttribute: () => s, querySelector: () => m.field }
    m.card = { inert: false, style: { getPropertyValue(k) { return this[k] ?? '' }, setProperty(k, v) { this[k] = v } },
      ownerDocument: { createElement() { return { style: {}, append(...children) { this.children = children }, setAttribute(k, v) { this[k] = v }, remove() { m.mask = null } } } },
      after(mask) { assert.ok(!m.mask); m.mask = mask } }
    m.button = { isConnected: true, closest: sel => sel === '[data-composer-card]' ? m.card : container }
    m.field = { isContentEditable: true, contains: target => target === m.field, querySelector: () => null, getClientRects: () => [1], closest: sel => sel.includes('conversation-session') ? container : m.field }
    m.render = () => { active = m; m.i = 0; m.tree = button({ sessionId: s, inputActions: m.actions, useInput: f => f(m.state), useStore: f => f({ draft: m.semantic }) }); m.effects.splice(0).forEach(f => f()) }
    m.unmount = () => { m.button.isConnected = false; m.hooks.forEach(h => h.release?.()); m.hooks = [] }
    m.open = () => m.tree.children[0].props.onClick()
    m.click = label => m.tree.children[1].children.find(c => c?.children?.[0] === label).props.onClick()
    m.notice = () => m.tree.children[1]?.children?.flatMap(c => typeof c === 'string' ? [c] : c?.children ?? []).join(' ') ?? ''
    m.render(); return m
  }
  function mountConfig() {
    const m = { hooks: [], effects: [], i: 0, button: null }
    m.render = (props = { view: 'page' }) => {
      active = m; m.i = 0; m.effects = []
      m.tree = configPage(props)
      m.effects.splice(0).forEach(f => f())
      return m.tree
    }
    return m
  }
  return { mount, mountConfig, doc, calls, config, mutations, get configPage() { return configPage }, get shortcut() { return shortcut }, get writes() { return writes }, get row() { return receipts.get('origin') ?? null },
    next(v, s = 'origin') { Object.assign(receipts.get(s), v) }, loseAck() { failAck = true }, async tick() { [...timers.values()].forEach(fn => fn()); await settle() },
    reloadReceipt(v) { receipts.set(v.sessionId, v) }, stop() { cleanup.forEach(f => f?.()) } }
}

test('focused shortcut, ordinary Markdown, origin-only lock; close while unmounted, empty result, lost ack', async () => {
  const h = harness(), origin = h.mount(), other = h.mount('other', 'untouched'); await settle(); origin.render(); other.render()
  const resolve = () => h.shortcut.resolve({ target: origin.field, modal: null })
  h.doc.activeElement = other.field; assert.equal(resolve().status, 'pass'); h.doc.activeElement = origin.field
  assert.equal(resolve().status, 'handled'); await resolve().run(); assert.equal(h.row.base, '> ordinary Markdown')
  origin.render(); other.render(); assert.ok(origin.card.inert); assert.equal(other.card.inert, false)
  assert.equal(origin.mask.children[1].role, 'status'); assert.match(origin.mask.children[1].textContent, /保存.*回填.*关闭.*解锁/)
  assert.equal(origin.mask.style.borderRadius, '16px'); assert.doesNotMatch(origin.mask.children[1].textContent,/无需保存/)
  for (const handle of [origin.mask.ondragover, origin.mask.ondrop]) {
    const event = { preventDefault() { this.prevented = true }, stopPropagation() { this.stopped = true } }; handle(event); assert.ok(event.prevented && event.stopped)
  }
  origin.pending = {}; origin.render(); assert.equal(origin.mask, null); assert.equal(origin.card.inert, false)
  origin.pending = undefined; origin.render(); assert.ok(origin.card.inert); origin.unmount(); assert.equal(origin.card.inert, false)
  h.next({ state: 'ready', text: '' }); h.loseAck(); await h.tick()
  assert.equal(h.writes, 0); other.render(); assert.equal(other.state.draft, 'untouched')
  h.mount(); await settle(); origin.render(); await settle(); origin.render(); assert.equal(h.writes, 1); assert.equal(origin.state.draft, ''); assert.equal(h.row, null); h.stop()
})

test('saved versions replace only the original draft while locked; close never repeats a write', async () => {
  const h = harness(), m = h.mount('origin','A'); await settle(); await m.open(); m.render()
  for (const text of ['AB','ABC','']) {
    h.next({ text }); await h.tick(); m.render(); await settle(); m.render()
    assert.equal(m.state.draft,text); assert.equal(m.mask.children[0].textContent,text); assert.ok(m.card.inert); assert.equal(h.row.state,'editing')
  }
  h.next({ state:'ready',text:'' }); await h.tick(); m.render(); await settle()
  assert.doesNotMatch(m.notice(), /未自动回填/); assert.equal(h.row,null); assert.equal(h.writes,3); assert.equal(m.card.inert,false); h.stop()
})

test('an invalid intermediate save does not prevent a later valid refill', async () => {
  const h = harness(), m = h.mount('origin','A'); await settle(); await m.open(); m.render()
  h.next({text:'\ufffc'}); await h.tick(); m.render(); assert.equal(h.writes,0)
  h.next({text:'AB'}); await h.tick(); m.render(); assert.equal(m.state.draft,'AB'); h.stop()
})

test('startup retries a transient outage and restores lock without overwriting after reload', async () => {
  let offline = true
  const h = harness(undefined, () => { if (offline) throw Error(); return json({sessionId:'origin',state:'editing',id:'old',base:'A',revision:0,text:'AB'}) })
  const m = h.mount('origin','A'); await settle(); offline = false; await h.tick(); m.render()
  assert.ok(m.card.inert); assert.equal(h.writes,0); h.stop()
})

test('missing status cannot unlock; confirmed crash keeps the last successful refill', async () => {
  let row
  const h = harness(undefined, x => { if (x.op === 'open') row = {...x,state:'editing',text:'AB'}; return json(row ?? null) })
  const m = h.mount('origin','A'); await settle(); await m.open(); m.render(); assert.equal(m.state.draft,'AB')
  const saved = row; row = null; await h.tick(); m.render(); assert.ok(m.card.inert)
  row = {...saved,state:'error',error:'异常退出'}; await h.tick(); m.render()
  assert.equal(m.state.draft,'AB'); assert.equal(m.card.inert,false); assert.match(m.notice(),/异常退出/); h.stop()
})

test('two composers closed in reverse: independent locks, exact text and one write per session', async () => {
  const h = harness(), a = h.mount('A', 'first'), b = h.mount('B', 'second'); await settle(); a.render(); b.render()
  await a.open(); await b.open(); a.render(); b.render()
  assert.ok(a.card.inert && b.card.inert); assert.notEqual(a.card.style['anchor-name'], b.card.style['anchor-name'])
  for (const [m, text] of [[b, ''], [a, '@路径\n  第三行\n']]) {
    h.next({ state: 'ready', text }, m.s); await h.tick(); a.render(); b.render(); await settle()
    assert.equal(m.state.draft, text); assert.equal(m.card.inert, false); assert.equal(m.mask, null)
    if (m === b) { assert.equal(a.state.draft, 'first'); assert.ok(a.card.inert) }
  }
  assert.equal(b.state.draft, ''); assert.equal(h.writes, 2); assert.equal(h.calls.filter(op => op === 'ack').length, 2); h.stop()
})

test('literal @path is text; attachment and reference chips never leave the composer', async () => {
  const h = harness({ protocol: 'http:', host: '127.0.0.1:1489' }), plain = '@文档/草稿.md', m = h.mount('origin', plain); await settle()
  for (const [field, semantic] of [
    [{ attachmentIds: ['file-id'] }, plain],
    [{ occurrences: [{ id: 'chip' }] }, plain],
    [{}, { text: plain, references: [{ id: 'ref' }] }],
  ]) {
    m.state = { ...m.state, attachmentIds: [], occurrences: [], ...field }; m.semantic = semantic
    m.render(); await m.open(); assert.equal(h.calls.includes('open'), false); assert.equal(m.semantic, semantic)
  }
  m.semantic = plain; m.render(); await m.open(); assert.equal(h.row.base, plain); h.stop()
})

test('rich quotes, host error, same-text new revision, and reload all preserve the visible draft', async () => {
  const h = harness(), m = h.mount(); await settle(); const plain = m.semantic
  m.semantic = { text: plain, references: [], quotes: [{}] }; m.render(); await m.open(); assert.equal(h.row, null)
  m.semantic = plain; m.render(); await m.open(); m.render(); assert.ok(m.card.inert); h.next({ state: 'error', error: 'host error' }); await h.tick(); m.render()
  assert.equal(m.card.inert, false); assert.equal(m.state.draft, plain); assert.equal(h.writes, 0)
  await m.tree.children[1].children.find(c => c?.tag === 'button').props.onClick(); m.render(); await m.open()
  m.state = { ...m.state, draftRev: 2 }; h.next({ state: 'ready', text: 'external' }); await h.tick(); m.render(); assert.equal(h.row.state, 'ready'); assert.equal(h.writes, 0)
  const fresh = harness(); fresh.reloadReceipt(h.row); const remount = fresh.mount('origin', 'external'); await settle(); remount.render()
  assert.equal(fresh.row.state, 'ready'); assert.equal(fresh.writes, 0); assert.equal(fresh.calls.includes('ack'), false)
  remount.click('使用外部草稿'); await settle()
  assert.equal(fresh.row, null); assert.equal(fresh.writes, 0); fresh.stop(); h.stop()
})

const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data })
for (const [failure, reply, hint, denied] of [
  ['denied', () => json({ error: '请关闭远程访问后重试。' }, 403), /关闭远程访问/, true],
  ['unauthorized', () => json(null, 401), /HTTP 401.*回环/, true],
  ['offline', () => { throw Error('Failed to fetch') }, /无法连接.*回环/],
  ['not JSON', () => ({ ok: false, status: 502, json: async () => { throw SyntaxError() } }), /JSON.*502.*回环/],
]) test(`${failure}: silent restore, actionable shortcut error, dismiss and retry without duplicate open`, async () => {
  const h = harness(undefined, reply), m = h.mount(); await settle(); m.render()
  assert.equal(m.notice(), ''); assert.equal(m.tree.children[0].props.disabled, false)
  h.doc.activeElement = m.field; const shortcut = h.shortcut.resolve({ target: m.field }); assert.equal(shortcut.status, 'handled')
  await shortcut.run(); m.render(); assert.match(m.notice(), hint); assert.equal(m.card.inert, false)
  m.tree.children[1].children.find(c => c?.children?.[0] === '关闭提示').props.onClick(); m.render(); assert.equal(m.notice(), '')
  await m.open(); assert.deepEqual(h.calls, denied ? ['status', 'open', 'open'] : ['status', 'open', 'status', 'status'])
  assert.equal(m.state.draft, '> ordinary Markdown'); h.stop()
})

test('double click while opening leaves card editable; lost response recovers the editing receipt', async () => {
  let row, rejectOpen
  const h = harness(undefined, body => {
    if (body.op === 'status') return json(row ?? null)
    row = { ...body, state: 'editing' }; return new Promise((_, reject) => { rejectOpen = reject })
  }), m = h.mount(); await settle(); m.render(); const opened = m.open(); await m.open(); m.render()
  assert.equal(m.card.inert, false); assert.deepEqual(h.calls, ['status', 'open'])
  m.semantic = '继续输入'; m.state = { ...m.state, draft: m.semantic, draftRev: 1 }; rejectOpen(Error('lost response')); await opened; m.render()
  assert.equal(m.card.inert, true); assert.equal(m.notice(), ''); assert.equal(m.state.draft, '继续输入'); h.stop()
})

test('slow startup status cannot block open or subsequently unlock the card', async () => {
  let finish
  const h = harness(undefined, body => body.op === 'status' ? new Promise(r => { finish = r }) : json({ ...body, state: 'editing' })), m = h.mount()
  assert.equal(m.tree.children[0].props.disabled, false); m.card.style['anchor-name'] = '--host'
  await m.open(); m.render(); assert.equal(m.card.inert, true); assert.match(m.card.style['anchor-name'], /^--host, --/)
  finish(json(null)); await settle(); m.render(); assert.equal(m.card.inert, true)
  m.pending = {}; m.render(); assert.equal(m.card.style['anchor-name'], '--host')
  m.card.inert = true; m.pending = undefined; m.render(); assert.ok(m.mask)
  m.pending = {}; m.render(); assert.equal(m.card.inert, true); assert.equal(m.mask, null); h.stop()
})

for (const [key, value, reason] of [['draftRev', '1', /不可编辑/], ['attachmentIds', {}, /附件/], ['occurrences', '', /附件/]]) {
  test(`invalid ${key} is blocked locally`, async () => {
    const h = harness(), m = h.mount(); await settle(); m.state[key] = value; m.render(); await m.open(); m.render()
    assert.deepEqual(h.calls, ['status']); assert.match(m.notice(), reason); assert.equal(m.card.inert, false); h.stop()
  })
}

test('unavailable secure UUID does not submit draft', async () => {
  const h = harness(undefined, undefined, {}), m = h.mount(); await settle(); m.render(); await m.open(); m.render()
  assert.match(m.notice(), /回环/); assert.deepEqual(h.calls, ['status']); assert.equal(m.card.inert, false); h.stop()
})

for (const [name, response, hint] of [
  ['host preflight', json({ error: '找不到 CudaText，请在插件设置中配置 executable。' }, 400), /配置 executable/],
  ['absent open receipt', json(null), /没有返回打开回执/], ['invalid receipt', json({}), /无效回执/],
]) test(`${name}: show reason, keep draft editable and allow retry`, async () => {
  const h = harness(undefined, body => body.op === 'status' ? json(null) : response), m = h.mount(); await settle(); m.render(); await m.open(); m.render()
  assert.match(m.notice(), hint); assert.equal(m.state.draft, '> ordinary Markdown'); assert.equal(m.card.inert, false)
  assert.equal(m.tree.children[0].props.disabled, false); h.stop()
})

test('restored ready receipt is only refilled after explicit confirmation', async () => {
  const h = harness(); h.reloadReceipt({ sessionId: 'origin', id: 'previous', base: 'a', revision: 0, state: 'ready', text: '结果' })
  const m = h.mount('origin', '当前'); await settle(); m.render(); assert.equal(m.state.draft, '当前'); assert.equal(m.tree.children[0].props.disabled, true)
  m.click('使用外部草稿'); await settle()
  assert.equal(m.state.draft, '结果'); assert.deepEqual(h.calls, ['status', 'ack']); h.stop()
})

test('conflict stays silent until close; copy keeps latest and both decisions require confirmation', async () => {
  const h = harness(), m = h.mount('origin','A'); await settle(); await m.open(); m.render()
  m.semantic = 'local'; m.state = {...m.state, draft:'local',draftRev:1}
  for (const text of ['AB','ABC']) {
    h.next({text}); await h.tick(); m.render(); assert.ok(m.card.inert); assert.equal(m.notice(),''); assert.equal(m.state.draft,'local')
  }
  h.next({state:'ready'}); await h.tick(); m.render()
  assert.match(m.notice(),/外部草稿未自动回填/); assert.equal(m.card.inert,false); assert.ok(m.tree.children[0].props.disabled)
  await m.click('复制'); assert.equal(h.doc.copied,'ABC'); assert.ok(h.row)
  h.doc.confirm = () => false; m.click('保留当前输入内容'); m.click('使用外部草稿'); assert.ok(h.row); assert.equal(h.writes,0)
  h.doc.confirm = () => { m.state = {...m.state,draftRev:2}; return true }
  m.click('使用外部草稿'); m.render(); assert.equal(h.writes,0); assert.ok(h.row)
  h.doc.confirm = () => true; await m.click('保留当前输入内容'); await settle(); m.render()
  assert.equal(m.state.draft,'local'); assert.equal(h.row,null); assert.equal(m.tree.children[0].props.disabled,false); h.stop()
})

function nodes(node) {
  const out = []
  const visit = value => {
    if (Array.isArray(value)) { for (const item of value) visit(item); return }
    if (!value || typeof value !== 'object' || value.tag === undefined) return
    out.push(value)
    for (const child of value.children ?? []) visit(child)
  }
  visit(node)
  return out
}

test('plugin config page selects the default editor and submits per-editor paths', async () => {
  const h = harness()
  const page = h.mountConfig()
  let all = nodes(page.render())
  const select = all.find(n => n.tag === 'select')
  assert.deepEqual(select.children.flat().map(o => o.props.value), ['cudatext', 'sublime'])
  assert.equal(select.props.value, 'cudatext')
  assert.equal(all.filter(n => n.tag === 'input').length, 2)
  select.props.onChange({ target: { value: 'sublime' } })
  all = nodes(page.render())
  const path = 'C:\\Program Files\\Sublime Text\\sublime_text.exe'
  all.filter(n => n.tag === 'input')[1].props.onChange({ target: { value: path } })
  const form = nodes(page.render()).find(n => n.tag === 'form')
  await form.props.onSubmit({ preventDefault() {} })
  await settle()
  assert.equal(h.mutations.length, 1)
  assert.equal(h.mutations[0].revision, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(h.mutations[0].ops)), [
    { op: 'set', path: ['editor'], value: 'sublime' },
    { op: 'unset', path: ['cudatextExecutable'] },
    { op: 'set', path: ['sublimeExecutable'], value: path },
  ])
})
