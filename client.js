window.__ModuleLoader__.load({
  id: '@local/reasoninglens',
  factory: require => {
    const React = require('react')
    const { createSnapshotStore } = require('@deepseek-ai/dsh-client-store')

    const NS = 'reasoninglens'
    const ID = '@local/reasoninglens'
    const KIND = 'reasoning'
    const TARGET_LANGUAGE = 'zh'

    const en = {
      title: 'Thinking',
      guideTitle: 'Thinking',
      guide: 'Full thinking history, grouped by turn, collapsible, auto-translated.',
      viewOriginal: 'Original',
      viewTranslated: 'Translated',
      fold: 'Collapse',
      unfold: 'Expand',
      empty: 'No thinking yet. Reasoning appears here as the agent writes.',
      live: 'Thinking…',
      failed: 'Translation unavailable — showing original.',
      turnLabel: 'Turn {n}',
      stepLabel: 'Step {n}',
      stepCount: '{n} thinking',
      loadingEarlier: 'Loading earlier history…',
      retryLoad: 'Failed to load earlier history — click to retry',
      backToBottom: 'Back to bottom',
      statsTitle: 'Activity',
      statsTurns: '{n} turns',
    }
    const zh = {
      title: '思考',
      guideTitle: '思考',
      guide: '完整思考历史，按轮分组、可折叠、自动翻译。',
      viewOriginal: '查看原文',
      viewTranslated: '查看译文',
      fold: '折叠',
      unfold: '展开',
      empty: '还没有思考内容。模型写作时思考会实时出现在这里。',
      live: '思考中…',
      failed: '翻译暂不可用，显示原文。',
      turnLabel: '第 {n} 轮',
      stepLabel: '第 {n} 步',
      stepCount: '{n} 次思考',
      loadingEarlier: '加载更早历史…',
      retryLoad: '加载更早历史失败，点击重试',
      backToBottom: '回到最下方',
      statsTitle: '增量',
      statsTurns: '{n} 轮',
    }

    // Split text into translatable fragments (blank-line separated, capped by the remote limit).
    function fragments(text, maxChars) {
      const out = []
      for (const block of String(text).split(/\n\s*\n/)) {
        if (!block.trim()) continue
        if (block.length <= maxChars) { out.push(block); continue }
        let rest = block
        while (rest.length > maxChars) { out.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars) }
        if (rest) out.push(rest)
      }
      return out
    }

    // Reasoning text of one assistant block list (AssistantBlock union of
    // dsh-client-ui-conversation records.ts: text | reasoning | image | ...).
    function reasoningOfBlocks(blocks) {
      const out = []
      for (const b of blocks || []) {
        if (b && b.kind === 'reasoning' && typeof b.text === 'string' && b.text) out.push(b.text)
      }
      return out.join('\n\n')
    }

    function hasReasoning(blocks) {
      for (const b of blocks || []) { if (b && b.kind === 'reasoning') return true }
      return false
    }

    // Full reasoning history from the CHAT view snapshot (ChatSnapshot of
    // dsh-client-ui-chat), grouped into two levels:
    //   level 1 = one Turn (AssistantChatData.turn)
    //   level 2 = one thinking step inside the turn (AssistantChatData.step)
    // Reasoning blocks live in chat rows (ChatNodeStore.values(), kind
    // 'assistant-step' carrying AssistantChatData with status turn step blocks):
    // both streaming and settled steps carry them there. The legacy message
    // slice drops reasoning as turn-process content and is only a fallback.
    function collectTurns(chat) {
      if (!chat) return []
      const rows = (chat.nodes && typeof chat.nodes.values === 'function')
        ? chat.nodes.values() : []
      const map = new Map()
      const add = (turnNo, stepNo, seq, text, running, time) => {
        if (!text) return
        const t = typeof turnNo === 'number' ? turnNo : 0
        const s = typeof stepNo === 'number' ? stepNo : 0
        let turn = map.get(t)
        if (!turn) { turn = new Map(); map.set(t, turn) }
        const key = t + ':' + s
        const existing = turn.get(key)
        if (existing) {
          if (seq > existing.anchorSeq) {
            existing.anchorSeq = seq
            existing.text = text
            existing.running = running
            existing.time = time
          }
        } else {
          turn.set(key, { key, step: s, anchorSeq: seq, text, running, time })
        }
      }
      for (const n of rows) {
        if (!n || n.kind !== 'assistant-step') continue
        const d = n.data || {}
        add(d.turn, d.step, typeof n.anchorSeq === 'number' ? n.anchorSeq : 0,
          reasoningOfBlocks(d.blocks), d.status === 'running', d.time)
      }
      if (map.size === 0 && chat.legacy) {
        const nodes = chat.legacy.nodes || []
        for (const n of nodes) {
          if (!n || n.kind !== 'assistant') continue
          add(n.turn, n.step, typeof n.seq === 'number' ? n.seq : 0,
            reasoningOfBlocks(n.blocks), false, n.time)
        }
        const partial = chat.legacy.partial
        if (partial && hasReasoning(partial.blocks)) {
          add(partial.turn, partial.step, 1e9, reasoningOfBlocks(partial.blocks), true, partial.time)
        }
      }
      const turns = []
      for (const [turnNo, stepsMap] of map) {
        const steps = [...stepsMap.values()].sort((a, b) => a.step - b.step || a.anchorSeq - b.anchorSeq)
        turns.push({ turn: turnNo, steps })
      }
      turns.sort((a, b) => a.turn - b.turn)
      return turns
    }

    // Session-panel-style activity bar chart: one bar per turn, height scaled
    // to that turn's thinking count. The newest turn is highlighted.
    function StatsChart({ turns, t }) {
      const h = React.createElement
      if (!turns.length) return null
      const counts = turns.map(turn => turn.steps.length)
      const max = Math.max.apply(null, counts) || 1
      const total = counts.reduce((a, b) => a + b, 0)
      const bars = turns.map((turn, i) => {
        const pct = Math.max(8, Math.round(counts[i] / max * 100))
        const newest = i === turns.length - 1
        return h('div', {
          className: 'rib-bar-col', key: 'bar-' + turn.turn,
          title: fill(t('turnLabel'), turn.turn) + ' · ' + fill(t('stepCount'), counts[i]),
        }, h('div', {
          className: 'rib-bar' + (newest ? ' rib-bar-new' : ''),
          style: { height: pct + '%' },
        }))
      })
      return h('div', { className: 'rib-stats' },
        h('div', { className: 'rib-stats-head' },
          h('span', { className: 'rib-stats-title' }, t('statsTitle')),
          h('span', { className: 'rib-stats-count' }, fill(t('statsTurns'), turns.length) + ' · ' + fill(t('stepCount'), total)),
        ),
        h('div', { className: 'rib-chart' }, bars),
      )
    }

    // Per-step translator: every thinking step has its own translation store
    // and its own translated/original view. The remote is resolved lazily on
    // every use (it mounts asynchronously via the official bundle) and is
    // never read without being injected — see apply()'s ctx.inject wiring.
    function createTranslator(ctx, sessionId, key, getRemote) {
      const transStore = createSnapshotStore({ text: '', pending: false, failed: false })
      const viewStore = createSnapshotStore({ view: 'translated' })
      const cache = new Map()
      const signal = new AbortController().signal
      let limit = 2000
      let provider = 'bing'
      let ready = false
      let probing = false
      let lastProbe = 0
      let token = 0
      let timer = null
      let lastText = ''

      function resolve() {
        const tr = getRemote()
        return tr && typeof tr.limits === 'function' && typeof tr.translate === 'function' ? tr : null
      }

      function probe(tr) {
        if (probing) return
        const now = Date.now()
        if (now - lastProbe < 3000) return
        lastProbe = now
        probing = true
        Promise.resolve(tr.limits(signal)).then(r => {
          probing = false
          if (!r || !r.ok) return
          limit = Math.max(256, r.value.maxTextChars || 2000)
          const p = r.value.preferences && r.value.preferences.provider
          const avail = r.value.availableProviders || []
          provider = p && avail.indexOf(p) >= 0 ? p : 'bing'
          ready = true
          if (lastText) schedule(lastText)
        }).catch(() => { probing = false })
      }

      // StepView schedules a debounced (re)translation whenever its text changes.
      function schedule(text) {
        lastText = text
        if (timer !== null) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          const tr = resolve()
          if (!tr) {
            // No translation remote yet: keep the original and say so once,
            // instead of throwing every 250ms (the old error storm).
            if (text) {
              const cur = transStore.getSnapshot()
              if (!cur.failed || cur.text !== '') transStore.set({ text: '', pending: false, failed: true })
            } else {
              const cur = transStore.getSnapshot()
              if (cur.failed || cur.text !== '') transStore.set({ text: '', pending: false, failed: false })
            }
            return
          }
          if (!ready) { probe(tr); return }
          if (text) translate(tr, text)
          else {
            const cur = transStore.getSnapshot()
            if (cur.text !== '' || cur.failed) transStore.set({ text: '', pending: false, failed: false })
          }
        }, 250)
      }

      function translate(tr, text) {
        const mine = ++token
        const parts = fragments(text, limit)
        const done = []
        let failed = false
        ;(async () => {
          for (const part of parts) {
            if (mine !== token) return
            if (cache.has(part)) { done.push(cache.get(part)); continue }
            transStore.set({ text: done.join('') + part, pending: true, failed })
            try {
              const r = await tr.translate(
                { text: part, targetLanguage: TARGET_LANGUAGE, provider, sessionId }, signal)
              if (mine !== token) return
              if (!r.ok) throw (r.error || new Error('translation failed'))
              cache.set(part, r.value)
              done.push(r.value)
            } catch (_e) {
              if (mine !== token) return
              failed = true
              done.push(part)
            }
          }
          if (mine === token) transStore.set({ text: done.join(''), pending: false, failed })
        })()
      }

      return {
        translation: transStore,
        view: viewStore,
        schedule,
        retry() { if (lastText) schedule(lastText) },
        toggleView() {
          viewStore.set({
            view: viewStore.getSnapshot().view === 'translated' ? 'original' : 'translated',
          })
        },
        dispose() { if (timer !== null) clearTimeout(timer); token += 1 },
      }
    }

    function ReasonIcon({ size = 16 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M2 3h12v8H6l-3 2.5V11H2z' }),
        h('path', { d: 'M5 6h6M5 8.5h4' }),
      )
    }

    // Read one ObservableSnapshot store ({ subscribe, getSnapshot }) as a hook,
    // tolerating a malformed inject face by rendering empty instead of crashing
    // (a crashed keyed slot entry abdicates and leaves the tab body empty).
    function useStoreSafe(store) {
      const subscribe = store && typeof store.subscribe === 'function'
        ? store.subscribe : () => () => {}
      const getSnapshot = store && typeof store.getSnapshot === 'function'
        ? () => store.getSnapshot() : () => undefined
      return React.useSyncExternalStore(subscribe, getSnapshot)
    }

    function fill(template, n) {
      return String(template).replace('{n}', String(n))
    }

    // Level 2: one thinking step. Owns its own translator (per-step translation
    // and per-step original/translated toggle) and its own collapse state.
    function Step({ step, expanded, onToggle, getTranslator, t }) {
      const h = React.createElement
      const translator = React.useMemo(() => getTranslator(step.key), [step.key])
      const trans = useStoreSafe(translator && translator.translation)
      const view = useStoreSafe(translator && translator.view)
      React.useEffect(() => {
        if (translator && expanded) translator.schedule(step.text)
      }, [translator, step.text, expanded])
      const translated = (view && view.view) === 'translated'
      const text = translated ? ((trans && trans.text) || step.text) : step.text
      const failed = translated && trans && trans.failed
      return h('div', { className: 'rib-step' },
        h('div', { className: 'rib-step-head' },
          h('button', {
            className: 'rib-twisty',
            onClick: onToggle,
            'aria-expanded': expanded,
          }, (expanded ? '▾ ' : '▸ ') + fill(t('stepLabel'), step.step)),
          step.running && h('span', { className: 'rib-live' }, t('live')),
          expanded && h('button', {
            className: 'rib-btn',
            onClick: () => translator.toggleView(),
          }, translated ? t('viewOriginal') : t('viewTranslated')),
        ),
        expanded && h('div', { className: 'rib-step-body' },
          h('div', { className: 'rib-text' }, text || t('empty')),
          failed && h('div', { className: 'rib-fail' }, t('failed')),
        ),
      )
    }

    // Entry-level inject faces are re-bound by the slot renderer: a plain value
    // arrives verbatim, but every entry `hooks` source is turned into a
    // `use<Name>` selector hook (hooks.session -> useSession) and the raw
    // `hooks` object is NOT passed through. Session state must therefore be
    // read with the standard `useSession` prop (or an observable you own, read
    // via useSyncExternalStore like the translator stores below).
    function Panel({ t, sessionId, useConversation, useSession, getTranslator, loadOlder }) {
      // Standard props of the session-scoped keyed slot: useConversation is the
      // ConversationSnapshot selector hook; the chat view snapshot carries the
      // assembled conversation nodes and the streaming partial.
      const chat = useConversation(s => (s && s.views && typeof s.views.get === 'function')
        ? s.views.get('chat') : undefined)
      // Derive every render (the scan is cheap) so streaming rows update even
      // if the published snapshot object identity is stable.
      const turns = collectTurns(chat)
      const latestTurn = turns.length ? turns[turns.length - 1].turn : null
      // The standard `useSession` selector hook is the only path to the
      // session snapshot here: entry-level `hooks` are re-bound by the renderer
      // into `use<Name>` props (hooks.session arrives undefined), which is why
      // the old raw-hook read saw hasMore=false forever and never paged.
      const sessionSnap = useSession ? useSession(s => s) : undefined

      const [turnOverrides, setTurnOverrides] = React.useState({})
      const [stepOverrides, setStepOverrides] = React.useState({})
      const [followBottom, setFollowBottom] = React.useState(true)
      const bodyRef = React.useRef(null)
      const draggingRef = React.useRef(false)

      // Reset presentation state when the tab is pointed at another session.
      React.useEffect(() => {
        setFollowBottom(true)
        setTurnOverrides({})
        setStepOverrides({})
      }, [sessionId])

      // Progressive auto-load of earlier history until the whole session is in
      // the Chat window. `session.loadOlder()` (no deferConsumption) fetches one
      // page and consumes it before settling, so the ChatSnapshot grows; the
      // snapshot then flips back to 'idle' and the next page is requested.
      // 'pendingConsumption' belongs to the official Chat's deferred loader
      // (ui-chat calls loadOlder({ deferConsumption: true })) and is left for
      // that view to consume. A failed page stops here and offers the retry
      // button.
      const hasMore = !!(sessionSnap && sessionSnap.hasMore)
      const loadStatus = sessionSnap && sessionSnap.historyLoadStatus
      React.useEffect(() => {
        if (!hasMore) return
        if (loadStatus === 'idle' && typeof loadOlder === 'function') loadOlder()
      }, [hasMore, loadStatus])

      // Keep the view glued to the newest thinking unless the user took over.
      React.useLayoutEffect(() => {
        if (!followBottom || draggingRef.current) return
        const el = bodyRef.current
        if (el) el.scrollTop = el.scrollHeight
      })

      const onScroll = () => {
        const el = bodyRef.current
        if (!el) return
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight
        setFollowBottom(dist < 24)
      }
      const onPointerDown = () => { draggingRef.current = true }
      const onPointerUp = () => {
        draggingRef.current = false
        onScroll()
      }
      const backToBottom = () => {
        setFollowBottom(true)
        const el = bodyRef.current
        if (el) el.scrollTop = el.scrollHeight
      }

      const turnExpanded = (turnNo) => {
        const o = turnOverrides[turnNo]
        return o === undefined ? turnNo === latestTurn : o
      }
      const stepExpanded = (key) => {
        const o = stepOverrides[key]
        return o === undefined ? true : o
      }
      const toggleTurn = (turnNo) => setTurnOverrides(prev => ({ ...prev, [turnNo]: !turnExpanded(turnNo) }))
      const toggleStep = (key) => setStepOverrides(prev => ({ ...prev, [key]: !stepExpanded(key) }))

      const h = React.createElement
      const children = []
      for (const turn of turns) {
        const te = turnExpanded(turn.turn)
        children.push(h('div', { className: 'rib-turn', key: 'turn-' + turn.turn },
          h('div', { className: 'rib-turn-head' },
            h('button', {
              className: 'rib-twisty rib-turn-twisty',
              onClick: () => toggleTurn(turn.turn),
              'aria-expanded': te,
            }, (te ? '▾ ' : '▸ ') + fill(t('turnLabel'), turn.turn)),
            h('span', { className: 'rib-count' }, fill(t('stepCount'), turn.steps.length)),
          ),
          te && turn.steps.map(step => h(Step, {
            key: step.key,
            step,
            expanded: stepExpanded(step.key),
            onToggle: () => toggleStep(step.key),
            getTranslator,
            t,
          })),
        ))
      }
      if (children.length === 0) children.push(h('div', { className: 'rib-empty', key: 'empty' }, t('empty')))
      if (hasMore && loadStatus === 'error') {
        children.push(h('button', {
          key: 'retry-load',
          className: 'rib-btn rib-retry',
          onClick: () => { if (typeof loadOlder === 'function') loadOlder() },
        }, t('retryLoad')))
      }

      return h('div', { className: 'rib-root' },
        h('div', { className: 'rib-head' },
          h('span', { className: 'rib-title' }, t('title')),
          sessionSnap && sessionSnap.loadingOlder && h('span', { className: 'rib-live' }, t('loadingEarlier')),
        ),
        h(StatsChart, { turns, t }),
        h('div', {
          className: 'rib-body',
          ref: bodyRef,
          onScroll,
          onPointerDown,
          onPointerUp,
          onPointerCancel: onPointerUp,
        }, children),
        !followBottom && h('button', {
          className: 'rib-btn rib-back',
          onClick: backToBottom,
        }, t('backToBottom')),
      )
    }

    // Boundary: surface any future entry crash as visible text in the tab body
    // instead of a silent abdication (the slots renderer retires a crashed
    // keyed entry, so the pane would draw nothing at all).
    class PanelBoundary extends React.Component {
      constructor(props) { super(props); this.state = { err: null } }
      static getDerivedStateFromError(err) { return { err } }
      render() {
        const h = React.createElement
        if (this.state.err) {
          const detail = (this.state.err && (this.state.err.stack || this.state.err.message)) || String(this.state.err)
          return h('div', { className: 'rib-root' },
            h('div', { className: 'rib-body' }, 'reasoninglens crashed: ' + detail))
        }
        return this.props.children
      }
    }

    function PanelEntry(props) {
      const h = React.createElement
      return h(PanelBoundary, null, h(Panel, props))
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      const models = new Map()
      // Official cot-translation remote mounts asynchronously; only a context
      // that declared `remote.cotTranslation` may read it. We acquire one
      // lazily so the tab still renders (original text) when the official
      // translation bundle is absent or late.
      let translationRemote = null
      ctx.inject(['remote', 'remote.cotTranslation'], (child) => {
        try { translationRemote = child.remote.cotTranslation } catch (_e) { translationRemote = null }
        if (translationRemote) {
          for (const model of models.values()) {
            for (const tr of model.steps.values()) tr.retry()
          }
        }
        return () => { translationRemote = null }
      })
      const getRemote = () => translationRemote

      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'reasoninglens: labels')
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: ID,
        kind: KIND,
        priority: 'extension',
        title: () => t('title'),
        guide: [{
          id: 'reasoning',
          order: 60,
          title: () => t('guideTitle'),
          description: () => t('guide'),
          icon: ReasonIcon,
        }],
      }), 'reasoninglens: sidebar tab')

      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: ID,
        locale: NS,
        inject: (sessionId) => {
          try {
            let model = models.get(sessionId)
            if (!model) { model = { steps: new Map() }; models.set(sessionId, model) }
            return {
              // Resolve the binding lazily: the session may be retained after
              // this inject face was first built (the tab can mount before the
              // Chat view's reference exists).
              loadOlder: () => {
                const b = ctx.sessions && typeof ctx.sessions.binding === 'function'
                  ? ctx.sessions.binding(sessionId) : undefined
                if (b && b.session) void b.session.loadOlder()
              },
              getTranslator: (key) => {
                let tr = model.steps.get(key)
                if (!tr) { tr = createTranslator(ctx, sessionId, key, getRemote); model.steps.set(key, tr) }
                return tr
              },
            }
          } catch (e) {
            // Surface any inject-time exception inside the panel itself so it is
            // observable, instead of silently abdicating the slot entry.
            const msg = 'ERR ' + (e && (e.stack || e.message) || String(e))
            const errStore = createSnapshotStore({ text: msg, pending: false, failed: false })
            const viewStore = createSnapshotStore({ view: 'translated' })
            const errTranslator = {
              translation: errStore,
              view: viewStore,
              schedule() {},
              retry() {},
              toggleView() {},
              dispose() {},
            }
            return {
              loadOlder: () => {},
              getTranslator: () => errTranslator,
            }
          }
        },
      }, PanelEntry))
    }

    const inject = ['remote', 'slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'sessions']

    return { apply, inject }
  },
  meta: () => ({
    stylesheets: {
      'src/client/reasoning.css': {
        text: () => '.rib-root{position:relative;display:flex;flex-direction:column;height:100%;box-sizing:border-box;padding:8px 10px;gap:8px;color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size,13px)}' +
          '.rib-head{display:flex;align-items:center;gap:6px;flex:none;flex-wrap:wrap}' +
          '.rib-title{font-weight:600;flex:1;min-width:60px}' +
          '.rib-live{color:var(--dsw-alias-label-tertiary);font-style:italic}' +
          '.rib-btn{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:4px 6px;border-radius:var(--dsw-radius-md,4px);font-size:12px;font-family:inherit}' +
          '.rib-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}' +
          '.rib-body{white-space:normal;overflow:auto;flex:1;min-height:0;line-height:1.6}' +
          '.rib-stats{flex:none;border:1px solid var(--dsw-alias-border-subtle,rgba(127,127,127,.25));border-radius:var(--dsw-radius-md,6px);padding:6px 8px;background:var(--dsw-alias-bg-subtle,rgba(127,127,127,.05))}' +
          '.rib-stats-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-bottom:6px}' +
          '.rib-stats-title{font-weight:600;font-size:12px}' +
          '.rib-stats-count{color:var(--dsw-alias-label-tertiary);font-size:11px}' +
          '.rib-chart{display:flex;align-items:flex-end;gap:2px;height:34px}' +
          '.rib-bar-col{flex:1;min-width:2px;height:100%;display:flex;align-items:flex-end}' +
          '.rib-bar{width:100%;border-radius:2px 2px 0 0;background:var(--dsw-alias-brand-fg,var(--dsw-alias-accent,#3a7afe));opacity:.55}' +
          '.rib-bar-new{opacity:1}' +
          '.rib-turn{margin-bottom:6px;border:1px solid var(--dsw-alias-border-subtle,rgba(127,127,127,.25));border-radius:var(--dsw-radius-md,6px);overflow:hidden;background:var(--dsw-alias-bg-subtle,rgba(127,127,127,.04))}' +
          '.rib-turn-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 8px;background:var(--dsw-alias-bg-hover,rgba(127,127,127,.06))}' +
          '.rib-count{color:var(--dsw-alias-label-tertiary);font-size:12px;margin-left:auto}' +
          '.rib-step{margin:0;border-top:1px solid var(--dsw-alias-border-subtle,rgba(127,127,127,.2))}' +
          '.rib-step-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 8px 3px 14px}' +
          '.rib-twisty{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:2px 4px;font-family:inherit;font-size:12px;text-align:left}' +
          '.rib-twisty:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}' +
          '.rib-turn-twisty{font-weight:600}' +
          '.rib-text{white-space:pre-wrap;word-break:break-word;line-height:1.6;font-family:inherit}' +
          '.rib-step-body{margin:0;padding:2px 10px 8px 14px}' +
          '.rib-empty{color:var(--dsw-alias-label-tertiary);text-align:center;margin-top:24px}' +
          '.rib-fail{color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,12px);margin-top:8px}' +
          '.rib-retry{margin-top:8px}' +
          '.rib-back{position:absolute;right:14px;bottom:14px;background:var(--dsw-alias-bg-elevated,rgba(127,127,127,.14));border:1px solid var(--dsw-alias-border-subtle,rgba(127,127,127,.3));padding:4px 10px;border-radius:999px;font-size:12px}',
      },
    },
  }),
})
