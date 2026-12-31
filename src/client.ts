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
  type ConfigOp = { op: 'set' | 'unset'; path: string[]; value?: string }
  interface ConfigSnapshot {
    status: string; value?: Record<string, unknown>; revision?: number; writable: boolean
  }
  interface ConfigForm {
    getSnapshot(): ConfigSnapshot
    subscribe(listener: () => void): () => void
    mutate(ops: readonly ConfigOp[], revision?: number): Promise<boolean>
  }
  interface ConfigPageProps { view?: 'summary' | 'page' }
  interface Row {
    s: string; listeners: Set<() => void>; version: number; row: Receipt | null
    busy?: boolean; note?: string; tried?: boolean; confirmed?: boolean; timer?: ReturnType<typeof setInterval>
    origin?: { ref: import('@deepseek-ai/dsh-api-session-controller/client').SessionReference; id: string; actions: Actions; base: string; revision: number; expected: string; rev: number }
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
      && Number.isSafeInteger(value.revision) && ((value.state === 'editing' && (value.text === undefined || typeof value.text === 'string')) || (value.state === 'ready' && typeof value.text === 'string')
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
  return { inject: ['slots', 'shortcuts', 'sessions', 'uiSession', 'configForms'], apply(ctx: Context) {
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
    function anchorCard(card: HTMLElement, anchor: string) {
      const previousAnchor = card.style.getPropertyValue('anchor-name')
      card.style.setProperty('anchor-name', previousAnchor && previousAnchor !== 'none' ? `${previousAnchor}, ${anchor}` : anchor)
      return () => card.style.setProperty('anchor-name', previousAnchor)
    }
    function coverComposer(card: HTMLElement, anchor: string, preview: { current: HTMLElement | null }) {
      const mask = card.ownerDocument.createElement('div'), wasInert = card.inert
      const release = anchorCard(card, anchor)
      mask.style.cssText = `position:absolute;position-anchor:${anchor};inset:anchor(top) anchor(right) anchor(bottom) anchor(left);z-index:2;box-sizing:border-box;display:grid;grid-template-rows:minmax(2em,1fr) auto;overflow:auto;padding:6px 12px;background:Canvas;color:CanvasText;white-space:normal;overflow-wrap:anywhere;`
      mask.style.borderRadius = getComputedStyle(card).borderRadius
      const text = card.ownerDocument.createElement('div'), hint = card.ownerDocument.createElement('div')
      text.style.cssText = 'overflow:auto;white-space:pre-wrap;user-select:text;'
      text.tabIndex = 0
      text.setAttribute('role', 'region'); text.setAttribute('aria-label', '当前对话草稿（只读）')
      preview.current = text
      hint.setAttribute('role', 'status')
      hint.textContent = 'Ctrl+S 保存即回填，关闭整个窗口后解锁。未保存的修改可能丢失。'
      mask.append(text, hint)
      mask.ondragover = mask.ondrop = event => { event.preventDefault(); event.stopPropagation() }
      card.after(mask)
      card.inert = true
      return () => { preview.current = null; mask.remove(); card.inert = wasInert; release() }
    }
    function receive(r: Row, row: Receipt | null) {
      if (closed) return
      if (r.row?.state === 'editing' && (!row || row.id !== r.row.id || row.base !== r.row.base || row.revision !== r.row.revision)) {
        report(r, '无法确认本轮窗口已关闭，正在重试。')
        return
      }
      if (row?.id !== r.origin?.id) forgetOrigin(r)
      if (r.row?.id !== row?.id) { r.tried = false; r.confirmed = false }
      r.row = row; r.note = ''; watch(r, row?.state === 'editing'); emit(r)
    }
    function watch(r: Row, on: boolean) {
      if (on && !r.timer) r.timer = setInterval(() => { void poll(r) }, 350)
      if (!on && r.timer) { clearInterval(r.timer); r.timer = undefined }
    }
    function report(r: Row, err: unknown) { if (!closed) { r.note = String(record(err) && err.message || err); emit(r) } }
    // A slow startup read must not block a click or overwrite a newer receipt.
    async function restore(r: Row) {
      if (r.busy) return
      const version = r.version
      try { const row = await request('status', r.s); if (!r.busy && r.version === version) receive(r, row) }
      catch (err) {
        if (!closed && !r.busy && r.version === version && !(record(err) && err.denied)) watch(r, true)
      }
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
        r.origin = { ref, id, actions: m.actions, base, revision, expected: base, rev: revision }; r.busy = true; r.note = ''; emit(r)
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
    async function copy(r: Row, text: string) {
      try { await navigator.clipboard.writeText(text) }
      catch { report(r, '无法访问剪贴板，请选中下方正文手动复制。') }
    }
    function applyResult(m: Mount | null, manual: boolean) {
      if (closed || !m) return
      const r = m.row, row = r.row
      if (!row || row.state === 'error' || row.text === undefined || r.busy || r.confirmed || (!manual && r.tried)) return
      const origin = r.origin
      if (!manual && origin?.actions !== m.actions) return
      try {
        const state = snap(m)
        if (manual) {
          if (row.state !== 'ready' || !window.confirm('使用外部草稿替换当前输入内容？不会发送消息。')) return
          const current = snap(m)
          if (r.row !== row || current.draft !== state.draft || current.draftRev !== state.draftRev) blocked('确认期间原稿已变化，请重新确认。')
        }
        if (!manual && (!origin || origin.id !== row.id || origin.base !== row.base || origin.revision !== row.revision || state.draft !== origin.expected || state.draftRev !== origin.rev)) blocked('原草稿已经变化。')
        if (reserved.test(row.text)) {
          if (row.state === 'editing') return
          blocked('外部结果含输入框会移除的保留字符；请复制结果另存。')
        }
        if (state.draft !== row.text) {
          if (!m.actions.insertText(row.text, { start: 0, end: state.draft.length, draftRev: state.draftRev })) blocked('回填时原草稿已改变。')
          const next: unknown = m.source.getSnapshot().hooks.input?.getSnapshot()
          if (!record(next) || next.draft !== row.text || typeof next.draftRev !== 'number') blocked('无法确认输入框已完整回填；保留外部结果。')
          if (origin) { origin.expected = row.text; origin.rev = next.draftRev }
          m.actions.persistDraft()
        }
        if (row.state === 'ready') void ack(r)
      } catch (e) { r.tried = true; if (row.state === 'ready') report(r, e) }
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
      const anchor = R.useRef(''), preview = R.useRef<HTMLElement | null>(null)
      if (!anchor.current) anchor.current = `--external-editor-${++anchorId}`
      const row = r.row, error = row?.state === 'error'
      const ready = row?.state === 'ready' && (r.tried || r.origin?.actions !== actions || r.confirmed && !r.busy)
      R.useLayoutEffect(() => {
        const card = button.current?.closest<HTMLElement>('[data-composer-card]')
        if (editing && !pending && card) return coverComposer(card, anchor.current, preview)
        if (ready && card) return anchorCard(card, anchor.current)
      }, [s, editing, pending, ready])
      R.useLayoutEffect(() => {
        if (preview.current) preview.current.textContent = state?.draft ?? ''
      }, [s, editing, pending, state?.draft])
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
      return h('div', { style: { position: 'relative' } }, h('button', { type: 'button', ref: button, title: window.location.protocol === 'dsh-app:' ? '在外部编辑器中编辑草稿 (Ctrl+G)' : '在外部编辑器中编辑草稿', 'aria-label': '外部编辑草稿',
        disabled: !!row || !!r.busy, onClick: () => open(mount.current) }, '外部编辑'),
        (r.note || ready || error) && h('div', { role: 'status', style: { position: 'absolute', bottom: ready ? `anchor(${anchor.current} top, 100%)` : '100%', right: ready ? `anchor(${anchor.current} right, 0px)` : 0, zIndex: 2, width: ready ? `anchor-size(${anchor.current} width, 70vw)` : 'min(28rem, 70vw)', boxSizing: 'border-box', padding: 12, borderRadius: 12, background: 'Canvas', color: 'CanvasText', border: '1px solid', whiteSpace: 'normal' } },
          error ? row.error : ready ? (r.confirmed ? '回填确认待重试。' : '外部草稿未自动回填') : null,
          ready && !r.confirmed && b('复制', () => copy(r, row.text)),
          r.note && h('div', null, r.note), ready && !r.confirmed && h('textarea', { readOnly: true, rows: 4, value: row.text, 'aria-label': '外部草稿正文', style: { display: 'block', width: '100%', boxSizing: 'border-box', marginBlock: 8 } }),
          ready && !r.confirmed && b('保留当前输入内容', () => {
            if (window.confirm('保留当前输入内容并丢弃外部草稿？') && row === r.row) return ack(r)
          }),
          ready && !r.confirmed && b('使用外部草稿', () => { if (row === r.row) applyResult(mount.current, true) }),
          (error || (ready && r.confirmed)) && b(r.confirmed ? '重试确认' : '知道了，保留当前输入内容', () => ack(r)),
          r.note && b('关闭提示', () => { r.note = ''; emit(r) })))
    }
    const editorChoices = [{ id: 'cudatext', name: 'CudaText' }, { id: 'sublime', name: 'Sublime Text' }] as const
    const configCtx = ctx as unknown as {
      configForms: {
        get(id: string): ConfigForm
        whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void
      }
      slots: {
        inject(name: string, callback: () => () => void): () => void
        register(options: { name: string; key: string }, component: (props: ConfigPageProps) => unknown): () => void
      }
    }
    const configForm = configCtx.configForms.get('dsh-external-editor')
    function ConfigPage(props: ConfigPageProps) {
      const snapshot = R.useSyncExternalStore(
        R.useCallback((listener: () => void) => configForm.subscribe(listener), []),
        () => configForm.getSnapshot(),
      )
      const values: Record<string, unknown> = record(snapshot.value) ? snapshot.value : {}
      const fromSnapshot = {
        editor: typeof values.editor === 'string' && values.editor ? values.editor : 'cudatext',
        cudatextExecutable: typeof values.cudatextExecutable === 'string' ? values.cudatextExecutable : '',
        sublimeExecutable: typeof values.sublimeExecutable === 'string' ? values.sublimeExecutable : '',
      }
      const [draft, setDraft] = R.useState(fromSnapshot)
      const [saving, setSaving] = R.useState(false)
      const [note, setNote] = R.useState('')
      R.useEffect(() => { setDraft(fromSnapshot) }, [snapshot.revision])
      if (props.view === 'summary') return h('span', null, '默认外部编辑器与程序路径')
      if (snapshot.status === 'loading') return h('div', { role: 'status' }, '正在读取插件配置…')
      if (snapshot.status === 'unavailable') return h('div', { role: 'status' }, '当前环境无法读取插件配置。')
      const disabled = !snapshot.writable || saving
      async function save() {
        if (saving) return
        setSaving(true); setNote('')
        try {
          const ops: ConfigOp[] = [{ op: 'set', path: ['editor'], value: draft.editor }]
          for (const key of ['cudatextExecutable', 'sublimeExecutable'] as const) {
            ops.push(draft[key] ? { op: 'set', path: [key], value: draft[key] } : { op: 'unset', path: [key] })
          }
          const accepted = await configForm.mutate(ops, snapshot.revision)
          setNote(accepted ? '已保存。' : '保存被拒绝，请刷新后重试。')
        } catch {
          setNote('保存失败，请稍后重试。')
        } finally { setSaving(false) }
      }
      const input = (value: string, onChange: (value: string) => void, placeholder: string, key: string) =>
        h('input', { key, type: 'text', value, placeholder, disabled, spellCheck: false,
          onChange: (event: { target: { value: string } }) => onChange(event.target.value),
          style: { width: '100%', padding: '6px 8px', boxSizing: 'border-box' } })
      return h('form', {
        'data-external-editor-config': '',
        onSubmit: (event: { preventDefault(): void }) => { event.preventDefault(); void save() },
        style: { display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 640 },
      },
        h('label', null, h('div', { style: { marginBottom: 6 } }, '默认外部编辑器'),
          h('select', {
            value: draft.editor, disabled,
            onChange: (event: { target: { value: string } }) => setDraft({ ...draft, editor: event.target.value }),
            style: { width: '100%', padding: '6px 8px', boxSizing: 'border-box' },
          }, editorChoices.map(choice => h('option', { key: choice.id, value: choice.id }, choice.name)))),
        h('label', null, h('div', { style: { marginBottom: 6 } }, 'CudaText 路径（可选）'),
          input(draft.cudatextExecutable, value => setDraft({ ...draft, cudatextExecutable: value }), '例：C:\\Program Files\\CudaText\\cudatext.exe', 'cudatext'),
          h('div', { style: { fontSize: 12, opacity: 0.75, marginTop: 4 } }, '留空时自动查找 cudatext.exe。')),
        h('label', null, h('div', { style: { marginBottom: 6 } }, 'Sublime Text 路径（可选）'),
          input(draft.sublimeExecutable, value => setDraft({ ...draft, sublimeExecutable: value }), '例：C:\\Program Files\\Sublime Text\\sublime_text.exe', 'sublime'),
          h('div', { style: { fontSize: 12, opacity: 0.75, marginTop: 4 } }, '留空时自动查找 sublime_text.exe。')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('button', { type: 'submit', disabled }, saving ? '保存中…' : '保存'),
          h('button', { type: 'button', disabled: saving, onClick: () => { setDraft(fromSnapshot); setNote('') } }, '重置'),
          note && h('span', { role: 'status' }, note)))
    }
    ctx.slots.inject('conversation.input.right', () => {
      const store = ctx.slots.entries('conversation.session').find(e => e.store && 'spec' in e.store && e.store.spec?.persist === 'dsh.conversation')?.store
      return ctx.slots.register({ name: 'conversation.input.right', id: key, ...(store ? { store } : {}) }, Button)
    })
    ctx.effect(() => configCtx.configForms.whileServed(['dsh-external-editor'], () =>
      configCtx.slots.inject('plugins.row.config', () => configCtx.slots.register({
        name: 'plugins.row.config', key: 'dsh-external-editor#dsh-external-editor',
      }, ConfigPage))))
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
