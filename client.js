window.__ModuleLoader__.load({ id: 'dsh-external-editor', factory(require) {
  const R = require('react'), h = R.createElement
  const key = 'dsh-external-editor', input = '[data-composer-input]', root = '[data-conversation-session]'
  const selectDraft = state => state.draft
  const blocked = msg => { throw new Error(msg) }
  const reserved = /[\uE100-\uE11D\uFFFC]/u
  async function request(op, sessionId, fields = {}) {
    const res = await fetch('/api/external-editor', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-DSH-External-Editor': window.location.protocol === 'dsh-app:' && window.location.host === 'app' ? 'desktop' : '1' }, body: JSON.stringify({ op, sessionId, ...fields }) })
    const data = await res.json()
    if (!res.ok) blocked(data?.error || `外部编辑请求失败 (${res.status})`)
    if (data !== null && (data?.sessionId !== sessionId || typeof data.id !== 'string' || typeof data.base !== 'string'
      || !Number.isSafeInteger(data.revision) || !['editing', 'ready', 'error'].includes(data.state)
      || (data.state === 'ready' && typeof data.text !== 'string'))) blocked('外部编辑器返回了无效回执。')
    return data
  }
  return { inject: ['slots', 'shortcuts', 'sessions', 'uiSession'], apply(ctx) {
    const rows = new Map(), mounts = new Set()
    let closed = false
    function get(s) {
      if (!rows.has(s)) rows.set(s, { s, listeners: new Set(), version: 0, checked: false })
      return rows.get(s)
    }
    function emit(r) { r.version++; for (const fn of r.listeners) fn() }
    function forgetOrigin(r) { r.origin?.ref.release(); r.origin = undefined }
    function observe(r) { R.useSyncExternalStore(R.useCallback(fn => { r.listeners.add(fn); return () => r.listeners.delete(fn) }, [r]), () => r.version) }
    function overlay({ matched: s }) { const r = get(s); observe(r); return h('div', { role: 'status', style: { padding: 12 } }, `外部编辑中。请只编辑草稿，完成后直接关闭整扇 CudaText 窗口，无需保存。${r.note || ''}`) }
    function lock(r, on) {
      if (on && !r.unlock) {
        const origin = r.s
        r.unlock = ctx.slots.register({ name: 'conversation.composer', priority: 1000,
          select: ({ sessionId, pendingInteraction }) => sessionId === origin && !pendingInteraction ? origin : null }, overlay)
      }
      if (!on && r.unlock) { r.unlock(); r.unlock = undefined }
    }
    function receive(r, row) {
      if (closed) return
      if (row?.id !== r.origin?.id) forgetOrigin(r)
      if (r.row?.id !== row?.id) { r.tried = false; r.confirmed = false }
      r.row = row; r.checked = true; r.note = ''; lock(r, row?.state === 'editing'); watch(r, row?.state === 'editing'); emit(r)
    }
    function watch(r, on) {
      if (on && !r.timer) r.timer = setInterval(() => { void poll(r) }, 1200)
      if (!on && r.timer) { clearInterval(r.timer); r.timer = undefined }
    }
    function report(r, err) { if (!closed) { r.note = String(err?.message || err); emit(r) } }
    // Serialize all requests for a session. A lost open/ack response is reconciled by status, never by a second write.
    async function poll(r) {
      if (closed || r.busy) return
      r.busy = true
      try { receive(r, await request('status', r.s)) }
      catch (e) { report(r, e) } finally { r.busy = false; if (!closed) emit(r) }
    }
    function snap(m) {
      const face = m.source.getSnapshot(), state = face.hooks.input?.getSnapshot(), node = m.button?.closest('[data-composer-seat]')?.querySelector(input)
      if (!node || !m.button.isConnected || m.button.closest(root)?.getAttribute('data-conversation-session') !== m.s
        || face.key !== m.s || face.props.inputActions !== m.actions || !node.isContentEditable || !node.getClientRects().length
        || !state || m.actions.captureInsertion().draftRev !== state.draftRev) blocked('原对话输入框当前不可编辑。')
      const d = m.draft
      if (state.phase !== 'plain' || state.claim || state.attachmentIds.length || state.occurrences.length || node.querySelector('[data-composer-quote]')) blocked('含附件、引用卡或命令的草稿不能交给纯文本编辑器；原稿未改动。')
      if (!m.hasStore || (typeof d !== 'string' && (!d || !Array.isArray(d.references)))) blocked('此版本未公开可识别的语义草稿，无法安全区分引用卡与普通文本。')
      if (typeof d !== 'string' && (d.command || d.quotes?.length || d.references.length)) blocked('原稿含结构化内容，不能无损导出。')
      if ((typeof d === 'string' ? d : d.text) !== state.draft || m.renderRev !== state.draftRev) blocked('草稿仍在同步，请稍后再试。')
      return state
    }
    async function open(m) {
      const r = m.row
      if (r.busy || !r.checked || r.row) return
      try {
        const { draft: base, draftRev: revision } = snap(m)
        if (reserved.test(base) || !base.isWellFormed() || new TextEncoder().encode(base).length > 1048576) blocked('只支持 1 MiB 以内、没有编辑器保留字符的 Unicode 纯文本。')
        const id = crypto.randomUUID(), ref = ctx.sessions.retain(m.s, { source: key })
        void ref.ready.catch(() => {})
        r.origin = { ref, id, actions: m.actions }; r.busy = true; r.note = ''; lock(r, true); emit(r)
        try { receive(r, await request('open', m.s, { id, base, revision })) }
        catch (e) {
          try { receive(r, await request('status', m.s)) } catch { lock(r, false); r.checked = false; watch(r, true) }
          throw e
        } finally { r.busy = false; if (!closed) emit(r) }
      } catch (e) { report(r, e) }
    }
    async function ack(r) {
      if (closed || r.busy || !r.row) return
      const id = r.row.id; r.busy = true; r.confirmed = true
      try { receive(r, await request('ack', r.s, { id })) }
      catch (e) {
        try { receive(r, await request('status', r.s)) } catch { /* retry explicitly; keep receipt */ }
        if (r.row?.id === id) report(r, e)
      } finally { r.busy = false; if (!closed) emit(r) }
    }
    function applyResult(m, manual) {
      const r = m.row, row = r.row
      if (!row || row.state !== 'ready' || r.busy || r.confirmed || (!manual && r.tried)) return
      if (!manual && (!r.origin || r.origin.actions !== m.actions)) return
      try {
        const state = snap(m)
        if (!manual && (r.origin.id !== row.id || state.draft !== row.base || state.draftRev !== row.revision)) blocked('原草稿已经变化。')
        if (reserved.test(row.text)) blocked('外部结果含输入框会移除的保留字符；请复制结果另存。')
        r.tried = true
        if (state.draft !== row.text && !m.actions.insertText(row.text, { start: 0, end: state.draft.length, draftRev: state.draftRev })) blocked('回填时原草稿已改变。')
        const next = m.source.getSnapshot().hooks.input.getSnapshot()
        if (next.draft !== row.text) blocked('无法确认输入框已完整回填；保留外部结果。')
        m.actions.persistDraft()
        void ack(r)
      } catch (e) { r.tried = true; report(r, e) }
    }
    function Button(props) {
      const { sessionId: s, inputActions: actions } = props, r = get(s), button = R.useRef(null), mount = R.useRef(null)
      const semantic = props.useStore?.(selectDraft), state = props.useInput(v => v)
      observe(r)
      R.useLayoutEffect(() => {
        const ref = ctx.sessions.retain(s, { source: key }); void ref.ready.catch(() => {})
        const m = { s, actions, source: ctx.uiSession.bindingSource(ref), button: button.current, row: r }
        mount.current = m; mounts.add(m)
        return () => { mounts.delete(m); mount.current = null; ref.release() }
      }, [s, actions])
      R.useLayoutEffect(() => { Object.assign(mount.current, { draft: semantic, hasStore: !!props.useStore, renderRev: state?.draftRev }) })
      R.useEffect(() => { void poll(r) }, [r])
      R.useEffect(() => { if (mount.current) applyResult(mount.current, false) }, [r, r.version, actions, semantic, state])
      const b = (label, run) => h('button', { type: 'button', onClick: run }, label)
      const row = r.row, ready = row?.state === 'ready', error = row?.state === 'error'
      return h('div', { style: { position: 'relative' } }, h('button', { type: 'button', ref: button, title: '在外部编辑器中编辑草稿 (Ctrl+G)', 'aria-label': '外部编辑草稿',
        disabled: !r.checked || !!row || r.busy, onClick: () => open(mount.current) }, '外部编辑'),
        (r.note || ready || error) && h('div', { role: 'status', style: { position: 'absolute', bottom: '100%', right: 0, zIndex: 2, width: 'min(28rem, 70vw)', padding: 8, background: 'Canvas', color: 'CanvasText', border: '1px solid', whiteSpace: 'normal' } },
          error ? row.error : ready ? (r.confirmed ? '回填确认待重试。' : '外部结果已保留；未确认前不会覆盖当前草稿。') : null,
          r.note && h('div', null, r.note), ready && !r.confirmed && h('textarea', { readOnly: true, value: row.text, 'aria-label': '外部编辑结果（可复制）', style: { width: '100%' } }),
          ready && !r.confirmed && b('用外部结果替换当前草稿', () => applyResult(mount.current, true)),
          (error || ready) && b(r.confirmed ? '重试确认' : ready ? '保留当前草稿并丢弃外部结果' : '知道了，保留原稿', () => ack(r)),
          !row && b(r.checked ? '关闭提示' : '重新连接', () => { if (r.checked) { r.note = ''; emit(r) } else void poll(r) })))
    }
    ctx.slots.inject('conversation.input.right', () => {
      const store = ctx.slots.entries('conversation.session').find(e => e.store?.spec?.persist === 'dsh.conversation')?.store
      return ctx.slots.register({ name: 'conversation.input.right', id: key, ...(store ? { store } : {}) }, Button)
    })
    ctx.effect(() => ctx.shortcuts.register({ id: 'externalEditor.open', label: () => '外部编辑草稿', aliases: [], defaults: { 'desktop:windows': { code: 'KeyG', modifiers: ['primary'] } }, regions: ['editable'], modals: [],
      resolve({ target, modal }) {
        const field = target?.closest(input)
        if (!field || modal || !field.contains(document.activeElement)) return { status: 'pass' }
        const m = [...mounts].find(m => m.button?.closest(root) === field.closest(root))
        if (!m) return { status: 'pass' }
        if (!field.isContentEditable || m.row.busy || m.row.row || !m.row.checked) return { status: 'blocked', reason: '原对话当前不可外部编辑。' }
        return { status: 'handled', run: () => open(m) }
      } }))
    ctx.effect(() => () => { closed = true; for (const r of rows.values()) { watch(r, false); lock(r, false); forgetOrigin(r) } rows.clear() })
  } }
} })
