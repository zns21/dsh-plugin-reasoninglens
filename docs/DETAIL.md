# 思考面板（Thinking tab）

在右栏停靠区新增一个独立的「思考」标签页，把模型的思考正文单独呈现出来，方便在模型写作过程中实时了解思路、及时纠偏。

## 它做什么

- **实时**：订阅当前会话的事件流，过滤 `reasoning-delta`，模型边写边显示；一轮结束后保留最后的思考内容。
- **只看正文**：面板里只有思考正文，不含工具调用、命令运行等信息；可以一边看主对话一边看思考。
- **两级折叠**：轮默认只展开最新一轮，步默认展开；点轮/步标题切换。
- **步骤标题带轮次**：每个步骤显示「第 X 轮 · 第 N 步」，避免跨轮滚动时丢失位置。
- **排版**：正文按空行分段，行高 1.75、段距舒展，长词/URL 自动换行，沿用 DSH 文本色。
- **中文翻译**：思考正文自动翻译成中文（按空行分段，超过服务上限时再切分）；点「查看原文 / 查看译文」切换。翻译失败自动回退原文并提示。
- **互不干扰**：官方 Think 行、工具区、会话内容均不改；翻译复用已启用的官方思考翻译服务，不新增付费接口。

## 依赖

- 官方 bundle `@deepseek-ai/dsh-experimental-cot-translation-bundle` 已安装并启用（提供 `cotTranslation.limits/translate` 远程服务）。
- 官方「机器翻译思考内容」插件已启用。

## 使用

1. 在任一会话中，打开右栏停靠区。
2. 在右栏的指南（guide）页或标签栏找到「思考」入口，点开。
3. 模型思考时正文实时出现；默认显示译文，可切换原文、折叠正文。

## 实现说明

- 这是一个纯 Client 插件（`dsh.client`）：`client.js` 通过 `window.__ModuleLoader__` 注册。
- 右栏 tab：`ctx.sidebarRightTabs.register({ kind: 'reasoning' })` + `ctx.slots.inject('sidebar.right.pane.tab', ...)`；`KIND = 'reasoning'` 保持不变以兼容历史会话。
- 数据：只用 `ChatSnapshot`（`useConversation` → `views.get('chat')` → `nodes.values()` 的 `assistant-step` 行，`data.blocks` 中 `kind==='reasoning'` 的 `text`），按 `data.turn` / `data.step` / `anchorSeq` 分组排序，不手拼 `eventSource`。
- 历史分页：`useSession(s => s)` 读 `hasMore` / `historyLoadStatus`；`idle` 且 `hasMore` 时调用 `session.loadOlder()`（不带 `deferConsumption`，取一页并消费进 Chat 窗口），逐页自动加载直到 `hasMore===false`；失败停止并显示重试按钮。入口 inject 的 `hooks` 会被渲染器物化为 `use<Name>` props，原始 `hooks` 不透传。
- 翻译：`ctx.inject(['remote','remote.cotTranslation'], ...)` 子上下文 + 惰性 resolve；每个 step 独立 translator（独立 translation/view store，`useSyncExternalStore` 直读），250ms 防抖 + 分段缓存；默认译文视图，可逐段切原文。
- 展示：轮/步两级折叠（历史轮默认折叠、最新轮展开，内存态）；顶部不再有「思考」标题，`Overview` 摘要条默认只显示「x 轮 · xxx 次思考」，悬停/键盘聚焦展开「增量」柱状图浮层（移出收起），浮层内固定按钮可常驻、主题按钮可选 6 套淡色主题；`followBottom` + 距底 24px 阈值 + pointerdown 暂停 + 回底按钮的粘底滚动；`PanelBoundary` 捕获入口崩溃并显示文本。
- 主题：素雅（默认）、雾蓝、淡紫、浅绿、暖杏、藕粉；只调整面板内 `--rib-accent` 驱动的柱图/边框/按钮强调色，正文保持 DSH 主文本色；选择存 `localStorage['reasoninglens.theme']`。

## 已知限制

- 折叠、总览展开/固定状态仅内存态，切会话/刷新重置；主题选择持久化。
- 翻译按分段发送；同一段在流式增长时会重新请求（服务侧有缓存），可能在长文本时产生多次付费请求（若选用 DeepSeek 付费引擎）。
- 中文为固定目标语言（`TARGET_LANGUAGE`）。
- 若官方 cot-translation 服务不可用，面板退化为显示原文（仍满足实时/可折叠需求）。
