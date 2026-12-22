# Reasoning Lens（思考流）

A right-sidebar tab for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) that displays the model's reasoning stream: grouped by turn, collapsible, auto-translated, with a statistics overview.

中文：在 DSH 右栏新增一个「思考流」标签页，按轮分组展示模型思考正文，实时更新、可折叠、自动翻译，并带统计总览。

## Features

- **Live reasoning stream** — reads reasoning from the DSH chat snapshot; updates as the model writes.
- **Two-level folding** — turns and steps; only the latest turn is expanded by default.
- **Tool-call rows** — tool calls appear inline within a turn, aligned with reasoning steps.
- **Auto translation** — reasoning is translated to Chinese with a toggle back to the original; falls back to the original text when the translation service is unavailable.
- **Incremental translation index (Host half)** — when the official translator is installed, the bundled Host entry wraps its session storage at runtime with a per-session in-memory index. Cache lookups only read newly appended session log events instead of rescanning the whole session every time. No upstream files are modified; a DSH restart is required to load this half.
- **Overview chart** — a collapsible bar chart of reasoning count per turn, with 6 color themes and adjustable height.
- **Font presets** — system font stacks, size and line-height controls (no bundled font files).
- **Auto-follow scrolling** with a back-to-bottom button; optional lightweight Markdown rendering.
- **Crash-safe** — render errors are shown as text instead of blanking the tab.

## Requirements

- DSH `^0.3.0-rc.4` or compatible.
- Optional: the official `@deepseek-ai/dsh-experimental-cot-translation-bundle`, which provides the `cotTranslation` service. Without it the panel still shows the original reasoning text.

## Install

Install from the DSH plugin market index, or add this package as a DSH bundle. Enable the bundle in your profile, then open the **Reasoning** tab in the right sidebar.

## Usage

1. Open the right sidebar in any conversation.
2. Find **Reasoning Lens / 思考流** in the guide page or the tab bar and open it.
3. Reasoning text appears live. Use the header controls to switch between translated and original text, fold steps, change theme/font, or pin the overview.

## Local development

This is a Client + Host bundle shipped as one package:

- `client.js` — Client plugin (UI, translation, overview), registered via `window.__ModuleLoader__`.
- `index.js` — Host entry. When the official `translator` service is available, it wraps that instance's `storage.lookup` at runtime with a per-session in-memory incremental index, so repeated cache lookups only read newly appended session log events. It never modifies upstream files or session logs; missing or incompatible translator storage falls back to the official implementation.

The bundle manifest is `cordis.patch.yml`; metadata lives in `locale/*.json`; the market detail page is `docs/DETAIL.md`.

- No build step and no new dependencies.
- After editing `client.js`, reload the DSH web view; after editing `index.js`, restart DSH (the Host half is loaded at process start).
- Syntax check: `node --check client.js` and `node --check index.js`.
- Host regression tests: `node --test tests/translator-incremental.test.mjs tests/translator-upstream-compat.test.mjs` from this directory. The compatibility test skips itself when the local official translator package is not installed.

Project layout:

| Path | Purpose |
|---|---|
| `client.js` | Client plugin implementation (UI, translation, overview) |
| `index.js` | Host entry: runtime incremental index for the official translator's session storage |
| `cordis.patch.yml` | Bundle patch |
| `package.json` | Manifest, `dsh.bundle` / `dsh.client` declarations |
| `locale/en.json`, `locale/zh.json` | Display metadata (title, description, detail page) |
| `docs/DETAIL.md` | Marketplace detail page |
| `icon.svg` | Plugin icon |
| `market/index.json`, `market/icons/` | Market index (hosted separately on GitHub Pages) |

## License

See [LICENSE](LICENSE).
