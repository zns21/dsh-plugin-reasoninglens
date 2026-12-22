# ReasoningLens（思考流）

在右栏停靠区新增一个独立的「思考流」标签页（旧会话沿用 `kind: 'reasoning'`），把模型的思考正文单独呈现出来，方便在模型写作过程中实时了解思路、及时纠偏。

## 它做什么

- **实时**：从 `ChatSnapshot` 的 step 行读取思考正文，模型边写边显示；一轮结束后保留最后的思考内容。
- **工具调用与思考步平级**：在同一轮思考块内，工具调用显示为与思考步同一层级的一行「工具调用中…」（不展开、无正文、无翻译按钮、无任何工具细节），按真实 step 顺序跟在对应思考步之后。连续工具步（中间无思考步）合并为一行，不要求 step 号严格相邻。轮头「x 次思考」与总览「N 轮」仍只数思考步；纯工具轮（无思考正文）仍显示轮块但不计轮号/思考次数。可以一边看主对话一边看思考与工具进展。
- **两级折叠**：轮默认只展开最新一轮，步默认展开；点轮/步标题切换。
- **步骤标题标第几次思考**：轮标题仍是「第 N 轮」，每个步骤标题显示「第 N 次思考」（`stepLabelTurn`，英文 `Thinking {n}`），不再显示步序；跨轮滚动时轮头钉在正文顶端，位置不丢。
- **步骤使用真实步号**：步骤标题显示 DSH 的真实 step 号（第 N 次思考）；跳号（如第 5→7）是中间夹了纯工具调用步，不是漏统计。思考步从 `ChatSnapshot.nodes.values()` 的 `assistant-step` 行取，流式 partial 也纳入兜底、同 `(turn,step)` 取更完整文本；`data.turn` 缺失时跳过该行而不猜轮号，避免错误归类。
- **排版**：正文按空行分段，行高 1.75、段距舒展，长词/URL 自动换行，沿用 DSH 文本色；正文左对齐（`text-align: left`，第九轮从两端对齐改回，避免中文间距拉伸造成边缘发虚）。
- **总览**：顶部圆角卡片默认收起只显示「N 轮 · M 次思考」摘要，悬停/聚焦/固定后展开柱状图：每柱顶部标该轮思考次数（紧贴柱顶，阈值已调低，绝大多数柱都能显示；悬停柱组仍可看完整数字），底部标「第 x 轮」；展开后卡片**外侧下沿**的把手仅在鼠标移到卡片底部（或键盘聚焦/拖拽中）时出现，可拖动或按 ↑/↓（每次 10px、`Home` 最小 112px、`End` 最大 380px）调整总览高度，高度记在本机，平时不占用卡片空间。
- **字体预设**：总览头行的「字体」图标点开三行预设（字体族：跟随默认 / 无衬线 / 宋体 / 楷体 / 等宽；字号：默认 / 12–18px；行高：紧凑 1.55 / 标准 1.75 / 宽松 2），只作用于思考正文；全部用系统字体栈，不打包任何字体文件；选择记在 localStorage，刷新和多会话共享。**默认字体为无衬线**：宋体/楷体等带内嵌点阵字形的字体在 Chromium 下放大仍发虚（无法用 CSS 复刻 Word 的轮廓重光栅化），故默认改用微软雅黑等无衬线字体保证清晰；用户仍可手动切回宋体/楷体。
- **轮头常显**：轮标题行 sticky 贴在正文滚动区顶部，当前轮的块头在被滚动时始终可见；思考块展开后底边完整画出（不裁切）。
- **中文翻译与触发范围**：默认只自动翻译**最新一轮**中展开的步骤；历史轮展开后显示原文，点轮头「翻译本轮」或步头「查看译文」按需翻译。按空行分段，超过服务上限时再切分；译文成功后记入本机持久缓存，重开/刷新命中缓存不再发起远程请求。点「查看原文 / 查看译文」切换，切到原文会中止在途请求；折叠、关闭面板、切换会话同样取消在途翻译。翻译失败自动回退原文并提示。
- **紧凑排版与清晰文字**：思考块左右边距减半、底部贴近侧边栏下沿；正文关闭字间距、左对齐（不再两端对齐拉伸中文间距），并显式启用次像素抗锯齿（`subpixel-antialiased`）覆盖 DSH 全局的灰度 AA，避免 Windows/Chromium 上 ClearType 被禁用导致 CJK 发虚；代码块改为自动换行，不再横向溢出。总览把手触发时卡片保持展开、不再缩回。
- **稳定跟随**：仅在思考内容实际增长时平滑跟随到底，翻译/折叠等重绘不再导致跳动；用户上滚查看历史时自动暂停跟随，可点「回到最下方」恢复。
- **Markdown 渲染（可选）**：总览头行的「Markdown 渲染」开关（默认开、记在本机）决定思考正文是否按轻量 markdown 渲染：支持围栏代码块、ATX 标题、引用、有序/无序列表、行内粗体/斜体/行内码/链接，零依赖自写解析器（`renderMarkdown`）；不支持表格/图片/嵌套列表等完整 CommonMark 语法，未识别的行退化为普通段落。翻译仍只译文字、保留标记，故译文里标记可能错位；关闭开关即回到纯文本分段显示。
- **互不干扰**：官方 Think 行、工具区、会话内容均不改；翻译复用已启用的官方思考翻译服务，不新增付费接口。

