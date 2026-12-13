# AXIS IDE webview CSP matrix

Audit against design KD-6 / CSP matrix (Task 25 + Task 27). **Do not widen runtime CSP
without updating this doc** (and README).

HTML is host-generated. The chart shell is `src/editors/chart-html.ts` (`webview.cspSource`, never a hard-coded `vscode-resource:` / `https:`). The activity-bar desk is `src/host/desk.ts` (`renderDeskHtml`) and loads no extension resources. The start screen is `src/host/start-run.ts` (`renderStartHtml`): one nonce script, no extension resources.

Optional Pyodide widen is gated by **`axis.engine.allowPyodide`** (default **true**, Wave 1).
Runtime helper: `buildChartCspDirectives(cspSource, allowPyodide)` in
`src/editors/chart-html.ts`. Version lock: `LOCAL_PYODIDE_VERSION = '0.29.5'` in
`src/host/pyodide-profile.ts` (calculator / bars-in only — not stream-owning).
Pyodide **0.29.5 ships in this VSIX** under `vendor/pyodide/0.29.5/` (vendored at
package time by `scripts/vendor-pyodide.mjs`, pinned by size + SHA-256). The host
boots from that read-only copy; the jsDelivr fallback
(`https://cdn.jsdelivr.net/pyodide/v0.29.5/full/`) fills
`globalStorage/pyodide/0.29.5` only when the bundle is absent. `ready` is true
only after a `1+1` smoke **and** a pynescript Runtime smoke (trusted wheel via
micropip).

## Enforced (chart primary + AXIS desk + start screen + post preview) — default

| Directive | Chart (`axis.chart`) | Desk (`axis.desk`) | Start (`axis.start`) | Preview (`axis.post.openPreview` / `axis.post.openPreviewToSide`) |
| --- | --- | --- | --- | --- |
| `default-src` | `'none'` | `'none'` | `'none'` | `'none'` |
| `base-uri` | `'none'` | `'none'` | `'none'` | `'none'` |
| `form-action` | `'none'` | `'none'` | `'none'` | `'none'` |
| `script-src` | `${webview.cspSource}` | `'none'` | `'nonce-<random>'` | `'none'` |
| `style-src` | `${webview.cspSource} 'unsafe-inline'` | `'nonce-<random>'` | `'nonce-<random>'` | `'nonce-<random>'` |
| `img-src` | `${webview.cspSource} data: blob:` | `'none'` | `'none'` | `'none'` |
| `connect-src` | `'none'` | `'none'` | `'none'` | `'none'` |
| `font-src` | _(omitted)_ | _(omitted)_ | _(omitted)_ | `'none'` |
| `media-src` | _(omitted)_ | _(omitted)_ | _(omitted)_ | `'none'` |
| `object-src` | _(omitted)_ | _(omitted)_ | _(omitted)_ | `'none'` |
| `frame-src` | _(omitted)_ | _(omitted)_ | _(omitted)_ | `'none'` |
| `worker-src` | _(omitted)_ | _(omitted)_ | _(omitted)_ | `'none'` |
| Inline `<script>` | **Forbidden** (src= only) | **Forbidden** (no script at all) | **One** nonce script | **Forbidden** (no script at all) |

The desk's buttons are `command:` links from a fixed allowlist in `DESK_ACTIONS`. Snapshot text (symbol, script name, engine) is escaped and never becomes a command id. `enableScripts` is false. `enableCommandUris` is that allowlist, not `true`.

The start screen's script posts `{ type: 'choose', id }`, `{ type: 'back' }`, `{ type: 'dismiss' }`, or `{ type: 'ready' }` (a replay request sent once the document is live, so a view update sent during load is not lost). It also receives host→view `axis.start.view` JSON snapshots (`startViewMessage()` in `src/host/start-run.ts`) that it applies **in place** with `textContent` / `replaceChildren` only — never `innerHTML`; snapshot strings are display text, not HTML. Card ids are checked against `hosted`, `local`, and `editor`. Step changes announce through one `role="status" aria-live="polite"` region (`#start-live`, fed by `startAnnouncement()`); keyboard focus is moved deliberately (heading on entering setup, first card on back). A `postMessage` delivery that fails falls back to a full repaint. `enableScripts` is true. `enableCommandUris` stays off. `localResourceRoots` is empty.

