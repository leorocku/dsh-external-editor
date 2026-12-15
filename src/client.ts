(window as import('@deepseek-ai/dsh-client-modules/client').DshWindow).__ModuleLoader__!.load({ id: 'dsh-external-editor', factory(require) {
  const R = require('react') as typeof import('react'), h = R.createElement
  const key = 'dsh-external-editor', input = '[data-composer-input]', root = '[data-conversation-session]'
  type Receipt = import('./protocol.js').EditorReceipt
  // Host and client augment the same Cordis context with different sessions services.
  type Context = Pick<import('@deepseek-ai/cordis').Context, 'slots' | 'shortcuts' | 'uiSession' | 'effect'> & {
    sessions: import('@deepseek-ai/dsh-api-session-controller/client').ISessions
  }
  type Store = import('@deepseek-ai/dsh-client-ui-conversation/client').ConversationStoreState
  type ButtonProps = Pick<import('@deepseek-ai/dsh-client-ui-slots').PropsRuntime<'conversation.input.right'>, 'useInput' | 'inputActions' | 'sessionId'> & {
    useStore?: import('@deepseek-ai/dsh-client-store').SnapshotSelectorHook<Store>
  }
  type Actions = ButtonProps['inputActions']
  interface Row {
    s: string; listeners: Set<() => void>; version: number; row: Receipt | null
    busy?: boolean; note?: string; tried?: boolean; confirmed?: boolean; timer?: ReturnType<typeof setInterval>
    origin?: { ref: import('@deepseek-ai/dsh-api-session-controller/client').SessionReference; id: string; actions: Actions }
  }
  interface Mount {
    s: ButtonProps['sessionId']; row: Row; actions: Actions; source: ReturnType<Context['uiSession']['bindingSource']>; button: HTMLButtonElement | null
    draft?: Store['draft']; hasStore?: boolean; renderRev?: number
  }
  const selectDraft = (state: Store) => state.draft
  function blocked(msg: string): never { throw new Error(msg) }
  function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' }
  function receipt(value: unknown, sessionId: string): value is Receipt {
    return record(value) && value.sessionId === sessionId && typeof value.id === 'string' && typeof value.base === 'string'
      && Number.isSafeInteger(value.revision) && (value.state === 'editing' || (value.state === 'ready' && typeof value.text === 'string')
        || (value.state === 'error' && typeof value.error === 'string'))
  }
  const reserved = /[\uE100-\uE11D\uFFFC]/u
  const reconnect = '请使用本机 DSH Desktop 或本机回环地址，检查插件已启用、连接正常后再重试。'
  async function request(op: 'open' | 'ack' | 'status', sessionId: string, fields: { id: string; base?: string; revision?: number } | undefined = undefined): Promise<Receipt | null> {
    const res = await fetch('/api/external-editor', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-DSH-External-Editor': window.location.protocol === 'dsh-app:' && window.location.host === 'app' ? 'desktop' : '1' }, body: JSON.stringify({ op, sessionId, ...fields }) }).catch(() => blocked(`无法连接外部编辑服务。${reconnect}`))
    const denied = res.status === 401 || res.status === 403
    const data: unknown = await res.json().catch(() => denied ? null : blocked(`外部编辑服务未返回 JSON（HTTP ${res.status}）。${reconnect}`))
    const reason = record(data) && typeof data.error === 'string' && data.error
    if (denied) throw Object.assign(new Error(reason || `外部编辑访问被拒绝（HTTP ${res.status}）。${reconnect}`), { denied })
    if (!res.ok) blocked(`${reason || `外部编辑请求失败（HTTP ${res.status}）。`}${res.status === 400 && reason ? '' : reconnect}`)
    if (op === 'open' && data === null) blocked(`外部编辑器没有返回打开回执。${reconnect}`)
    if (data !== null && !receipt(data, sessionId)) blocked(`外部编辑器返回了无效回执。${reconnect}`)
    return data
  }
  return { inject: ['slots', 'shortcuts', 'sessions', 'uiSession'], apply(ctx: Context) {
    const rows = new Map<string, Row>(), mounts = new Set<Mount>()
    let closed = false
    function get(s: string): Row {
      let r = rows.get(s)
      if (!r) { r = { s, listeners: new Set(), version: 0, row: null }; rows.set(s, r) }
      return r
    }
    function emit(r: Row) { r.version++; for (const fn of r.listeners) fn() }
    function forgetOrigin(r: Row) { r.origin?.ref.release(); r.origin = undefined }
    function observe(r: Row) { R.useSyncExternalStore(R.useCallback((fn: () => void) => { r.listeners.add(fn); return () => r.listeners.delete(fn) }, [r]), () => r.version) }
    let anchorId = 0
    function coverComposer(card: HTMLElement) {
      // Keep the status outside the inert subtree; anchor it to the real card as it resizes.
      const mask = card.ownerDocument.createElement('div'), anchor = `--external-editor-${++anchorId}`
      const wasInert = card.inert, previousAnchor = card.style.getPropertyValue('anchor-name')
      card.style.setProperty('anchor-name', previousAnchor && previousAnchor !== 'none' ? `${previousAnchor}, ${anchor}` : anchor)
      mask.style.cssText = `position:absolute;position-anchor:${anchor};inset:anchor(top) anchor(right) anchor(bottom) anchor(left);z-index:2;box-sizing:border-box;display:grid;place-items:center;padding:4px 12px;background:rgb(0 0 0 / 70%);color:white;text-align:center;white-space:normal;overflow-wrap:anywhere;`
      mask.style.borderRadius = getComputedStyle(card).borderRadius
      mask.setAttribute('role', 'status')
      mask.textContent = '正在外部编辑器中编辑。请只编辑当前草稿，完成后直接关闭整个外部编辑器窗口，无需保存。'
      mask.ondragover = mask.ondrop = event => { event.preventDefault(); event.stopPropagation() }
      card.after(mask)
      card.inert = true
      return () => { mask.remove(); card.inert = wasInert; card.style.setProperty('anchor-name', previousAnchor) }
    }
    function receive(r: Row, row: Receipt | null) {
      if (closed) return
      if (row?.id !== r.origin?.id) forgetOrigin(r)
      if (r.row?.id !== row?.id) { r.tried = false; r.confirmed = false }
      r.row = row; r.note = ''; watch(r, row?.state === 'editing'); emit(r)
    }
    function watch(r: Row, on: boolean) {
      if (on && !r.timer) r.timer = setInterval(() => { void poll(r) }, 1200)
      if (!on && r.timer) { clearInterval(r.timer); r.timer = undefined }
    }
    function report(r: Row, err: unknown) { if (!closed) { r.note = String(record(err) && err.message || err); emit(r) } }
    // A slow startup read must not block a click or overwrite a newer receipt.
    async function restore(r: Row) {
      if (r.busy) return
      const version = r.version
      try { const row = await request('status', r.s); if (!r.busy && r.version === version) receive(r, row) }
      catch { /* Report availability errors only on user action. */ }
    }
    async function poll(r: Row, explicit = false) {
      if (closed || r.busy) return
      r.busy = true
      try { receive(r, await request('status', r.s)) }
      catch (e) { if (explicit || r.row) report(r, e) } finally { r.busy = false; if (!closed) emit(r) }
    }
    function snap(m: Mount) {
      const face = m.source.getSnapshot(), state: unknown = face.hooks.input?.getSnapshot(), node = m.button?.closest('[data-composer-seat]')?.querySelector<HTMLElement>(input)
      if (!node || !m.button?.isConnected || m.button.closest(root)?.getAttribute('data-conversation-session') !== m.s
        || face.key !== m.s || face.props.inputActions !== m.actions || !node.isContentEditable || !node.getClientRects().length
        || !record(state) || typeof state.draft !== 'string' || typeof state.draftRev !== 'number' || m.actions.captureInsertion().draftRev !== state.draftRev) blocked('原对话输入框当前不可编辑。')
      const d = m.draft
      if (state.phase !== 'plain' || state.claim || !Array.isArray(state.attachmentIds) || state.attachmentIds.length || !Array.isArray(state.occurrences) || state.occurrences.length || node.querySelector('[data-composer-quote]')) blocked('含附件、引用卡或命令的草稿不能交给纯文本编辑器；原稿未改动。')
      if (!m.hasStore || (typeof d !== 'string' && (!d || !Array.isArray(d.references)))) blocked('此版本未公开可识别的语义草稿，无法安全区分引用卡与普通文本。')
      if (typeof d !== 'string' && (d.command || d.quotes?.length || d.references.length)) blocked('原稿含结构化内容，不能无损导出。')
      if ((typeof d === 'string' ? d : d.text) !== state.draft || m.renderRev !== state.draftRev) blocked('草稿仍在同步，请稍后再试。')
      return { draft: state.draft, draftRev: state.draftRev }
    }
    async function open(m: Mount | null) {
      if (!m) return
      const r = m.row
      if (closed || r.busy || r.row) return
      if (r.origin) return poll(r, true) // Unknown open outcome: query before allowing another launch.
      try {
        const { draft: base, draftRev: revision } = snap(m)
        if (reserved.test(base) || !base.isWellFormed() || new TextEncoder().encode(base).length > 1048576) blocked('只支持 1 MiB 以内、没有编辑器保留字符的 Unicode 纯文本。')
        if (!globalThis.crypto?.randomUUID) blocked(`当前页面不能安全打开外部编辑器。${reconnect}`)
        const id = crypto.randomUUID(), ref = ctx.sessions.retain(m.s, { source: key })
        void ref.ready.catch(() => {})
        r.origin = { ref, id, actions: m.actions }; r.busy = true; r.note = ''; emit(r)
        try { receive(r, await request('open', m.s, { id, base, revision })) }
        catch (e) {
          if (record(e) && e.denied) { forgetOrigin(r); throw e }
          try { receive(r, await request('status', m.s)) } catch { if (!closed) watch(r, true) }
          if (!r.row) throw e
        } finally { r.busy = false; if (!closed) emit(r) }
      } catch (e) { report(r, e) }
    }
    async function ack(r: Row) {
      if (closed || r.busy || !r.row) return
      const id = r.row.id; r.busy = true; r.confirmed = true
      try { receive(r, await request('ack', r.s, { id })) }
      catch (e) {
        try { receive(r, await request('status', r.s)) } catch { /* retry explicitly; keep receipt */ }
        if (r.row?.id === id) report(r, e)
      } finally { r.busy = false; if (!closed) emit(r) }
    }
    function applyResult(m: Mount | null, manual: boolean) {
      if (closed || !m) return
      const r = m.row, row = r.row
      if (!row || row.state !== 'ready' || r.busy || r.confirmed || (!manual && r.tried)) return
      if (!manual && r.origin?.actions !== m.actions) return
      try {
        const state = snap(m)
        if (!manual && (r.origin?.id !== row.id || state.draft !== row.base || state.draftRev !== row.revision)) blocked('原草稿已经变化。')
        if (reserved.test(row.text)) blocked('外部结果含输入框会移除的保留字符；请复制结果另存。')
        r.tried = true
        if (state.draft !== row.text && !m.actions.insertText(row.text, { start: 0, end: state.draft.length, draftRev: state.draftRev })) blocked('回填时原草稿已改变。')
        const next: unknown = m.source.getSnapshot().hooks.input?.getSnapshot()
        if (!record(next) || next.draft !== row.text) blocked('无法确认输入框已完整回填；保留外部结果。')
        m.actions.persistDraft()
        void ack(r)
      } catch (e) { r.tried = true; report(r, e) }
    }
    function Button(props: ButtonProps) {
      const { sessionId: s, inputActions: actions } = props, r = get(s), button = R.useRef<HTMLButtonElement>(null), mount = R.useRef<Mount | null>(null)
      const semantic = props.useStore?.(selectDraft), state = props.useInput(v => v)
      observe(r)
      const pendingInteractions = ctx.uiSession.pendingInteractions
      const pending = R.useSyncExternalStore(
        R.useCallback((fn: () => void) => pendingInteractions.subscribe(fn), []),
        () => !!pendingInteractions.getSnapshot().get(s),
      )
      const editing = !closed && r.row?.state === 'editing'
      R.useLayoutEffect(() => {
        const card = button.current?.closest<HTMLElement>('[data-composer-card]')
        if (editing && !pending && card) return coverComposer(card)
      }, [s, editing, pending])
      R.useLayoutEffect(() => {
        const ref = ctx.sessions.retain(s, { source: key }); void ref.ready.catch(() => {})
        const m: Mount = { s, actions, source: ctx.uiSession.bindingSource(ref), button: button.current, row: r }
        mount.current = m; mounts.add(m)
        return () => { mounts.delete(m); mount.current = null; ref.release() }
      }, [s, actions])
      R.useLayoutEffect(() => { if (mount.current) Object.assign(mount.current, { draft: semantic, hasStore: !!props.useStore, renderRev: state?.draftRev }) })
      R.useEffect(() => { void restore(r) }, [r])
      R.useEffect(() => { if (mount.current) applyResult(mount.current, false) }, [r, r.version, actions, semantic, state])
      const b = (label: string, run: () => void) => h('button', { type: 'button', onClick: run }, label)
      const row = r.row, ready = row?.state === 'ready', error = row?.state === 'error'
      return h('div', { style: { position: 'relative' } }, h('button', { type: 'button', ref: button, title: '在外部编辑器中编辑草稿 (Ctrl+G)', 'aria-label': '外部编辑草稿',
        disabled: !!row || !!r.busy, onClick: () => open(mount.current) }, '外部编辑'),
        (r.note || ready || error) && h('div', { role: 'status', style: { position: 'absolute', bottom: '100%', right: 0, zIndex: 2, width: 'min(28rem, 70vw)', padding: 8, background: 'Canvas', color: 'CanvasText', border: '1px solid', whiteSpace: 'normal' } },
          error ? row.error : ready ? (r.confirmed ? '回填确认待重试。' : '外部结果已保留；未确认前不会覆盖当前草稿。') : null,
          r.note && h('div', null, r.note), ready && !r.confirmed && h('textarea', { readOnly: true, value: row.text, 'aria-label': '外部编辑结果（可复制）', style: { width: '100%' } }),
          ready && !r.confirmed && b('用外部结果替换当前草稿', () => applyResult(mount.current, true)),
          (error || ready) && b(r.confirmed ? '重试确认' : ready ? '保留当前草稿并丢弃外部结果' : '知道了，保留原稿', () => ack(r)),
          r.note && b('关闭提示', () => { r.note = ''; emit(r) })))
    }
    ctx.slots.inject('conversation.input.right', () => {
      const store = ctx.slots.entries('conversation.session').find(e => e.store && 'spec' in e.store && e.store.spec?.persist === 'dsh.conversation')?.store
      return ctx.slots.register({ name: 'conversation.input.right', id: key, ...(store ? { store } : {}) }, Button)
    })
    ctx.effect(() => ctx.shortcuts.register({ id: 'externalEditor.open' as import('@deepseek-ai/dsh-client-shortcuts/client').ShortcutCommandId, label: () => '外部编辑草稿', aliases: [], defaults: { 'desktop:windows': { code: 'KeyG', modifiers: ['primary'] } }, regions: ['editable'], modals: [],
      resolve({ target, modal }) {
        const field = target?.closest<HTMLElement>(input)
        if (!field || modal || !field.contains(document.activeElement)) return { status: 'pass' }
        const m = [...mounts].find(m => m.button?.closest(root) === field.closest(root))
        if (!m) return { status: 'pass' }
        if (!field.isContentEditable || m.row.busy || m.row.row) return { status: 'blocked', reason: '原对话当前不可外部编辑。' }
        return { status: 'handled', run: () => open(m) }
      } }))
    ctx.effect(() => () => { closed = true; for (const r of rows.values()) { watch(r, false); emit(r); forgetOrigin(r) } rows.clear() })
  } }
} })