## 依赖

- 官方 bundle `@deepseek-ai/dsh-experimental-cot-translation-bundle` 已安装并启用（提供 `cotTranslation.limits/translate` 远程服务）。
- 官方「机器翻译思考内容」插件已启用。

## 使用

1. 在任一会话中，打开右栏停靠区。
2. 在右栏的指南（guide）页或标签栏找到「思考流 / Reasoning Lens」入口，点开。
3. 模型思考时正文实时出现；最新一轮默认显示译文，历史轮按需点「翻译本轮」或「查看译文」，可切换原文、折叠正文。

## 实现说明

- 这是一个 Client + Host 同包插件：`client.js` 是客户端入口（`dsh.client`，通过 `window.__ModuleLoader__` 注册），`index.js` 是 Host 入口。Host 入口不提供 UI：存在官方 `translator` 服务时，在运行时为该实例的 `storage.lookup` 包一层按会话的内存增量索引（只读 Session 日志，不写日志、不改上游文件）；官方服务缺失或内部形状不兼容时自动退回原实现。Host 入口随 DSH 进程启动加载，安装/升级插件或更新此文件后需重启 DSH 才生效。
- 右栏 tab：`ctx.sidebarRightTabs.register({ kind: 'reasoning' })` + `ctx.slots.inject('sidebar.right.pane.tab', ...)`；另在 `sidebar.right.pane.tab.title` 以同一 key 注册 `TitleEntry`，所以旧的已打开 tab 的标签也实时显示 `ReasoningLens`（否则 chip 只显示打开时持久化的旧标题）；`KIND = 'reasoning'` 保持不变以兼容历史会话。
- 数据：只用 `ChatSnapshot`（`useConversation` → `views.get('chat')` → `nodes.values()`），不手拼 `eventSource`。`collectTurns` 返回 `{ turns, blocks }`：思考正文取 `assistant-step` 行的 `data.blocks` 中 `kind==='reasoning'` 的 `text`；工具调用步取 `kind==='tool-call'` 节点（`data.root`）及隐藏 `assistant-step` 行的 tool-call 块，按 `(turn,step)` 合并去重。turn/step 坐标优先 `data.turn/data.step`，结算态 tool-call 无顶层字段时回退 `location.turn.turn / location.step.step`。`turns` 只含思考轮（柱图/轮号用）；`blocks` 含所有轮（含纯工具轮），每轮携带 `rows`：思考步与工具占位行按真实 step 顺序交错排列，连续工具步合并为一行，渲染时工具行落在轮块内部、与思考步同层。
- 历史分页：`useSession(s => s)` 读 `hasMore` / `historyLoadStatus`；`idle` 且 `hasMore` 时调用 `session.loadOlder()`（不带 `deferConsumption`，取一页并消费进 Chat 窗口），逐页自动加载直到 `hasMore===false`；失败停止并显示重试按钮。入口 inject 的 `hooks` 会被渲染器物化为 `use<Name>` props，原始 `hooks` 不透传。
- 翻译：`ctx.inject(['remote','remote.cotTranslation'], ...)` 子上下文 + 惰性 resolve；按 session 共享翻译管理器（`createSessionTranslator`）：片段级去重与单在途 Promise、全局并发上限 2、250ms 防抖、localStorage 持久缓存（`reasoninglens.translationCache.v1`，按 `sessionId|provider|targetLanguage` 命名空间，600 条上限按写入时间淘汰）；每个 step 仍保留独立 translation/view store（由 `useSyncExternalStore` 直读）与原文/译文切换。调度门控为 `expanded && (autoTranslate || translateRequested) && view !== 'original'`；切原文、折叠、面板卸载、切会话都会 `AbortController.abort()` 并清 timer；`ctx.inject` 挂载只重试 `wanted` 的步骤。
- 展示：轮/步两级折叠（历史轮默认折叠、最新轮展开，内存态）；面板内不再有「思考」标题，顶部 `Overview` 是一张圆角卡片（`.rib-overview` 自身带圆角、边框、底色与阴影），卡片头行左侧是「x 轮 · xxx 次思考」摘要，右侧是主题图标按钮和固定图标按钮（无文字，`aria-label`），默认收起只显示这一行、不渲染柱图；悬停/键盘聚焦/主题选项展开/固定时同一张卡片在原位撑开完整总览：柱图每根柱上方标本轮思考次数、下方标「第x轮」（`turnAxis`），柱多时横向滚动并自动对齐最新；已取消「增量」标题；总览在文档流内撑开（推挤正文、不覆盖轮头）；固定按钮可常驻，主题按钮点开后才显示 6 套主题选项；`followBottom` + 距底 24px 阈值 + pointerdown 暂停 + 回底按钮的粘底滚动；`PanelBoundary` 捕获入口崩溃并显示文本。
- 主题：素雅（默认）、雾蓝、淡紫、浅绿、暖杏、藕粉；只调整面板内 `--rib-accent` 驱动的柱图/边框/按钮强调色，正文保持 DSH 主文本色；选择存 `localStorage['reasoninglens.theme']`。
- 宽度与滚动条：`.rib-root` 左右 padding 2px、正文与柱图用细滚动条（6px webkit + `scrollbar-width:thin`，取消 `scrollbar-gutter`），让思考块与总览块尽量贴近侧栏边界；柱图列改为弹性 `flex:1 1 0; min-width:10px` + gap 1px，随侧栏宽度自适应；展开时 `ResizeObserver` 测量视口宽高：底部标签按列宽分档：够宽显示「第x轮」，较窄只显示数字，再窄则不渲染标签（悬停提示仍保留完整轮次与次数）；顶部次数仅在列宽足够（`colW >= 2 + 6.2*maxCountDigits`）且图表高度 ≥30px 时渲染；轮多放不下时横向滚动并自动对齐最新柱。
- 总览高度：`OV_HEIGHT_MIN=112`、`OV_HEIGHT_MAX=380`、`OV_HEIGHT_DEFAULT=132`、主题行打开时至少 `OV_HEIGHT_THEMES=184`；`.rib-resize` 手柄支持指针拖动（`setPointerCapture`）与键盘 `ArrowUp`/`ArrowDown`（±10）、`Home`/`End`；`clampOverviewHeight` 钳制；存 `localStorage['reasoninglens.overviewHeight']`，刷新后仍在；收起态不渲染手柄。
- 正文对齐与字体平滑：`.rib-text` 现为 `text-align:justify; text-align-last:left`（第十四轮按用户要求恢复两端对齐、末行左对齐），并显式 `-webkit-font-smoothing:subpixel-antialiased` 覆盖 DSH 全局继承的 `antialiased`，Windows/Chromium 上保留 ClearType 次像素渲染；`letter-spacing:0`。
- 字体预设（方案 A）：`FONTS` 5 档系统字体栈 + `FONT_SIZES=[0,12..18]` + `LINE_HEIGHTS` 3 档；总览头行左侧新增 `FontIcon` 按钮（`aria-label`「字体 · 当前字体 字号px」），点开在卡片底部追加 `#rib-font-panel`（`rib-fonts` 三行，选项 `aria-pressed`），打开时卡片至少 232px（`OV_HEIGHT_FONT`），与主题面板互斥；`Panel` 的 `fontPrefs` 存 `localStorage['reasoninglens.fontFamily' / 'reasoninglens.fontSize' / 'reasoninglens.lineHeight']`，非法值回落默认 `{family:'default', size:0, leading:'normal'}`；根 `.rib-root` 内联 `--rib-reading-font` / `--rib-reading-size` / `--rib-reading-leading`（`data-rib-font` 标记当前族），仅 `.rib-text` 消费；不改标题、图表、主题。实测（2026-12-19）：控件状态/刷新与跨会话持久化、段落高度随 16px 宽松 / 12px 宽松 / 12px 紧凑 变化（516 / 284 / 224 设备px，回默认 363）均通过；字体族实际字形未能由 UIA 判定，需目视。
- 步头吸顶（第十五/十六轮）：轮头 `.rib-turn-head` 一直 `sticky top:0`；展开轮的步头 `.rib-step-head` 也 `sticky top:var(--rib-turn-head-h)`，紧贴轮头下方，当前步号/时间/查看按钮常显。轮头高度由 `ResizeObserver` 实测首个轮头写入 CSS 变量（窄栏换行自适应）；步头背景为中性不透明面板色（防止正文透视），不带强调色块，保持简单分割线观感。
- 时间与查看按钮（第十四轮）：步头与轮头在标题后显示 `HH:MM - HH:MM` 起止时间（取 DSH `timing.stepStartTime/completedTime`，未结束只显示开始时间）；步头「查看原文/译文」按钮 `margin-left:auto` 靠右。
- 代码块不翻译（第十四轮）：翻译返回后按围栏索引把代码块正文换回原文，正文仍译，围栏数不匹配时保留译文。

