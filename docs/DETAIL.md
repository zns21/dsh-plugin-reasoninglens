# 思考面板（Thinking tab）

在右栏停靠区新增一个独立的「思考」标签页，把模型的思考正文单独呈现出来，方便在模型写作过程中实时了解思路、及时纠偏。

## 它做什么

- **实时**：订阅当前会话的事件流，过滤 `reasoning-delta`，模型边写边显示；一轮结束后保留最后的思考内容。
- **只看正文**：面板里只有思考正文，不含工具调用、命令运行等信息；可以一边看主对话一边看思考。
- **默认展开 + 可折叠**：正文默认展开；点「折叠 / 展开」切换。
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
- 右栏 tab：`ctx.sidebarRightTabs.register({ kind: 'reasoning' })` + `ctx.slots.inject('sidebar.right.pane.tab', ...)`。
- 数据：`ctx.sessions.binding(sessionId).eventSource`，从 `assistant/live-chunk`（reasoning-delta）实时累积，结算（assistant/message/attempt）后读流里的 `reasoning-chunks` 保留最后内容；新 attempt 自动重置。
- 翻译：`ctx.remote.cotTranslation.limits()` + `translate({ text, targetLanguage: 'zh', provider, sessionId })`，带 250ms 防抖与分段缓存；同一 attempt 内只翻译最新文本。

## 已知限制

- 历史会话：只有保留在当前事件窗口里的 `assistant/message/attempt` 事件才有持久化的思考流；更早、已滚出窗口的内容不在本面板展示（以官方 Think 行为准）。
- 翻译按分段发送；同一段在流式增长时会重新请求（服务侧有缓存），可能在长文本时产生多次付费请求（若选用 DeepSeek 付费引擎）。
- 中文为固定目标语言；要改目标语言请改 `client.js` 的 `TARGET_LANGUAGE`。
- 若官方 cot-translation 服务不可用，面板退化为显示原文（仍满足实时/可折叠需求）。