The chart keeps `style-src 'unsafe-inline'` because the chart runtime sets element styles. Its stylesheet still loads via `asWebviewUri` from `dist/webview/chart/` under `localResourceRoots`. Lightweight Charts is bundled into the chart `main.js` (no CDN).

The desk and the start screen inline one `<style nonce>` block and do not use `'unsafe-inline'`. They load no extension files. The start screen is the only webview whose `script-src` is a nonce instead of `${webview.cspSource}`. Neither view sets `retainContextWhenHidden`. The extension repaints the document from host state when the view is shown again.

The post preview (`axis.post.openPreview` / `axis.post.openPreviewToSide`, `src/preview/preview-html.ts`) has no script at all — not even a nonce — and no images, fonts, media, objects or frames. It declares `font-src`, `media-src`, `object-src` and `frame-src` as `'none'` in addition to the shared directives. Its single `<style nonce>` carries the preview theme; the body is escaped at render time by `src/preview/render.ts` and the panel sets `enableScripts: false`, `enableCommandUris: false`, `localResourceRoots: []`, `retainContextWhenHidden: false`. The preview never fetches anything; `[image]` renders a placeholder figure with the (escaped) URL as text. Because the webview is script-free it persists no webview state, so a window reload cannot restore a preview's content; the panel (`src/preview/preview-panel.ts`) registers a `WebviewPanelSerializer` (activation event `onWebviewPanelSerializer:axis.post.preview`) whose only job is disposing the stale tab cleanly — after a reload the preview commands reopen it, whereas without a serializer VS Code shows a "lost state" error tab.

## vs AXIS PWA (`public/_headers`)

| Directive | PWA | IDE webviews (default) |
| --- | --- | --- |
| `default-src` | `'self'` | `'none'` |
| `script-src` | `'self'` + nonce + `wasm-unsafe-eval` + agent worker | `${webview.cspSource}` only |
| `style-src` | `'self' 'unsafe-inline'` | `${webview.cspSource} 'unsafe-inline'` |
| `img-src` | `'self' data: blob:` | `${webview.cspSource} data: blob:` |
| `connect-src` | `'self' https: wss:` + localhost | **`'none'`** — host proxies network |
| `worker-src` | `'self' blob:` | omitted until Pyodide flag on |
| COOP / COEP | same-origin / credentialless | N/A (VS Code iframe) |

**Default policy:** extension host owns `fetch` / WS (Pro `/run`, Worker `/run` endpoints, public Coinbase and Bybit candles). Webviews are paint / UI only. That keeps `connect-src`
'none'` and matches KD-6.

## Optional widen (`axis.engine.allowPyodide` — on by default)

When `axis.engine.allowPyodide` is **true**, the **chart** webview CSP only is
widened via `buildChartCspDirectives(..., true)` / `buildChartWebviewHtml({ allowPyodide: true })`:

| Directive | Value |
| --- | --- |
| `script-src` | `${webview.cspSource} 'wasm-unsafe-eval' https://cdn.jsdelivr.net` |
| `connect-src` | `${webview.cspSource} https://cdn.jsdelivr.net` |
| `worker-src` | `blob: ${webview.cspSource}` |

`connect-src ${webview.cspSource}` is what lets the chart worker read the
bundled `pyodide.asm.wasm` / `python_stdlib.zip` from the extension; the jsDelivr
entry stays for the no-bundle fallback. Chart HTML sets
`data-axis-pyodide-index` to the bundled webview URI (or the 0.29.5 jsDelivr
index when `vendor/pyodide/0.29.5/` is missing). Evaluation is **host-side**
(extension host boots Pyodide from the bundled copy, smokes `1+1`, then runs the
bars-in subset) so paint/POST stay untouched. The chart CSP is widened so the
blob worker *may* load the same files.

**Enable path checklist**

