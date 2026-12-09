import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'

const code = await readFile(new URL('./client.js', import.meta.url), 'utf8')
const settle = () => new Promise(resolve => setImmediate(resolve))
// Exercise the shipped loader entry, handlers and effects; no Desktop/profile or React installation needed.
function harness(location = { protocol: 'dsh-app:', host: 'app' }) {
  const receipts = new Map(), locks = new Set()
  let button, shortcut, active, failAck, writes = 0, id = 0
  const timers = new Map(), cleanup = [], doc = {}, calls = [], sessions = new Map()
  const react = {
    createElement(tag, props, ...children) { if (props?.ref) props.ref.current = active.button; return { tag, props, children } },
    useRef() { return active.hooks[active.i++] ??= { current: null } }, useCallback: fn => fn, useSyncExternalStore() {},
    useEffect(fn, deps) {
      const i = active.i++, hook = active.hooks[i]
      if (hook && deps?.every((d, j) => Object.is(d, hook.deps?.[j]))) return
      const m = active; m.effects.push(() => { hook?.release?.(); m.hooks[i] = { deps, release: fn() } })
    },
  }
  react.useLayoutEffect = react.useEffect
  const ctx = { effect(fn) { cleanup.push(fn()) }, shortcuts: { register(o) { shortcut = o } },
    slots: { inject(_, f) { f() }, entries: () => [{ store: { spec: { persist: 'dsh.conversation' } } }],
      register(o, component) { if (o.select) { locks.add(o); return () => locks.delete(o) } button = component; return () => {} } },
    sessions: { retain(s) { return { s, ready: Promise.resolve(), release() {} } } },
    uiSession: { bindingSource: ref => ({ getSnapshot() { const m = sessions.get(ref.s); return { key: ref.s, props: { inputActions: m.actions }, hooks: { input: { getSnapshot: () => m.state } } } } }) } }
  vm.runInNewContext(code, { window: { location, __ModuleLoader__: { load: bundle => bundle.factory(() => react).apply(ctx) } },
    document: doc, TextEncoder, crypto: { randomUUID }, setInterval(fn) { timers.set(++id, fn); return id }, clearInterval: i => timers.delete(i),
    async fetch(_, opts) { assert.equal(opts.headers['X-DSH-External-Editor'], location.protocol === 'http:' ? '1' : 'desktop'); const x = JSON.parse(opts.body); calls.push(x.op)
      assert.ok(['status', 'open', 'ack'].includes(x.op))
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
    m.button = { isConnected: true, closest: () => container }
    m.field = { isContentEditable: true, contains: target => target === m.field, querySelector: () => null, getClientRects: () => [1], closest: sel => sel.includes('conversation-session') ? container : m.field }
    m.render = () => { active = m; m.i = 0; m.tree = button({ sessionId: s, inputActions: m.actions, useInput: f => f(m.state), useStore: f => f({ draft: m.semantic }) }); m.effects.splice(0).forEach(f => f()) }
    m.unmount = () => { m.button.isConnected = false; m.hooks.forEach(h => h.release?.()); m.hooks = [] }
    m.open = () => m.tree.children[0].props.onClick()
    m.render(); return m
  }
  return { mount, doc, calls, get shortcut() { return shortcut }, get lock() { return locks.values().next().value ?? null }, locks, get writes() { return writes }, get row() { return receipts.get('origin') ?? null },
    next(v, s = 'origin') { Object.assign(receipts.get(s), v) }, loseAck() { failAck = true }, async tick() { [...timers.values()].forEach(fn => fn()); await settle() },
    reloadReceipt(v) { receipts.set(v.sessionId, v) }, stop() { cleanup.forEach(f => f?.()) } }
}

test('focused shortcut, ordinary Markdown, origin-only lock; close while unmounted, empty result, lost ack', async () => {
  const h = harness(), origin = h.mount(), other = h.mount('other', 'untouched'); await settle(); origin.render(); other.render()
  const resolve = () => h.shortcut.resolve({ target: origin.field, modal: null })
  h.doc.activeElement = other.field; assert.equal(resolve().status, 'pass'); h.doc.activeElement = origin.field
  assert.equal(resolve().status, 'handled'); await resolve().run(); assert.equal(h.row.base, '> ordinary Markdown')
  assert.equal(h.lock.select({ sessionId: 'other' }), null); assert.equal(h.lock.select({ sessionId: 'origin', pendingInteraction: {} }), null)
  assert.equal(h.lock.select({ sessionId: 'origin' }), 'origin'); origin.unmount(); h.next({ state: 'ready', text: '' }); h.loseAck(); await h.tick()
  assert.equal(h.lock, null); assert.equal(h.writes, 0); other.render(); assert.equal(other.state.draft, 'untouched')
  h.mount(); await settle(); origin.render(); await settle(); origin.render(); assert.equal(h.writes, 1); assert.equal(origin.state.draft, ''); assert.equal(h.row, null); h.stop()
})

test('two composers closed in reverse: independent locks, exact text and one write per session', async () => {
  const h = harness(), a = h.mount('A', 'first'), b = h.mount('B', 'second'); await settle(); a.render(); b.render()
  await a.open(); await b.open()
  const locked = s => [...h.locks].some(lock => lock.select({ sessionId: s }) === s)
  assert.ok(locked('A') && locked('B')); assert.equal(locked('C'), false)
  for (const [m, text] of [[b, ''], [a, '@路径\n  第三行\n']]) {
    h.next({ state: 'ready', text }, m.s); await h.tick(); a.render(); b.render(); await settle()
    assert.equal(m.state.draft, text); assert.equal(locked(m.s), false)
    if (m === b) { assert.equal(a.state.draft, 'first'); assert.ok(locked('A')) }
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
  m.semantic = plain; m.render(); await m.open(); h.next({ state: 'error', error: 'host error' }); await h.tick(); m.render()
  assert.equal(h.lock, null); assert.equal(m.state.draft, plain); assert.equal(h.writes, 0)
  await m.tree.children[1].children.find(c => c?.tag === 'button').props.onClick(); m.render(); await m.open()
  m.state = { ...m.state, draftRev: 2 }; h.next({ state: 'ready', text: 'external' }); await h.tick(); m.render(); assert.equal(h.row.state, 'ready'); assert.equal(h.writes, 0)
  const fresh = harness(); fresh.reloadReceipt(h.row); const remount = fresh.mount('origin', 'external'); await settle(); remount.render()
  assert.equal(fresh.row.state, 'ready'); assert.equal(fresh.writes, 0); assert.equal(fresh.calls.includes('ack'), false)
  const buttons = remount.tree.children[1].children.filter(c => c?.tag === 'button'); buttons[0].props.onClick(); await settle()
  assert.equal(fresh.row, null); assert.equal(fresh.writes, 0); fresh.stop(); h.stop()
})
