window.__ModuleLoader__.load({
  id: 'dsh-plugin-reasoninglens',
  factory: require => {
    const React = require('react')
    const { createSnapshotStore } = require('@deepseek-ai/dsh-client-store')

    const NS = 'reasoninglens'
    const ID = 'dsh-plugin-reasoninglens'
    const KIND = 'reasoning'
    const TARGET_LANGUAGE = 'zh'

    const en = {
      title: 'Reasoning Lens',
      guideTitle: 'Reasoning Lens',
      guide: 'Full thinking history, grouped by turn, collapsible, auto-translated.',
      viewOriginal: 'Original',
      viewTranslated: 'Translated',
      translateTurn: 'Translate this turn',
      fold: 'Collapse',
      unfold: 'Expand',
      empty: 'No thinking yet. Reasoning appears here as the agent writes.',
      live: 'Thinking…',
      failed: 'Translation unavailable — showing original.',
      turnLabel: 'Turn {n}',
      stepLabelTurn: 'Thinking {n}',
      toolPlaceholder: 'Calling tools…',
      turnAxis: 'T{n}',
      stepCount: '{n} thinking',
      loadingEarlier: 'Loading earlier history…',
      retryLoad: 'Failed to load earlier history — click to retry',
      backToBottom: 'Back to bottom',
      overviewLabel: 'Thinking overview',
      statsTurns: '{n} turns',
      pinOverview: 'Pin',
      unpinOverview: 'Unpin',
      resizeOverview: 'Resize overview',
      themeLabel: 'Theme',
      themePlain: 'Plain',
      themeMist: 'Mist',
      themeLilac: 'Lilac',
      themeSage: 'Sage',
      themeApricot: 'Apricot',
      themeLotus: 'Lotus',
      fontLabel: 'Font',
      markdownLabel: 'Markdown rendering',
      fontFamilyLabel: 'Family',
      fontDefault: 'Default',
      fontSans: 'Sans',
      fontSerif: 'Serif',
      fontKai: 'Kai',
      fontMono: 'Mono',
      fontSizeLabel: 'Size',
      fontSizeDefault: 'Default',
      lineHeightLabel: 'Line',
      lineCompact: 'Tight',
      lineNormal: 'Normal',
      lineLoose: 'Loose',
    }
    const zh = {
      title: '思考流',
      guideTitle: '思考流',
      guide: '完整思考历史，按轮分组、可折叠、自动翻译。',
      viewOriginal: '查看原文',
      viewTranslated: '查看译文',
      translateTurn: '翻译本轮',
      fold: '折叠',
      unfold: '展开',
      empty: '还没有思考内容。模型写作时思考会实时出现在这里。',
      live: '思考中…',
      failed: '翻译暂不可用，显示原文。',
      turnLabel: '第 {n} 轮',
      stepLabelTurn: '第 {n} 次思考',
      toolPlaceholder: '工具调用中…',
      turnAxis: '第{n}轮',
      stepCount: '{n} 次思考',
      loadingEarlier: '加载更早历史…',
      retryLoad: '加载更早历史失败，点击重试',
      backToBottom: '回到最下方',
      overviewLabel: '思考总览',
      statsTurns: '{n} 轮',
      pinOverview: '固定',
      unpinOverview: '取消固定',
      resizeOverview: '调整总览高度',
      themeLabel: '主题',
      themePlain: '素雅',
      themeMist: '雾蓝',
      themeLilac: '淡紫',
      themeSage: '浅绿',
      themeApricot: '暖杏',
      themeLotus: '藕粉',
      fontLabel: '字体',
      markdownLabel: 'Markdown 渲染',
      fontFamilyLabel: '字体',
      fontDefault: '跟随默认',
      fontSans: '无衬线',
      fontSerif: '宋体',
      fontKai: '楷体',
      fontMono: '等宽',
      fontSizeLabel: '字号',
      fontSizeDefault: '默认',
      lineHeightLabel: '行高',
      lineCompact: '紧凑',
      lineNormal: '标准',
      lineLoose: '宽松',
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
      // Match reasoningOfBlocks: an empty reasoning block is not a thinking step.
      for (const b of blocks || []) {
        if (b && b.kind === 'reasoning' && typeof b.text === 'string' && b.text) return true
      }
      return false
    }

    // Full reasoning history from the CHAT view snapshot (ChatSnapshot of
    // dsh-client-ui-chat), grouped into two levels:
    //   level 1 = one Turn (AssistantChatData.turn)
    //   level 2 = one step inside the turn (AssistantChatData.step): either a
    //            thinking step (reasoning text) or a tool-call placeholder.
    // Reasoning blocks live in chat rows (ChatNodeStore.values(), kind
    // 'assistant-step' carrying AssistantChatData with status turn step blocks):
    // both streaming and settled steps carry them there. The legacy message
    // slice drops reasoning as turn-process content and is only a fallback.

    // Full history from the CHAT view snapshot, as two aligned products:
    //   turns  — thinking turns only (steps with reasoning text), used by the
    //            overview chart and the "第 N 轮" numbering; tool-call steps
    //            never consume a turn number.
    //   blocks — every turn (including tool-only ones), each carrying `rows`:
    //            thinking steps and tool-call placeholders interleaved by real
    //            step order, so a "工具调用中…" row sits right after the
    //            thinking step it follows inside the same turn card. Consecutive
    //            tool-call steps (no thinking step between) share one row.
    //            Only IN-PROGRESS tool calls (DSH isRunningTool) produce a
    //            row; settled tool steps are hidden.
    //
    // A "tool-call-only" step exists twice in ChatSnapshot: a hidden
    // assistant-step row (blocks = [tool-call]) and a visible tool-call row
    // (data.root). We merge both into one tool step keyed by (turn, step).
    function collectTurns(chat) {
      const empty = { turns: [], blocks: [] }
      if (!chat) return empty
      const rows = (chat.nodes && typeof chat.nodes.values === 'function')
        ? chat.nodes.values() : []
      const byTurn = new Map()
      const asNumber = (value, fallback) => {
        const n = Number(value)
        return Number.isFinite(n) ? n : fallback
      }
      // turn/step live on data for assistant-step but may be absent on a
      // settled tool-call node (ToolResultNode); the node's `location` is the
      // reliable fallback for both kinds (common.ts:37-41).
      function coordOf(n, d) {
        const turn = Number(d.turn) !== undefined && Number.isFinite(Number(d.turn))
          ? Number(d.turn)
          : (n.location && n.location.turn ? Number(n.location.turn.turn) : undefined)
        const step = Number(d.step) !== undefined && Number.isFinite(Number(d.step))
          ? Number(d.step)
          : (n.location && n.location.step ? Number(n.location.step.step) : undefined)
        return { turn, step }
      }
      const put = (turnNo, stepNo, step) => {
        if (turnNo === undefined || turnNo === null) return
        const t = asNumber(turnNo, 0)
        const s = asNumber(stepNo, 0)
        step.key = t + ':' + s
        let tm = byTurn.get(t)
        if (!tm) { tm = new Map(); byTurn.set(t, tm) }
        const existing = tm.get(s)
        if (!existing) { tm.set(s, step); return }
        if (existing.kind === 'reasoning' && step.kind === 'reasoning') {
          // Retry / hidden+visible copies of one step: keep the longest text,
          // but never let a shorter partial override an already-settled step.
          if (step.seq > existing.seq
            || (step.seq === existing.seq && step.text.length > existing.text.length)) {
            existing.seq = step.seq
            existing.text = step.text
            existing.running = step.running
            existing.time = step.time
            if (step.startTime) existing.startTime = step.startTime
            if (step.endTime) existing.endTime = step.endTime
          }
        } else if (existing.kind === 'tool' && step.kind === 'tool') {
          // Same (turn, step) seen on both the hidden assistant-step row and
          // the visible tool-call node: union the tool blocks, dedup by callId.
          const seen = new Set(existing.blocks.map(b => b.callId))
          for (const b of step.blocks) {
            if (!b.callId || !seen.has(b.callId)) {
              existing.blocks.push(b)
              if (b.callId) seen.add(b.callId)
            }
          }
          // Any still-running call keeps the merged step in progress; it only
          // clears once every root is settled (running===false).
          if (step.running) existing.running = true
          else if (existing.running === undefined) existing.running = false
        } else if (existing.kind === 'tool' && step.kind === 'reasoning') {
          // A step can carry BOTH reasoning and a tool call. Whichever node
          // arrives first, thinking text must win — never lose it. Replace the
          // tool placeholder with the reasoning step.
          tm.set(s, step)
        }
        // existing reasoning + incoming tool: keep reasoning (thinking wins).
      }
      for (const n of rows) {
        if (!n) continue
        const d = n.data || {}
        const seq = typeof n.anchorSeq === 'number' ? n.anchorSeq : 0
        if (n.kind === 'assistant-step') {
          const { turn, step } = coordOf(n, d)
          const text = reasoningOfBlocks(d.blocks)
        if (text) {
            const running = d.status === 'running'
            const timing = d.finalNode && d.finalNode.timing
            put(turn, step, { kind: 'reasoning', step: asNumber(step, 0), seq,
              text, running, time: d.time,
              startTime: (timing && timing.stepStartTime) || d.time,
              endTime: running ? null : ((timing && timing.completedTime) || d.time) })
          } else {
            const tblocks = (d.blocks || []).filter(b => b && b.kind === 'tool-call')
            if (tblocks.length) {
              put(turn, step, { kind: 'tool', step: asNumber(step, 0), seq, blocks: tblocks, time: d.time })
            }
          }
        } else if (n.kind === 'tool-call') {
          const root = d.root
          if (!root) continue
          const call = root.call || root
          const b = {
            kind: 'tool-call',
            callId: root.callId || call.callId || '',
            name: root.name || call.name || '',
            argsRaw: root.argsRaw || call.argsRaw || '',
          }
          if (b.name || b.argsRaw) {
            const { turn, step } = coordOf(n, d)
            put(turn, step,
              { kind: 'tool', step: asNumber(step, 0), seq, blocks: [b], time: root.time,
                // DSH isRunningTool: a running root (Started/PreparingToolCall)
                // has no `kind`; a settled one is ToolResultNode (kind:'tool-result').
                running: !('kind' in root) })
          }
        }
      }
      // Legacy assistant rows can carry reasoning that the chat-window step
      // nodes drop (e.g. turn-process content). Merge them as before.
      if (chat.legacy) {
        const legacyTurn = (n) => Number(n.turn) !== undefined && Number.isFinite(Number(n.turn))
          ? Number(n.turn) : (n.location && n.location.turn ? Number(n.location.turn.turn) : undefined)
        for (const n of chat.legacy.nodes || []) {
          if (!n || n.kind !== 'assistant') continue
          const text = reasoningOfBlocks(n.blocks)
          if (text) {
            put(legacyTurn(n), n.step,
              { kind: 'reasoning', step: asNumber(n.step, 0), seq: typeof n.seq === 'number' ? n.seq : 0,
                text, running: false, time: n.time,
                startTime: (n.timing && n.timing.stepStartTime) || n.time,
                endTime: (n.timing && n.timing.completedTime) || n.time })
          }
        }
        // Sentinel seq: never let a shorter streaming partial override a
        // settled step already collected from nodes.values().
        const partial = chat.legacy.partial
        if (partial && hasReasoning(partial.blocks)) {
          put(legacyTurn(partial), partial.step,
            { kind: 'reasoning', step: asNumber(partial.step, 0), seq: -1,
              text: reasoningOfBlocks(partial.blocks), running: true, time: partial.time,
              startTime: partial.time, endTime: null })
        }
      }
      const infos = [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([turnNo, stepMap]) => {
        const steps = [...stepMap.values()].sort((a, b) => a.step - b.step || a.seq - b.seq)
        const reasoning = steps.filter(s => s.kind === 'reasoning')
        // Build one ordered row list for this turn: thinking steps and merged
        // tool-call placeholders in real step order. Only a thinking step
        // breaks a run of tool calls (tool steps need not be step-adjacent).
        const rows = []
        let pending = null
        const flush = () => {
          if (pending) {
            rows.push({ kind: 'tool', key: 'tool-' + pending.key, anchor: pending.anchor, tools: pending.tools })
            pending = null
          }
        }
        for (const s of steps) {
          if (s.kind === 'reasoning') {
            flush()
            rows.push({ kind: 'thinking', step: s })
          } else if (s.running) {
            // Only in-progress tool calls get a "工具调用中…" row; settled
            // tool steps are hidden.
            // Consecutive tool calls (no thinking step in between) share one
            // placeholder row; `anchor` is the first tool step's number.
            if (pending) pending.tools.push(s)
            else pending = { key: turnNo + ':t' + s.step, anchor: s.step, tools: [s] }
          }
        }
        flush()
        return { turn: turnNo, steps: reasoning, rows }
      })
      // Only thinking turns (those with reasoning text) count as "轮" in the
      // overview and use the "第 N 轮" numbering. Tool-only turns still render
      // as cards (with a tool row) but do not consume a turn number.
      const turns = infos.filter(i => i.steps.length).map(i => ({ turn: i.turn, steps: i.steps }))
      // Every turn becomes a render block; tool-only ones still show their
      // placeholder row inside the card (using the real DSH turn number).
      const blocks = infos.map(i => ({ turn: i.turn, steps: i.steps, rows: i.rows }))
      return { turns, blocks }
    }

    // Pastel colour themes: each entry names a CSS variable set declared in the
    // stylesheet below; `swatch` is the dot shown on the theme button.
    const THEMES = [
      { id: 'plain', label: 'themePlain', swatch: '#a3adba' },
      { id: 'mist', label: 'themeMist', swatch: '#93b0cd' },
      { id: 'lilac', label: 'themeLilac', swatch: '#ab9ccb' },
      { id: 'sage', label: 'themeSage', swatch: '#95b8a2' },
      { id: 'apricot', label: 'themeApricot', swatch: '#d9b090' },
      { id: 'lotus', label: 'themeLotus', swatch: '#d0a3b6' },
    ]
    const THEME_KEY = 'reasoninglens.theme'
    const OV_HEIGHT_KEY = 'reasoninglens.overviewHeight'
    const OV_HEIGHT_MIN = 112
    const OV_HEIGHT_MAX = 380
    const OV_HEIGHT_DEFAULT = 132
    // With the theme picker open the card needs room for two extra rows.
    const OV_HEIGHT_THEMES = 184
    // The font preset panel (family / size / line height rows) needs more room;
    // while it is open the chart gives way instead of the card clipping it.
    const OV_HEIGHT_FONT = 232

    // Body reading presets (reasoning text only). Every font stack is made of
    // system fonts installed on the machine; no font file is bundled, served
    // or cached by the plugin. 'sans' is the default: on Windows, Songti/KaiTi
    // embed bitmap strikes that render hazy in Chromium even with subpixel AA,
    // while a sans-serif stack stays sharp at any size. 'default' keeps DSH's
    // own font family and size if the user prefers it.
    const FONTS = [
      { id: 'default', label: 'fontDefault', stack: '' },
      { id: 'sans', label: 'fontSans', stack: '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Noto Sans SC", system-ui, sans-serif' },
      { id: 'serif', label: 'fontSerif', stack: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", SimSun, "宋体", Georgia, "Times New Roman", serif' },
      { id: 'kai', label: 'fontKai', stack: 'KaiTi, "楷体", "Kaiti SC", STKaiti, "AR PL UKai CN", "FangSong", serif' },
      { id: 'mono', label: 'fontMono', stack: '"Cascadia Mono", Consolas, "SF Mono", Menlo, "Noto Sans Mono CJK SC", "Courier New", monospace' },
    ]
    // 0 = follow the DSH content font size.
    const FONT_SIZES = [0, 12, 13, 14, 15, 16, 17, 18]
    const LINE_HEIGHTS = [
      { id: 'compact', label: 'lineCompact', value: '1.55' },
      { id: 'normal', label: 'lineNormal', value: '1.75' },
      { id: 'loose', label: 'lineLoose', value: '2' },
    ]
    const FONT_KEYS = {
      family: 'reasoninglens.fontFamily',
      size: 'reasoninglens.fontSize',
      leading: 'reasoninglens.lineHeight',
    }
    const FONT_DEFAULT = { family: 'sans', size: 0, leading: 'normal' }
    // Markdown rendering of thinking text. Default on; stored globally.
    const MD_KEY = 'reasoninglens.markdown'
    function loadMarkdown() {
      try { return window.localStorage.getItem(MD_KEY) !== '0' } catch (_e) { return true }
    }
    function saveMarkdown(on) {
      try { window.localStorage.setItem(MD_KEY, on ? '1' : '0') } catch (_e) { /* ignore */ }
    }

    function loadTheme() {
      try {
        const v = window.localStorage.getItem(THEME_KEY)
        if (THEMES.some(th => th.id === v)) return v
      } catch (_e) { /* storage unavailable: fall back to the default */ }
      return 'plain'
    }

    function saveTheme(id) {
      try { window.localStorage.setItem(THEME_KEY, id) } catch (_e) { /* ignore */ }
    }

    function clampOverviewHeight(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return OV_HEIGHT_DEFAULT
      return Math.max(OV_HEIGHT_MIN, Math.min(OV_HEIGHT_MAX, Math.round(n)))
    }

    function loadOverviewHeight() {
      try {
        const raw = window.localStorage.getItem(OV_HEIGHT_KEY)
        if (raw !== null) return clampOverviewHeight(raw)
      } catch (_e) { /* storage unavailable: use the default */ }
      return OV_HEIGHT_DEFAULT
    }

    function saveOverviewHeight(value) {
      try { window.localStorage.setItem(OV_HEIGHT_KEY, String(clampOverviewHeight(value))) } catch (_e) { /* ignore */ }
    }

    function loadFontPrefs() {
      const prefs = { family: FONT_DEFAULT.family, size: FONT_DEFAULT.size, leading: FONT_DEFAULT.leading }
      try {
        const family = window.localStorage.getItem(FONT_KEYS.family)
        if (FONTS.some(f => f.id === family)) prefs.family = family
        const rawSize = window.localStorage.getItem(FONT_KEYS.size)
        const size = rawSize === null ? NaN : Number(rawSize)
        if (FONT_SIZES.indexOf(size) >= 0) prefs.size = size
        const leading = window.localStorage.getItem(FONT_KEYS.leading)
        if (LINE_HEIGHTS.some(l => l.id === leading)) prefs.leading = leading
      } catch (_e) { /* storage unavailable: keep defaults */ }
      return prefs
    }

    function saveFontPrefs(prefs) {
      try {
        window.localStorage.setItem(FONT_KEYS.family, prefs.family)
        window.localStorage.setItem(FONT_KEYS.size, String(prefs.size))
        window.localStorage.setItem(FONT_KEYS.leading, prefs.leading)
      } catch (_e) { /* ignore */ }
    }

    function PinIcon({ size = 11 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'M5.5 2.5h5l-1 3.8 2.5 2.2v1H9v3.8l-1 1-1-1V9.5H3.5v-1L6 6.3z' }))
    }

    function PaletteIcon({ size = 12 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M8 1.9a6.1 6.1 0 1 0 0 12.2c.92 0 1.5-.62 1.5-1.34 0-.42-.18-.72-.36-.97-.16-.23-.28-.44-.28-.69 0-.56.46-.98 1.06-.98h1.16c1.43 0 2.53-1.1 2.53-2.52C13.61 4.5 11.19 1.9 8 1.9z' }),
        h('circle', { cx: 5.1, cy: 6.4, r: 0.85, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 8.1, cy: 4.9, r: 0.85, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 11, cy: 6.4, r: 0.85, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function FontIcon({ size = 13 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M3 4.2h4.2M5.1 4.2v7.6M3.9 11.8h2.4' }),
        h('path', { d: 'M9.2 6.4h4.1M11.25 6.4v5.4M10.3 11.8h1.9' }),
      )
    }

    function MarkdownIcon({ size = 13 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M3 5.5h3v6H3z' }),
        h('path', { d: 'M9.5 5.5L12 8l-2.5 2.5' }),
      )
    }

    // Overview: one rounded card that holds the summary ("N turns · M thinking")
    // and the two icon buttons (theme, pin). Collapsed by default it shows only
    // that header row (no chart at all); hover, keyboard focus, an open theme
    // picker or the pin button expand the same card in flow with the chart
    // (and the theme row when the palette button is open), pushing the body
    // instead of covering its turn header. The chart columns flex with the
    // sidebar width; the axis labels degrade full → number → hidden by width.
    function Overview({ turns, t, theme, onTheme, pinned, onPin, loadingOlder, height, onResize, fontPrefs, onFontPrefs, markdown, onMarkdown }) {
      const h = React.createElement
      const HANDLE_HIT = 10
      const [hovered, setHovered] = React.useState(false)
      const [focused, setFocused] = React.useState(false)
      const [themesOpen, setThemesOpen] = React.useState(false)
      const [fontOpen, setFontOpen] = React.useState(false)
      const [handleHover, setHandleHover] = React.useState(false)
      const [handleFocus, setHandleFocus] = React.useState(false)
      const [chartBox, setChartBox] = React.useState({ w: 0, h: 0 })
      const chartRef = React.useRef(null)
      const dragRef = React.useRef(null)
      // The resize handle is a sibling of the card, so moving the pointer onto
      // it fires the card's onMouseLeave. Keep the card open while the handle
      // is hovered/focused/dragged, otherwise an unpinned overview collapses
      // the moment the pointer reaches the handle (pinned stays open anyway).
      const open = pinned || hovered || focused || themesOpen || fontOpen
        || handleHover || handleFocus || !!dragRef.current
      const openHeight = themesOpen ? Math.max(height, OV_HEIGHT_THEMES) : fontOpen ? Math.max(height, OV_HEIGHT_FONT) : height
      const currentFont = FONTS.filter(f => f.id === fontPrefs.family)[0] || FONTS[0]
      // Measure the chart viewport so columns flex with the window width and
      // bars scale to the real available height (card height is user-adjustable).
      React.useLayoutEffect(() => {
        const el = chartRef.current
        if (!open || !el) return undefined
        const apply = () => {
          const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
          const w = el.clientWidth
          const hgt = el.clientHeight
          setChartBox(prev => (prev.w === w && prev.h === hgt) ? prev : { w, h: hgt })
          if (atEnd) {
            el.scrollLeft = el.scrollWidth
            // Label tiers may change with the width; re-pin to the newest bar
            // after that re-render instead of leaving the end clipped.
            requestAnimationFrame(() => { if (el.isConnected) el.scrollLeft = el.scrollWidth })
          }
        }
        apply()
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(apply)
          ro.observe(el)
          return () => ro.disconnect()
        }
        window.addEventListener('resize', apply)
        return () => window.removeEventListener('resize', apply)
      }, [open, turns.length])
      // Keep the newest bars in view when the chart has to scroll (many turns).
      React.useEffect(() => {
        if (open && chartRef.current) chartRef.current.scrollLeft = chartRef.current.scrollWidth
      }, [open, turns.length])
      if (!turns.length) return null
      const counts = turns.map(turn => turn.steps.length)
      const max = Math.max.apply(null, counts) || 1
      const total = counts.reduce((a, b) => a + b, 0)
      const summary = fill(t('statsTurns'), turns.length) + ' · ' + fill(t('stepCount'), total)
      const currentTheme = THEMES.filter(th => th.id === theme)[0] || THEMES[0]
      // Column geometry (must match .rib-chart gap / .rib-bar-col min-width).
      const n = turns.length
      const COL_GAP = 1
      // Top count labels: 10px tabular digits ≈ 6px each. Derive the minimum
      // column width from the widest count so labels are never hidden for lack
      // of room — the chart scrolls horizontally instead when turns are many.
      const maxCountDigits = counts.reduce((m, c) => Math.max(m, String(c).length), 1)
      const countNeed = 2 + 6 * maxCountDigits
      const MIN_COL = Math.max(10, countNeed)
      const chartWidth = chartBox.w
      const chartHeight = chartBox.h
      const maxDigits = turns.reduce((m, turn) => Math.max(m, String(turn.turn).length), 1)
      // 9px tabular font: digits ≈ 5.4px each; full label adds 「第」+「轮」 (≈19px),
      // the number-only tier keeps a 2px cushion around the digits.
      const fullNeed = 19.5 + 5.4 * maxDigits
      const numNeed = Math.max(12, 2 + 5.4 * maxDigits)
      const slot = chartWidth > 0 ? (chartWidth - (n - 1) * COL_GAP) / n : 0
      const colW = Math.max(MIN_COL, slot)
      const axisMode = chartWidth <= 0 ? 'none' : colW >= fullNeed ? 'full' : colW >= numNeed ? 'num' : 'none'
      // Show the count whenever the card is tall enough to hold the label and a
      // sliver of bar; column width is guaranteed by MIN_COL above.
      const showCounts = chartWidth > 0 && chartHeight >= 20
      const COUNT_LINE = 12
      const AXIS_LINE = axisMode === 'none' ? 0 : 13
      const maxBar = Math.max(4, chartHeight - (showCounts ? COUNT_LINE : 0) - AXIS_LINE - 2)
      const bars = turns.map((turn, i) => {
        const barPx = Math.max(3, Math.round((counts[i] / max) * maxBar))
        const newest = i === turns.length - 1
        const axisText = axisMode === 'full' ? fill(t('turnAxis'), turn.turn) : axisMode === 'num' ? String(turn.turn) : ''
        return h('div', {
          className: 'rib-bar-col', key: 'bar-' + turn.turn,
          title: fill(t('turnLabel'), turn.turn) + ' · ' + fill(t('stepCount'), counts[i]),
        },
          h('div', { className: 'rib-bar-area' },
            showCounts ? h('span', { className: 'rib-bar-count', style: { height: COUNT_LINE + 'px' } }, counts[i]) : null,
            h('div', {
              className: 'rib-bar' + (newest ? ' rib-bar-new' : ''),
              style: { height: barPx + 'px' },
            })),
          axisText ? h('span', { className: 'rib-bar-label', 'data-axis': axisMode, style: { height: AXIS_LINE ? AXIS_LINE + 'px' : undefined } }, axisText) : null,
        )
      })
      const endDrag = (e) => {
        const d = dragRef.current
        if (!d) return
        dragRef.current = null
        setHandleHover(false)
        try { if (e && e.currentTarget && e.currentTarget.releasePointerCapture) e.currentTarget.releasePointerCapture(e.pointerId) } catch (_e) { /* ignore */ }
      }
      const onHandlePointerDown = (e) => {
        e.preventDefault()
        e.stopPropagation()
        dragRef.current = { y: e.clientY, h: openHeight }
        setHandleHover(true)
        try { if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId) } catch (_e) { /* ignore */ }
      }
      const onHandlePointerMove = (e) => {
        const d = dragRef.current
        if (!d) return
        const next = clampOverviewHeight(d.h + (e.clientY - d.y))
        onResize(next)
      }
      const onHandleKeyDown = (e) => {
        let next = null
        if (e.key === 'ArrowUp') next = openHeight - 10
        else if (e.key === 'ArrowDown') next = openHeight + 10
        else if (e.key === 'Home') next = OV_HEIGHT_MIN
        else if (e.key === 'End') next = OV_HEIGHT_MAX
        if (next === null) return
        e.preventDefault()
        e.stopPropagation()
        onResize(next)
      }
      const details = open && h(React.Fragment, null,
        loadingOlder && h('div', { className: 'rib-live rib-overview-note' }, t('loadingEarlier')),
        h('div', {
          className: 'rib-chart', ref: chartRef, id: 'rib-overview-chart',
          role: 'group', 'aria-label': t('overviewLabel'),
        }, bars),
        themesOpen && h('div', { className: 'rib-themes', id: 'rib-theme-row', role: 'group', 'aria-label': t('themeLabel') },
          THEMES.map(th => h('button', {
            key: th.id,
            type: 'button',
            className: 'rib-theme' + (theme === th.id ? ' rib-theme-on' : ''),
            'aria-pressed': theme === th.id,
            title: t(th.label),
            onClick: () => onTheme(th.id),
          },
            h('span', { className: 'rib-theme-dot', style: { background: th.swatch } }),
            t(th.label),
          )),
        ),
      )
      // The resize handle lives outside the card (as its sibling) so it never
      // occupies overview space. It is only in the DOM when the pointer is on
      // it (or it has keyboard focus / is being dragged), so it stays invisible
      // otherwise. Hover is tracked on the wrapper because the handle itself
      // only mounts after hover starts.
      const showHandle = open && (handleHover || handleFocus || !!dragRef.current)
      const handle = showHandle && h('div', {
        className: 'rib-resize',
        role: 'separator',
        'aria-orientation': 'horizontal',
        'aria-label': t('resizeOverview'),
        'aria-valuemin': OV_HEIGHT_MIN,
        'aria-valuemax': OV_HEIGHT_MAX,
        'aria-valuenow': Math.round(openHeight),
        tabIndex: 0,
        title: t('resizeOverview'),
        onMouseEnter: () => setHandleHover(true),
        onMouseLeave: () => setHandleHover(false),
        onFocus: () => setHandleFocus(true),
        onBlur: () => setHandleFocus(false),
        onPointerDown: onHandlePointerDown,
        onPointerMove: onHandlePointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onKeyDown: onHandleKeyDown,
        onClick: (e) => e.stopPropagation(),
      }, h('span', { className: 'rib-resize-grip' }))
      return h('div', {
        className: 'rib-overview-wrap',
        onMouseMove: (e) => {
          if (!open) return
          const box = e.currentTarget.getBoundingClientRect()
          setHandleHover(e.clientY >= box.bottom - HANDLE_HIT)
        },
        onMouseLeave: () => setHandleHover(false),
      }, h('div', {
        className: 'rib-overview' + (open ? ' rib-overview-open' : '') + (pinned ? ' rib-overview-pinned' : ''),
        style: open ? { height: Math.round(openHeight) + 'px' } : undefined,
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => { setHovered(false); setThemesOpen(false); setFontOpen(false) },
        onFocus: (e) => {
          if (e.target && typeof e.target.matches === 'function' && e.target.matches(':focus-visible')) setFocused(true)
        },
        onBlur: (e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) { setFocused(false); setThemesOpen(false); setFontOpen(false) }
        },
        onKeyDown: (e) => {
          if (e.key === 'Escape') { setThemesOpen(false); setFontOpen(false); setHovered(false) }
        },
      },
        h('div', { className: 'rib-overview-bar' },
          h('button', {
            type: 'button',
            className: 'rib-overview-summary',
            'aria-expanded': open,
            'aria-controls': 'rib-overview-chart',
          }, summary),
          h('div', { className: 'rib-overview-actions' },
            h('button', {
              type: 'button',
              className: 'rib-ov-btn' + (markdown ? ' rib-ov-btn-on' : ''),
              'aria-label': t('markdownLabel'),
              'aria-pressed': markdown,
              title: t('markdownLabel'),
              onClick: onMarkdown,
            }, h(MarkdownIcon, { size: 14 })),
            h('button', {
              type: 'button',
              className: 'rib-ov-btn' + (fontOpen ? ' rib-ov-btn-on' : ''),
              'aria-label': t('fontLabel') + ' · ' + t(currentFont.label) + (fontPrefs.size ? ' ' + fontPrefs.size + 'px' : ''),
              'aria-haspopup': 'true',
              'aria-expanded': fontOpen,
              'aria-controls': 'rib-font-panel',
              title: t('fontLabel') + ' · ' + t(currentFont.label) + (fontPrefs.size ? ' ' + fontPrefs.size + 'px' : ''),
              onClick: () => { setThemesOpen(false); setFontOpen(o => !o) },
            }, h(FontIcon, { size: 13 })),
            h('button', {
              type: 'button',
              className: 'rib-ov-btn' + (themesOpen ? ' rib-ov-btn-on' : ''),
              'aria-label': t('themeLabel') + ' · ' + t(currentTheme.label),
              'aria-haspopup': 'true',
              'aria-expanded': themesOpen,
              'aria-controls': 'rib-theme-row',
              title: t('themeLabel') + ' · ' + t(currentTheme.label),
              onClick: () => { setFontOpen(false); setThemesOpen(o => !o) },
            }, h(PaletteIcon, { size: 13 })),
            h('button', {
              type: 'button',
              className: 'rib-ov-btn' + (pinned ? ' rib-pin-on' : ''),
              'aria-pressed': pinned,
              'aria-label': pinned ? t('unpinOverview') : t('pinOverview'),
              title: pinned ? t('unpinOverview') : t('pinOverview'),
              onClick: onPin,
            }, h(PinIcon, { size: 12 })),
          ),
        ),
        open && h('div', { className: 'rib-overview-body' }, details),
        fontOpen && h('div', {
          className: 'rib-fonts', id: 'rib-font-panel', role: 'group', 'aria-label': t('fontLabel'),
        },
          h('div', { className: 'rib-font-row', role: 'group', 'aria-label': t('fontFamilyLabel') },
            h('span', { className: 'rib-font-row-label' }, t('fontFamilyLabel')),
            FONTS.map(f => h('button', {
              key: f.id,
              type: 'button',
              className: 'rib-font-opt' + (fontPrefs.family === f.id ? ' rib-font-opt-on' : ''),
              'aria-pressed': fontPrefs.family === f.id,
              'data-rib-font-family': f.id,
              title: t(f.label),
              onClick: () => onFontPrefs({ ...fontPrefs, family: f.id }),
            }, t(f.label))),
          ),
          h('div', { className: 'rib-font-row', role: 'group', 'aria-label': t('fontSizeLabel') },
            h('span', { className: 'rib-font-row-label' }, t('fontSizeLabel')),
            FONT_SIZES.map(size => h('button', {
              key: size,
              type: 'button',
              className: 'rib-font-opt' + (fontPrefs.size === size ? ' rib-font-opt-on' : ''),
              'aria-pressed': fontPrefs.size === size,
              'data-rib-font-size': size,
              title: size ? size + 'px' : t('fontSizeDefault'),
              onClick: () => onFontPrefs({ ...fontPrefs, size }),
            }, size ? String(size) : t('fontSizeDefault'))),
          ),
          h('div', { className: 'rib-font-row', role: 'group', 'aria-label': t('lineHeightLabel') },
            h('span', { className: 'rib-font-row-label' }, t('lineHeightLabel')),
            LINE_HEIGHTS.map(l => h('button', {
              key: l.id,
              type: 'button',
              className: 'rib-font-opt' + (fontPrefs.leading === l.id ? ' rib-font-opt-on' : ''),
              'aria-pressed': fontPrefs.leading === l.id,
              'data-rib-line-height': l.id,
              title: t(l.label) + ' ' + l.value,
              onClick: () => onFontPrefs({ ...fontPrefs, leading: l.id }),
            }, t(l.label))),
          ),
        ),
      ), handle)
    }

    // Shared per-session translation manager. The upstream translator's
    // lookup() rescans the whole session log on every fragment, so the old
    // "one independent translator per step, no abort, no persistent cache"
    // design amplified a single slow Host path into thousands of scans.
    // Now: one fragment key is translated at most once (local cache + one
    // in-flight promise), at most MAX_TRANSLATE_CONCURRENCY requests run at
    // once globally, and every step's abort/toggle/collapse cancels cleanly.
    const TRANSLATE_CACHE_KEY = 'reasoninglens.translationCache.v1'
    const TRANSLATE_CACHE_MAX = 600
    const MAX_TRANSLATE_CONCURRENCY = 2

    function cacheNamespace(sessionId, provider) {
      return sessionId + '|' + provider + '|' + TARGET_LANGUAGE
    }
    function loadTranslationCache() {
      try {
        const raw = localStorage.getItem(TRANSLATE_CACHE_KEY)
        const obj = raw ? JSON.parse(raw) : null
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}
      } catch (_e) { return {} }
    }
    function saveTranslationCache(obj) {
      try { localStorage.setItem(TRANSLATE_CACHE_KEY, JSON.stringify(obj)) } catch (_e) {}
    }
    // Cap total cached entries across sessions; evict oldest written first.
    function trimTranslationCache(obj) {
      const keys = Object.keys(obj)
      if (keys.length <= TRANSLATE_CACHE_MAX) return obj
      keys.sort((a, b) => (obj[a].t || 0) - (obj[b].t || 0))
      for (let i = 0; i < keys.length - TRANSLATE_CACHE_MAX; i++) delete obj[keys[i]]
      return obj
    }

    function createSessionTranslator(sessionId, getRemote) {
      const cache = loadTranslationCache()
      let limit = 2000
      let provider = 'bing'
      let ready = false
      let probing = false
      let lastProbe = 0
      let active = 0
      const queue = []
      const inFlight = new Map()
      const steps = new Map()

      function resolve() {
        const tr = getRemote()
        return tr && typeof tr.limits === 'function' && typeof tr.translate === 'function' ? tr : null
      }
      function probe(tr) {
        if (probing || Date.now() - lastProbe < 3000) return
        lastProbe = Date.now()
        probing = true
        Promise.resolve(tr.limits()).then(r => {
          probing = false
          if (!r || !r.ok) return
          limit = Math.max(256, r.value.maxTextChars || 2000)
          const p = r.value.preferences && r.value.preferences.provider
          const avail = r.value.availableProviders || []
          provider = p && avail.indexOf(p) >= 0 ? p : 'bing'
          ready = true
          for (const st of steps.values()) if (st.wanted) st.start()
        }).catch(() => { probing = false })
      }
      function pump() {
        while (active < MAX_TRANSLATE_CONCURRENCY && queue.length) {
          const job = queue.shift()
          if (job.signal.aborted) continue
          active += 1
          job.run().then(job.resolve, job.reject).finally(() => {
            active -= 1
            pump()
          })
        }
      }
      function enqueue(run, signal) {
        return new Promise((resolve, reject) => {
          queue.push({ run, signal, resolve, reject })
          pump()
        })
      }
      function translatePart(tr, part, signal, ns) {
        const key = ns + '|' + part
        const hit = cache[key]
        if (hit && typeof hit.v === 'string') return Promise.resolve(hit.v)
        if (inFlight.has(key)) return inFlight.get(key)
        const promise = enqueue(
          () => tr.translate({ text: part, targetLanguage: TARGET_LANGUAGE, provider, sessionId }, signal),
          signal,
        ).then(r => {
          if (!r || !r.ok) throw (r && r.error) || new Error('translation failed')
          cache[key] = { v: r.value, t: Date.now() }
          trimTranslationCache(cache)
          saveTranslationCache(cache)
          return r.value
        }).finally(() => { inFlight.delete(key) })
        inFlight.set(key, promise)
        return promise
      }
      function step(key) {
        let st = steps.get(key)
        if (!st) {
          const transStore = createSnapshotStore({ text: '', pending: false, failed: false })
          const viewStore = createSnapshotStore({ view: 'auto' })
          let controller = null
          let timer = null
          let token = 0
          let wanted = false
          let lastText = ''
          let lastFailed = false

          const cancel = () => {
            if (timer !== null) { clearTimeout(timer); timer = null }
            if (controller) { controller.abort(); controller = null }
            token += 1
            const cur = transStore.getSnapshot()
            if (cur.pending || cur.text) transStore.set({ text: cur.text, pending: false, failed: lastFailed })
          }
          const start = () => {
            const text = lastText
            if (!text || !wanted) return
            const remote = resolve()
            if (!remote) {
              if (!lastFailed) transStore.set({ text: '', pending: false, failed: true })
              return
            }
            if (!ready) { probe(remote); return }
            if (controller) { controller.abort(); controller = null }
            controller = new AbortController()
            const signal = controller.signal
            const mine = ++token
            const parts = fragments(text, limit)
            const ns = cacheNamespace(sessionId, provider)
            transStore.set({ text: '', pending: true, failed: false })
            ;(async () => {
              const done = []
              let failed = false
              for (const part of parts) {
                if (mine !== token || signal.aborted) return
                try {
                  const value = await translatePart(remote, part, signal, ns)
                  if (mine !== token || signal.aborted) return
                  done.push(value)
                  transStore.set({ text: withOriginalCode(done.join(''), text), pending: true, failed })
                } catch (e) {
                  if (mine !== token || signal.aborted) return
                  failed = true
                  lastFailed = true
                  done.push(part)
                  transStore.set({ text: withOriginalCode(done.join(''), text), pending: true, failed })
                }
              }
              if (mine === token && !signal.aborted) {
                transStore.set({ text: withOriginalCode(done.join(''), text), pending: false, failed })
              }
            })()
          }
          const schedule = (text, activeWanted) => {
            lastText = text || ''
            const view = viewStore.getSnapshot().view
            wanted = !!activeWanted && view !== 'original'
            if (!wanted || !lastText) { cancel(); return }
            if (timer !== null) clearTimeout(timer)
            timer = setTimeout(() => { timer = null; start() }, 250)
          }
          st = {
            get translation() { return transStore },
            get view() { return viewStore },
            get wanted() { return wanted },
            start,
            schedule,
            cancel,
            toggleView() {
              const next = viewStore.getSnapshot().view === 'original' ? 'auto' : 'original'
              viewStore.set({ view: next })
              if (next === 'original') cancel()
              else schedule(lastText, wanted)
            },
            setView(next) {
              viewStore.set({ view: next })
              if (next === 'original') cancel()
              else schedule(lastText, wanted)
            },
            dispose() { cancel(); steps.delete(key) },
          }
          steps.set(key, st)
        }
        return st
      }
      return {
        step,
        retryActive() { for (const st of steps.values()) if (st.wanted) st.start() },
        cancelAll() { for (const st of steps.values()) st.cancel() },
        dispose() {
          for (const st of [...steps.values()]) st.dispose()
          queue.length = 0
        },
      }
    }

    function ReasonIcon({ size = 16 }) {
      const h = React.createElement
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('ellipse', { cx: 8, cy: 8, rx: 6.2, ry: 3.9, transform: 'rotate(-28 8 8)' }),
        h('path', { d: 'M1.8 6.4 C3.6 6.4 4.2 7.4 8 7.4 C11.8 7.4 12.4 6.4 14.2 6.4' }),
        h('path', { d: 'M1.8 9.6 C3.6 9.6 4.2 8.6 8 8.6 C11.8 8.6 12.4 9.6 14.2 9.6' }),
        h('circle', { cx: 8, cy: 8, r: 0.9, fill: 'currentColor', stroke: 'none' }),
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

    // Fenced code blocks stay in the source language. Translation is applied
    // to the whole reasoning text, so after it returns we swap each translated
    // code body back to the original one (matched by index). If the service
    // dropped the fences entirely, the translated text is left untouched.
    function codeBlockBodies(text) {
      const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')
      const bodies = []
      let i = 0
      while (i < lines.length) {
        const m = lines[i].match(/^\s*(```|~~~)/)
        if (!m) { i++; continue }
        const marker = m[1]
        i++
        const body = []
        while (i < lines.length && lines[i].indexOf(marker) !== 0) { body.push(lines[i]); i++ }
        if (i < lines.length) i++
        if (body.length) bodies.push(body.join('\n'))
      }
      return bodies
    }
    function withOriginalCode(translated, original) {
      const bodies = codeBlockBodies(original)
      if (!bodies.length) return translated
      const lines = String(translated == null ? '' : translated).replace(/\r\n?/g, '\n').split('\n')
      const out = []
      let i = 0, k = 0
      while (i < lines.length) {
        const m = lines[i].match(/^\s*(```|~~~)/)
        if (!m) { out.push(lines[i]); i++; continue }
        const marker = m[1]
        out.push(lines[i]); i++
        const skipped = []
        while (i < lines.length && lines[i].indexOf(marker) !== 0) { skipped.push(lines[i]); i++ }
        const orig = bodies[k++]
        if (orig != null && orig !== '') out.push(orig)
        else for (const line of skipped) out.push(line)
        if (i < lines.length) { out.push(lines[i]); i++ }
      }
      return out.join('\n')
    }

    // Compact local clock (HH:MM) for the per-step / per-turn timestamps.
    function clockShort(ts) {
      const n = Number(ts)
      if (!Number.isFinite(n) || n <= 0) return ''
      const d = new Date(n)
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      return hh + ':' + mm
    }

    // Time range (start → end) of a set of steps. A still-running step leaves
    // the end open; the range is only closed when every step has settled.
    function stepTimeRange(steps) {
      let start = 0
      let end = 0
      let running = false
      for (const s of steps || []) {
        const st = Number(s.startTime || s.time)
        if (st > 0) start = start ? Math.min(start, st) : st
        if (s.running || !s.endTime) running = true
        else {
          const et = Number(s.endTime)
          if (et > 0) end = end ? Math.max(end, et) : et
        }
      }
      return { start, end: running ? 0 : end }
    }

    // Lightweight markdown subset for thinking text (zero dependencies).
    // Handles fenced code, ATX headings, bullet/numbered lists, blockquotes
    // and inline bold / italic / code / links. Anything unrecognised degrades
    // to a plain paragraph, so a translator dropping a marker never breaks the
    // pane. Kept deliberately small — this is not full CommonMark.
    function renderMarkdown(text, t) {
      const h = React.createElement
      const source = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
      const lines = source.split('\n')
      const inline = (raw, base) => {
        const nodes = []
        let buf = ''
        let k = 0
        const flush = () => { if (buf) { nodes.push(buf); buf = '' } }
        const recurse = (inner, tag, key) => h(tag, { key }, inline(inner, key))
        while (k < raw.length) {
          if (raw[k] === '`') {
            const end = raw.indexOf('`', k + 1)
            if (end > k + 1) {
              flush()
              nodes.push(h('code', { className: 'rib-md-code', key: 'c' + base + k }, raw.slice(k + 1, end)))
              k = end + 1
              continue
            }
          }
          if (raw[k] === '*' && raw[k + 1] === '*' || raw[k] === '_' && raw[k + 1] === '_') {
            const mark = raw.slice(k, k + 2)
            const end = raw.indexOf(mark, k + 2)
            if (end > k + 2) {
              flush()
              nodes.push(recurse(raw.slice(k + 2, end), 'strong', 'b' + base + k))
              k = end + 2
              continue
            }
          }
          if (raw[k] === '[') {
            const close = raw.indexOf(']', k + 1)
            if (close > k + 1 && raw[close + 1] === '(') {
              const end = raw.indexOf(')', close + 2)
              if (end > close + 2) {
                const label = raw.slice(k + 1, close)
                const url = raw.slice(close + 2, end).trim()
                flush()
                nodes.push(/^(https?:\/\/|mailto:)/i.test(url)
                  ? h('a', {
                    key: 'a' + base + k, href: url, target: '_blank',
                    rel: 'noopener noreferrer', className: 'rib-md-link',
                  }, label)
                  : label)
                k = end + 1
                continue
              }
            }
          }
          if (raw[k] === '*' || raw[k] === '_') {
            const mark = raw[k]
            const end = raw.indexOf(mark, k + 1)
            if (end > k + 1) {
              flush()
              nodes.push(recurse(raw.slice(k + 1, end), 'em', 'i' + base + k))
              k = end + 1
              continue
            }
          }
          buf += raw[k]
          k++
        }
        flush()
        return nodes
      }
      const blank = s => !s.trim()
      const bullet = /^\s*[-*+]\s+(.*)$/
      const numbered = /^\s*\d+\.\s+(.*)$/
      const blocks = []
      let i = 0
      while (i < lines.length) {
        const line = lines[i]
        if (blank(line)) { i++; continue }
        const fence = line.match(/^\s*(```|~~~)/)
        if (fence) {
          const marker = fence[1]
          const code = []
          i++
          while (i < lines.length && lines[i].indexOf(marker) !== 0) { code.push(lines[i]); i++ }
          if (i < lines.length) i++
          blocks.push(h('pre', { className: 'rib-md-pre', key: 'pre' + blocks.length },
            h('code', null, code.join('\n'))))
          continue
        }
        const heading = line.match(/^\s*(#{1,6})\s+(.*)$/)
        if (heading) {
          blocks.push(h('h' + Math.min(heading[1].length, 6), {
            className: 'rib-md-h', key: 'h' + blocks.length,
          }, inline(heading[2], 'h' + blocks.length)))
          i++
          continue
        }
        if (/^\s*>\s?/.test(line)) {
          const quote = []
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
            quote.push(lines[i].replace(/^\s*>\s?/, '')); i++
          }
          blocks.push(h('blockquote', {
            className: 'rib-md-quote', key: 'q' + blocks.length,
          }, inline(quote.join(' '), 'q' + blocks.length)))
          continue
        }
        if (bullet.test(line) || numbered.test(line)) {
          const ordered = numbered.test(line)
          const pat = ordered ? numbered : bullet
          const items = []
          while (i < lines.length && pat.test(lines[i])) {
            const m = lines[i].match(pat)
            items.push(h('li', { key: 'li' + items.length }, inline(m[1], 'li' + items.length)))
            i++
          }
          blocks.push(h(ordered ? 'ol' : 'ul', {
            className: 'rib-md-list', key: 'l' + blocks.length,
          }, items))
          continue
        }
        const para = [line]
        i++
        while (i < lines.length && !blank(lines[i])
          && !/^\s*(```|~~~)/.test(lines[i]) && !/^\s*#{1,6}\s+/.test(lines[i])
          && !/^\s*>\s?/.test(lines[i]) && !bullet.test(lines[i]) && !numbered.test(lines[i])) {
          para.push(lines[i]); i++
        }
        blocks.push(h('p', { className: 'rib-para', key: 'p' + blocks.length },
          inline(para.join('\n'), 'p' + blocks.length)))
      }
      return blocks.length ? blocks : [h('p', { className: 'rib-para', key: 'empty' }, t('empty'))]
    }

    // Level 2: one thinking step. Reads its translation/view store from the
    // session's shared translator and schedules work only when expanded AND
    // the translated view is active (or the user explicitly asked to translate).
    function Step({ step, expanded, onToggle, getTranslator, t, markdown, translateRequested }) {
      const h = React.createElement
      const translator = React.useMemo(() => getTranslator(step.key), [getTranslator, step.key])
      const trans = useStoreSafe(translator && translator.translation)
      const view = useStoreSafe(translator && translator.view)
      const viewMode = view && view.view ? view.view : 'auto'
      const translated = viewMode === 'auto' ? !!translateRequested : viewMode === 'translated'
      const wanted = expanded && (translated || translateRequested)
      React.useEffect(() => {
        if (!translator) return undefined
        translator.schedule(step.text, wanted)
        return () => translator.cancel()
      }, [translator, step.text, wanted])
      const text = translated ? ((trans && trans.text) || step.text) : step.text
      const failed = translated && trans && trans.failed
      const start = clockShort(step.startTime)
      const end = step.running ? '' : clockShort(step.endTime)
      const times = start ? (end ? start + ' - ' + end : start) : ''
      const paragraphs = text ? String(text).split(/\n[ \t]*\n+/).filter(p => p.trim()) : []
      const body = markdown
        ? renderMarkdown(text, t)
        : (paragraphs.length
          ? paragraphs.map((p, i) => h('p', { className: 'rib-para', key: 'p-' + i }, p))
          : t('empty'))
      return h('div', { className: 'rib-step' },
        h('div', { className: 'rib-step-head' },
          h('button', {
            className: 'rib-twisty',
            onClick: onToggle,
            'aria-expanded': expanded,
          }, (expanded ? '▾ ' : '▸ ') + fill(t('stepLabelTurn'), step.step)),
          times && h('span', { className: 'rib-step-times' }, times),
          step.running && h('span', { className: 'rib-live' }, t('live')),
          expanded && translator && h('button', {
            className: 'rib-btn rib-step-view',
            onClick: () => translator.toggleView(),
          }, translated ? t('viewOriginal') : t('viewTranslated')),
        ),
        expanded && h('div', { className: 'rib-step-body' },
          h('div', { className: 'rib-text' },
            body),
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
    function Panel({ t, sessionId, useConversation, useSession, getTranslator, getSession, loadOlder }) {
      // Standard props of the session-scoped keyed slot: useConversation is the
      // ConversationSnapshot selector hook; the chat view snapshot carries the
      // assembled conversation nodes and the streaming partial.
      const chat = useConversation(s => (s && s.views && typeof s.views.get === 'function')
        ? s.views.get('chat') : undefined)
      // Derive every render (the scan is cheap) so streaming rows update even
      // if the published snapshot object identity is stable.
      const { turns, blocks } = collectTurns(chat)
      const latestTurn = turns.length ? turns[turns.length - 1].turn : null
      // The standard `useSession` selector hook is the only path to the
      // session snapshot here: entry-level `hooks` are re-bound by the renderer
      // into `use<Name>` props (hooks.session arrives undefined), which is why
      // the old raw-hook read saw hasMore=false forever and never paged.
      const sessionSnap = useSession ? useSession(s => s) : undefined

      const [turnOverrides, setTurnOverrides] = React.useState({})
      const [stepOverrides, setStepOverrides] = React.useState({})
      const [followBottom, setFollowBottom] = React.useState(true)
      const [pinned, setPinned] = React.useState(false)
      const [theme, setTheme] = React.useState(loadTheme)
      const [overviewHeight, setOverviewHeight] = React.useState(loadOverviewHeight)
      const [fontPrefs, setFontPrefs] = React.useState(loadFontPrefs)
      const [markdown, setMarkdown] = React.useState(loadMarkdown)
      const [translateRequested, setTranslateRequested] = React.useState({})
      const bodyRef = React.useRef(null)
      const draggingRef = React.useRef(false)
      const touchYRef = React.useRef(null)
      const contentKeyRef = React.useRef('')
      const followRef = React.useRef(true)
      followRef.current = followBottom

      // Sticky step headers sit directly below the sticky turn header. Measure
      // the turn header's real height (it can wrap in a narrow pane) so the
      // step header's `top` adapts instead of hard-coding a single-line value.
      const [turnHeadH, setTurnHeadH] = React.useState(28)
      const firstTurnHeadRef = React.useRef(null)
      React.useLayoutEffect(() => {
        const el = firstTurnHeadRef.current
        if (!el) return undefined
        const measure = () => setTurnHeadH(Math.round(el.getBoundingClientRect().height))
        measure()
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(measure)
          ro.observe(el)
          return () => ro.disconnect()
        }
        return undefined
      }, [sessionId, blocks.length])

      // Reset presentation state when the tab is pointed at another session.
      React.useEffect(() => {
        setFollowBottom(true)
        contentKeyRef.current = ''
        setTurnOverrides({})
        setStepOverrides({})
        setPinned(false)
        setTranslateRequested({})
      }, [sessionId])
      const translateTurn = (turnNo) => {
        setTranslateRequested(prev => ({ ...prev, [turnNo]: true }))
        // The affected Step components re-render with translateRequested=true
        // and schedule through their normal effect; no direct store mutation.
      }
      // On unmount or session switch, cancel in-flight work and clear this
      // session's step stores so remounting starts fresh without stale views.
      React.useEffect(() => {
        const session = getSession ? getSession() : null
        return () => {
          if (session && typeof session.cancelAll === 'function') session.cancelAll()
          if (session && typeof session.dispose === 'function') session.dispose()
        }
      }, [sessionId, getSession])

      const chooseTheme = (id) => { setTheme(id); saveTheme(id) }
      const chooseFontPrefs = (next) => {
        const safe = {
          family: FONTS.some(f => f.id === next.family) ? next.family : FONT_DEFAULT.family,
          size: FONT_SIZES.indexOf(next.size) >= 0 ? next.size : FONT_DEFAULT.size,
          leading: LINE_HEIGHTS.some(l => l.id === next.leading) ? next.leading : FONT_DEFAULT.leading,
        }
        setFontPrefs(safe)
        saveFontPrefs(safe)
      }
      const resizeOverview = (value) => {
        const next = clampOverviewHeight(value)
        setOverviewHeight(next)
        saveOverviewHeight(next)
      }
      const toggleMarkdown = () => setMarkdown(on => { saveMarkdown(!on); return !on })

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

      // Pin to the bottom synchronously after each DOM update while following.
      // The previous rAF approach ran in a passive effect (after paint) and then
      // waited another frame before setting scrollTop; its queue/cancel dance
      // could leave the view a frame or more behind during fast streaming, and
      // a cancelled frame never ran at all. A layout effect pins in the same
      // commit that renders the new text, so fast chunks stay glued to the
      // newest characters. The `grew` signature guard still skips translation,
      // collapse and theme repaints, which do not change the source text.
      React.useLayoutEffect(() => {
        const el = bodyRef.current
        if (!el) return
        const bottom = turns.reduce((total, turn) => total + turn.steps.length, 0)
        const chars = turns.reduce((total, turn) =>
          total + turn.steps.reduce((sum, step) => sum + step.text.length, 0), 0)
        const running = turns.some(turn => turn.steps.some(step => step.running))
        const key = turns.length + ':' + bottom + ':' + chars + ':' + (running ? '1' : '0')
        const grew = key !== contentKeyRef.current
        contentKeyRef.current = key
        if (!grew || !followRef.current || draggingRef.current) return
        el.scrollTop = el.scrollHeight
      }, [turns])

      // Never infer "user scrolled away" from distance alone: streaming text
      // grows scrollHeight without any scroll gesture, which used to trip the
      // distance check and silently switch auto-follow off. Follow is now
      // toggled only by explicit user gestures; reaching the bottom re-enables.
      const distanceFromBottom = () => {
        const el = bodyRef.current
        return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0
      }
      const onScroll = () => {
        if (distanceFromBottom() < 24 && !followRef.current) setFollowBottom(true)
      }
      const onWheel = (e) => {
        if (e.deltaY < 0) { if (followRef.current) setFollowBottom(false) }
        else if (distanceFromBottom() < 24 && !followRef.current) setFollowBottom(true)
      }
      const onTouchStart = (e) => {
        const touch = e.touches && e.touches[0]
        touchYRef.current = touch ? touch.clientY : null
      }
      const onTouchMove = (e) => {
        const touch = e.touches && e.touches[0]
        if (!touch || touchYRef.current == null) return
        const dy = touch.clientY - touchYRef.current
        if (dy > 4) { if (followRef.current) setFollowBottom(false) }
        else if (dy < -4 && distanceFromBottom() < 24 && !followRef.current) setFollowBottom(true)
      }
      const onTouchEnd = () => { touchYRef.current = null }
      const onKeyDown = (e) => {
        if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Home') {
          if (followRef.current) setFollowBottom(false)
        }
      }
      const onPointerDown = () => { draggingRef.current = true }
      const onPointerUp = () => {
        draggingRef.current = false
        const dist = distanceFromBottom()
        if (dist >= 24 && followRef.current) setFollowBottom(false)
        else if (dist < 24 && !followRef.current) setFollowBottom(true)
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
      for (let bi = 0; bi < blocks.length; bi++) {
        const block = blocks[bi]
        const turn = block
        const te = turnExpanded(turn.turn)
        const autoTranslate = turn.turn === latestTurn
        const turnTranslate = !!translateRequested[turn.turn]
        const tr = stepTimeRange(turn.steps)
        const turnStart = clockShort(tr.start)
        const turnEnd = tr.end ? clockShort(tr.end) : ''
        const turnTimes = turnStart ? (turnEnd ? turnStart + ' - ' + turnEnd : turnStart) : ''
        children.push(h('div', { className: 'rib-turn' + (te ? ' rib-turn-open' : ''), key: 'turn-' + turn.turn },
          h('div', { className: 'rib-turn-head', ref: bi === 0 ? firstTurnHeadRef : undefined },
            h('button', {
              className: 'rib-twisty rib-turn-twisty',
              onClick: () => toggleTurn(turn.turn),
              'aria-expanded': te,
            }, (te ? '▾ ' : '▸ ') + fill(t('turnLabel'), turn.turn)),
            turnTimes && h('span', { className: 'rib-turn-times' }, turnTimes),
            h('span', { className: 'rib-count' }, fill(t('stepCount'), turn.steps.length)),
            !autoTranslate && !turnTranslate && te && turn.steps.length > 0 && h('button', {
              className: 'rib-btn rib-turn-translate',
              onClick: () => translateTurn(turn.turn),
            }, t('translateTurn')),
          ),
          te && (turn.rows || []).map(row => row.kind === 'tool'
            ? h('div', { className: 'rib-tool-row', key: row.key },
                h('span', { className: 'rib-tool-row-title' }, t('toolPlaceholder')))
            : h(Step, {
                key: row.step.key,
                step: row.step,
                expanded: stepExpanded(row.step.key),
                onToggle: () => toggleStep(row.step.key),
                getTranslator,
                t,
                markdown,
                translateRequested: autoTranslate || turnTranslate,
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

      const currentFont = FONTS.filter(f => f.id === fontPrefs.family)[0] || FONTS[0]
      const currentLeading = LINE_HEIGHTS.filter(l => l.id === fontPrefs.leading)[0] || LINE_HEIGHTS[1]
      const rootStyle = { '--rib-reading-font': currentFont.stack || 'var(--dsw-font-family, inherit)' }
      if (fontPrefs.size) rootStyle['--rib-reading-size'] = fontPrefs.size + 'px'
      rootStyle['--rib-reading-leading'] = currentLeading.value
      rootStyle['--rib-turn-head-h'] = turnHeadH + 'px'

      return h('div', { className: 'rib-root', 'data-rib-theme': theme, 'data-rib-font': currentFont.id, style: rootStyle },
        h(Overview, {
          key: 'overview-' + sessionId,
          turns,
          t,
          theme,
          pinned,
          onTheme: chooseTheme,
          onPin: () => setPinned(p => !p),
          loadingOlder: !!(sessionSnap && sessionSnap.loadingOlder),
          height: overviewHeight,
          onResize: resizeOverview,
          fontPrefs,
          onFontPrefs: chooseFontPrefs,
          markdown,
          onMarkdown: toggleMarkdown,
        }),
        h('div', {
          className: 'rib-body',
          ref: bodyRef,
          onScroll,
          onWheel,
          onTouchStart,
          onTouchMove,
          onTouchEnd,
          onKeyDown,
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
      // Chip title: live entry keyed like the body so old tabs read the new name.
      const TitleEntry = () => t('title')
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
            if (model.translator) model.translator.retryActive()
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
            if (!model) {
              model = { translator: createSessionTranslator(sessionId, getRemote) }
              models.set(sessionId, model)
            }
            const getStep = (key) => model.translator.step(key)
            return {
              // Resolve the binding lazily: the session may be retained after
              // this inject face was first built (the tab can mount before the
              // Chat view's reference exists).
              loadOlder: () => {
                const b = ctx.sessions && typeof ctx.sessions.binding === 'function'
                  ? ctx.sessions.binding(sessionId) : undefined
                if (b && b.session) void b.session.loadOlder()
              },
              getSession: () => model.translator,
              getTranslator: getStep,
            }
          } catch (e) {
            // Surface any inject-time exception inside the panel itself so it is
            // observable, instead of silently abdicating the slot entry.
            const msg = 'ERR ' + (e && (e.stack || e.message) || String(e))
            return {
              loadOlder: () => {},
              getSession: () => null,
              getTranslator: () => null,
            }
          }
        },
      }, PanelEntry))

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab.title',
        key: ID,
      }, TitleEntry)), 'reasoninglens: sidebar tab title')
    }

    const inject = ['remote', 'slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'sessions']

    return { apply, inject }
  },
  meta: () => ({
    stylesheets: {
      'src/client/reasoning.css': {
        text: () => [
          // Root + pastel accent tokens (overridden per theme below).
          '.rib-root{--rib-accent:#8b95a5;position:relative;display:flex;flex-direction:column;height:100%;box-sizing:border-box;padding:4px 1px 0;gap:6px;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit);font-size:var(--dsh-content-font-size,13px)}',
          '.rib-root[data-rib-theme="mist"]{--rib-accent:#7f9fc4}',
          '.rib-root[data-rib-theme="lilac"]{--rib-accent:#a08fc9}',
          '.rib-root[data-rib-theme="sage"]{--rib-accent:#86ad98}',
          '.rib-root[data-rib-theme="apricot"]{--rib-accent:#d3a27e}',
          '.rib-root[data-rib-theme="lotus"]{--rib-accent:#c98fa8}',
          '.rib-root *{box-sizing:border-box}',
          '.rib-live{color:var(--dsw-alias-label-tertiary);font-style:italic;font-size:12px}',
          '.rib-btn{border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;padding:3px 7px;border-radius:999px;font-size:12px;line-height:1.5;font-family:inherit}',
          '.rib-btn:hover{background:color-mix(in srgb,var(--rib-accent) 11%,transparent);color:var(--dsw-alias-label-primary)}',
          // Overview: ONE rounded card holding the summary + theme/pin icons in
          // its header row; the chart (and optional theme row) appears inside
          // the same card in flow when hovered/focused/pinned or picker open.
          '.rib-overview{position:relative;flex:none;display:flex;flex-direction:column;width:100%;min-width:0;border-radius:12px;overflow:hidden;background:color-mix(in srgb,var(--rib-accent) 8%,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)));border:1px solid color-mix(in srgb,var(--rib-accent) 26%,var(--dsw-alias-border-l2,rgba(127,127,127,.25)));box-shadow:0 1px 2px rgba(0,0,0,.04);transition:background-color .15s ease,box-shadow .15s ease}',
          '.rib-overview-open{background:color-mix(in srgb,var(--rib-accent) 6%,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)));box-shadow:0 6px 18px rgba(0,0,0,.07),0 1px 2px rgba(0,0,0,.04)}',
          '.rib-overview-bar{display:flex;align-items:center;gap:4px;min-height:28px;padding:2px 4px 2px 10px}',
          '.rib-overview-summary{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:default;padding:2px 0;font:inherit;font-size:12px;line-height:1.5;letter-spacing:.01em;font-variant-numeric:tabular-nums;white-space:nowrap;min-width:0}',
          '.rib-overview-summary::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--rib-accent);opacity:.75;flex:none}',
          '.rib-overview-open .rib-overview-summary{color:var(--dsw-alias-label-secondary)}',
          '.rib-overview-actions{display:inline-flex;align-items:center;gap:2px;margin-left:auto;flex:none}',
          '.rib-ov-btn{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;flex:none;transition:background-color .15s ease,color .15s ease}',
          '.rib-ov-btn:hover{background:color-mix(in srgb,var(--rib-accent) 12%,transparent);color:var(--dsw-alias-label-secondary)}',
          '.rib-ov-btn:focus-visible{outline:2px solid color-mix(in srgb,var(--rib-accent) 55%,transparent);outline-offset:1px}',
          '.rib-ov-btn-on{color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--rib-accent) 12%,transparent)}',
          '.rib-pin-on{color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--rib-accent) 14%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--rib-accent) 38%,transparent)}',
          '.rib-overview-note{margin:0;padding:0 10px 4px;font-size:11px}',
          '.rib-overview-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding-bottom:10px;overflow:hidden}',
          '.rib-chart{flex:1 1 auto;min-height:0;display:flex;align-items:stretch;gap:1px;margin:0 3px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}',
          '.rib-bar-col{flex:1 1 0;min-width:10px;display:flex;flex-direction:column;align-items:center;gap:1px;min-height:0}',
          '.rib-bar-area{flex:1 1 auto;min-height:0;width:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center}',
          '.rib-bar-count{font-size:10px;line-height:1.25;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}',
          '.rib-bar{width:100%;max-width:16px;border-radius:3px 3px 1px 1px;background:var(--rib-accent);opacity:.4;flex:none}',
          '.rib-bar-new{opacity:.82}',
          '.rib-bar-label{font-size:9px;line-height:1.35;letter-spacing:-.01em;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}',
          '.rib-themes{display:flex;align-items:center;gap:3px;flex-wrap:wrap;margin:0 6px;padding:6px 4px 0;border-top:1px solid color-mix(in srgb,var(--rib-accent) 16%,transparent);flex:none}',
          // Wrapper is an in-flow flex item; the card keeps its own height and the
          // handle sits below it, so resizing never consumes overview space.
          '.rib-overview-wrap{position:relative;flex:none;display:flex;flex-direction:column;width:100%;min-width:0}',
          '.rib-overview-wrap:hover .rib-overview{border-bottom-left-radius:6px;border-bottom-right-radius:6px}',
          '.rib-resize{position:absolute;left:0;right:0;bottom:-5px;height:12px;display:flex;align-items:flex-end;justify-content:center;cursor:ns-resize;touch-action:none;z-index:4}',
          '.rib-resize-grip{display:block;width:34px;height:4px;margin-bottom:2px;border-radius:999px;background:color-mix(in srgb,var(--rib-accent) 34%,transparent);transition:background-color .15s ease,width .15s ease}',
          '.rib-resize:hover .rib-resize-grip,.rib-resize:focus-visible .rib-resize-grip{background:color-mix(in srgb,var(--rib-accent) 62%,transparent);width:46px}',
          '.rib-resize:focus-visible{outline:2px solid color-mix(in srgb,var(--rib-accent) 55%,transparent);outline-offset:-2px;border-radius:0 0 12px 12px}',
          '.rib-theme{display:inline-flex;align-items:center;gap:4px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1.4;padding:2px 7px 2px 5px;border-radius:999px;cursor:pointer}',
          '.rib-theme:hover{background:color-mix(in srgb,var(--rib-accent) 10%,transparent)}',
          '.rib-theme-on{border-color:color-mix(in srgb,var(--rib-accent) 48%,transparent);background:color-mix(in srgb,var(--rib-accent) 10%,transparent);color:var(--dsw-alias-label-primary)}',
          '.rib-theme-dot{width:9px;height:9px;border-radius:50%;display:inline-block;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}',
          '.rib-fonts{flex:none;display:flex;flex-direction:column;gap:5px;margin:0 6px;padding:6px 4px 10px;border-top:1px solid color-mix(in srgb,var(--rib-accent) 16%,transparent)}',
          '.rib-font-row{display:flex;align-items:center;gap:3px;flex-wrap:wrap;min-height:21px}',
          '.rib-font-row-label{flex:none;min-width:30px;font-size:10.5px;line-height:1.4;color:var(--dsw-alias-label-tertiary);letter-spacing:.02em}',
          '.rib-font-opt{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:21px;padding:0 6px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1.3;cursor:pointer;white-space:nowrap}',
          '.rib-font-opt:hover{background:color-mix(in srgb,var(--rib-accent) 10%,transparent)}',
          '.rib-font-opt:focus-visible{outline:2px solid color-mix(in srgb,var(--rib-accent) 55%,transparent);outline-offset:1px}',
          '.rib-font-opt-on{border-color:color-mix(in srgb,var(--rib-accent) 48%,transparent);background:color-mix(in srgb,var(--rib-accent) 10%,transparent);color:var(--dsw-alias-label-primary)}',
          // Body: readable typography for long-form reasoning.
          '.rib-body{white-space:normal;overflow:auto;flex:1;min-height:0;line-height:1.75;scrollbar-width:thin;padding:0}',
          '.rib-body::-webkit-scrollbar,.rib-chart::-webkit-scrollbar{width:6px;height:6px}',
          '.rib-body::-webkit-scrollbar-thumb,.rib-chart::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#888) 30%,transparent);border-radius:999px}',
          '.rib-body::-webkit-scrollbar-corner,.rib-chart::-webkit-scrollbar-corner{background:transparent}',
          '.rib-turn{margin:0 0 3px;border:1px solid color-mix(in srgb,var(--rib-accent) 20%,var(--dsw-alias-border-l2,rgba(127,127,127,.25)));border-radius:9px;background:color-mix(in srgb,var(--rib-accent) 4%,transparent)}',
          '.rib-turn-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 8px 5px 6px;border-radius:8px 8px 0 0;background:color-mix(in srgb,var(--rib-accent) 8%,var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff)))}',
          '.rib-turn:not(.rib-turn-open) .rib-turn-head{border-radius:8px}',
          '.rib-count{color:var(--dsw-alias-label-tertiary);font-size:11.5px;margin-left:auto;font-variant-numeric:tabular-nums}',
          '.rib-step{margin:0;border-top:1px solid color-mix(in srgb,var(--rib-accent) 14%,transparent)}',
          // Step headers stick directly under the turn header while streaming,
          // so the current step's label / times / view button stay visible.
          // Only the open turn's steps stick (collapsed turns have no body).
          // Sticky step head must share the reasoning text's backdrop: the
          // turn card tints its area with 4% accent over the panel base, so
          // match that tint here (opaque) or the stuck head reads as a
          // different-coloured block. Opaque still stops body text showing
          // through while the head is stuck under the turn header.
          '.rib-turn-open .rib-step-head{position:sticky;top:var(--rib-turn-head-h,28px);z-index:1;background:color-mix(in srgb,var(--rib-accent) 4%,var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff)))}',
          '.rib-step-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px 4px 10px}',
          '.rib-twisty{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:2px 5px;font-family:inherit;font-size:12px;line-height:1.5;text-align:left;border-radius:6px;letter-spacing:.01em}',
          '.rib-twisty:hover{background:color-mix(in srgb,var(--rib-accent) 10%,transparent);color:var(--dsw-alias-label-primary)}',
          '.rib-turn-twisty{font-weight:600}',
          '.rib-step-head .rib-twisty{color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
          '.rib-step-head .rib-twisty:hover{color:var(--dsw-alias-label-primary)}',
          '.rib-step-times{color:var(--dsw-alias-label-tertiary);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}',
          '.rib-turn-times{color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}',
          '.rib-step-view{margin-left:auto}',
          '.rib-turn-translate{margin-left:auto}',
          '.rib-step-body{margin:0;padding:2px 6px 5px 8px}',
          // Tool-call placeholder row inside a turn card, on the same level as
          // thinking steps: no expand, no body, no details, no translation —
          // only the "工具调用中…" title. Consecutive tool calls share one row.
          '.rib-tool-row{display:flex;align-items:center;min-height:26px;border-top:1px solid color-mix(in srgb,var(--rib-accent) 14%,transparent);padding:5px 8px 5px 10px}',
          '.rib-tool-row-title{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5;font-weight:600}',
          // DSH's global stylesheet sets `-webkit-font-smoothing:antialiased`
          // on the root, and font-smoothing is inherited. On Windows Chromium
          // that forces grayscale AA and disables ClearType subpixel rendering,
          // which makes CJK text look thin and hazy. Explicitly opt back into
          // subpixel AA here so the machine's ClearType applies to reasoning
          // text. (`-moz-osx-font-smoothing:grayscale` is inherited too but is a
          // macOS-only property, harmless on Windows.)
          '.rib-text{white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;line-height:var(--rib-reading-leading,1.75);letter-spacing:0;font-family:var(--rib-reading-font,var(--dsw-font-family,inherit));font-size:var(--rib-reading-size,inherit);color:var(--dsw-alias-label-primary);text-align:justify;text-align-last:left;-webkit-font-smoothing:subpixel-antialiased}',
          '.rib-para{margin:0 0 .72em}',
          '.rib-para:last-child{margin-bottom:0}',
          // Markdown subset (zero-dependency) — only styled when rendering MD.
          '.rib-md-h{margin:.5em 0 .35em;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-primary)}',
          // Wrap long code lines to the pane width instead of horizontal scroll
          // (pre keeps line breaks; overflow-wrap:anywhere breaks unbroken runs).
          '.rib-md-pre{margin:.4em 0 .7em;padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--rib-accent) 8%,var(--dsw-alias-bg-layer-1,transparent));overflow-x:hidden;font-size:.92em;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}',
          '.rib-md-pre code,.rib-md-code{font-family:"Cascadia Mono",Consolas,"SF Mono",Menlo,monospace}',
          '.rib-md-code{padding:1px 4px;border-radius:4px;background:color-mix(in srgb,var(--rib-accent) 12%,transparent);font-size:.92em}',
          '.rib-md-list{margin:.35em 0 .7em;padding-left:1.5em;line-height:1.7}',
          '.rib-md-list li{margin:.12em 0}',
          '.rib-md-quote{margin:.4em 0 .7em;padding:2px 0 2px 10px;border-left:2px solid color-mix(in srgb,var(--rib-accent) 45%,transparent);color:var(--dsw-alias-label-secondary)}',
          '.rib-md-link{color:var(--rib-accent);text-decoration:underline;text-underline-offset:2px}',
          '.rib-empty{color:var(--dsw-alias-label-tertiary);text-align:center;margin-top:24px}',
          '.rib-fail{color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,12px);margin-top:6px;font-style:italic}',
          '.rib-retry{margin-top:8px}',
          '.rib-back{position:absolute;right:14px;bottom:12px;background:color-mix(in srgb,var(--rib-accent) 5%,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)));border:1px solid transparent;box-shadow:none;padding:4px 10px;border-radius:999px;font-size:12px;color:var(--dsw-alias-label-tertiary);opacity:.42;transition:opacity .18s ease,background .18s ease,border-color .18s ease,box-shadow .18s ease;animation:rib-back-in .2s ease backwards}',
          '.rib-back:hover,.rib-back:focus-visible{opacity:1;background:color-mix(in srgb,var(--rib-accent) 12%,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)));border-color:color-mix(in srgb,var(--rib-accent) 32%,var(--dsw-alias-border-l2,rgba(127,127,127,.3)));box-shadow:0 2px 8px rgba(0,0,0,.1)}',
          '@keyframes rib-back-in{from{opacity:0;transform:translateY(5px)}to{opacity:.42;transform:translateY(0)}}',
          '@media (prefers-reduced-motion:reduce){.rib-back{animation:none;transition:none}}',
        ].join(''),
      },
    },
  }),
})