1. Setting default is **true** in `package.json` (Wave 1). Set false to skip the widen and force remote `/run`.
2. Host reads the flag when building chart HTML (`chart-editor` → `allowPyodide`).
3. Calculator profile is bars-in only (`src/host/pyodide-profile.ts`); do not treat
   Pyodide as stream-owning.
4. Pyodide 0.29.5 is vendored into the VSIX at `vendor/pyodide/0.29.5/` by
   `bun run vendor:pyodide` (`vscode:prepublish` runs it; files are pinned by
   size + SHA-256 in `scripts/pyodide-assets.json`). The directory is gitignored
   and never hand-edited. `pyodideRuntimeStatus.ready` is true only after Wasm
   smoke **and** a pynescript Runtime smoke (`callable(run_script)`), never from
   the flag alone. Trusted `hoox-pyne` + `antlr4` wheels live in `media/pyodide/`.
5. Update this matrix + README whenever the widen set changes.

## AXIS panes (`axis.strategy` / `axis.logs` / `axis.glyphs` / `axis.colors`) — since 2026-11-22

Four standalone webview views contributed by `src/views/run-panes.ts`, rendered by host-side
string builders in `src/host/run-panes.ts`. All four set `default-src 'none'`,
`base-uri 'none'`, `form-action 'none'`, `img-src 'none'`, `connect-src 'none'` and
`style-src 'nonce-<random>'` (one `<style nonce>` block; no `'unsafe-inline'`; glyph/color
swatches use generated `.sw-N` classes, never `style=` attributes).

| Directive | Strategy (`axis.strategy`, panel) | Logs (`axis.logs`, pane) | Glyphs (`axis.glyphs`, pane) | Colors (`axis.colors`, pane) |
| --- | --- | --- | --- | --- |
| `script-src` | `'none'` | `'none'` | `'nonce-<random>'` | `'nonce-<random>'` |
| `enableScripts` | `false` | `false` | `true` | `true` |
| `enableCommandUris` | `axis.strategy.copyCsv`, `axis.inspectTrade` | `axis.logs.clear` | none | none |
| Inline `<script>` | **None** | **None** | **one** nonce script (search filter + insert-at-cursor, clipboard fallback) | **one** nonce script (click-to-copy) |

Notes:

- Strategy and Logs are script-free. Their actions are `command:` links allowlisted via
  `enableCommandUris` (`command:axis.strategy.copyCsv`, `command:axis.inspectTrade?[barIndex]`,
  `command:axis.logs.clear`); nothing else may execute.
- Glyphs/Colors carry exactly one nonce'd inline script (filter / insert-at-cursor; Colors click-to-copy). The nonce is
  generated per paint from `randomBytes(16)` and sanitized by the shared `nonce()` helper.
- No pane loads extension resources, fonts, images or network — `localResourceRoots` is empty and
  `connect-src` is `'none'`. Color swatches are generated CSS classes; glyph cells are text.
- `retainContextWhenHidden` is not set; panes repaint from the host-side run-results store
  (`src/run/run-results.ts`) on resolve.
- `axis.inspectTrade?[barIndex]` decoding in the command handler has **not** been verified in a
  live VS Code session (no visual smoke run yet).

## Post language and preview (`post`, `axis.post.openPreview`)

There is no Post webview anymore: the sidebar Post view (`axis.post`) was removed. `.post` /
`.tvpost` files are a plain editor language (grammar, snippets, completions, hover, diagnostics —
no webviews, no CSP surface). Two commands open the same preview panel as before:
`axis.post.openPreview` (reveals in the active column) and `axis.post.openPreviewToSide`
(reveals beside the editor, `ViewColumn.Beside`). The panel keeps the CSP documented in the
preview row above: `default-src 'none'`, one nonced `<style>`, no scripts, no images, no network;
`[image]` stays a placeholder. The panel id is now `axis.post.preview` and the CSP is unchanged
from the previous `axis.previewPost` panel. The save flow (`axis.post.saveVersion`,
`axis.post.setStatus`, `axis.post.chooseLayout`) is host-side file I/O only; no webview is involved.