## 已知限制

- 折叠、总览展开/固定状态仅内存态，切会话/刷新重置；主题选择持久化。
- 总览高度持久化在 localStorage（每台机器/每个浏览器配置各记各的）；收起态不拖动时存储值不变。拖动与对齐效果无法由无障碍树判定，需要目视确认；自动验证覆盖了键盘步进、上下限、持久化与柱图几何。
- 翻译按分段发送；同一段在流式增长时会重新请求（客户端持久缓存命中后不再发 RPC），可能在长文本时产生多次付费请求（若选用 DeepSeek 付费引擎）；持久缓存有 600 条上限，超限淘汰最旧条目，服务参数（provider/targetLanguage）变化通过命名空间自然隔离。
- 中文为固定目标语言（`TARGET_LANGUAGE`）。
- 若官方 cot-translation 服务不可用，面板退化为显示原文（仍满足实时/可折叠需求）。
- 翻译加速层仅在 DSH 进程存活期间有效：每个会话保留一份内存增量索引，最多同时保留 8 个会话，超出按最近使用淘汰（淘汰后该会话下次访问时重建）；不改变译文内容、翻译协议与客户端持久缓存。
- 加速层以官方 translator `0.2.1-alpha.2` 的存储形状为兼容目标；若官方升级改变内部形状，入口探测不安装或查询期自动回落原有全量扫描，翻译仍可用，最坏退化为原性能。
