# Changelog

All notable changes to **AXIS IDE** (`hoox-sh.axis-ide`) and the **AXIS Trading
Pack** (`hoox-sh.axis-pack`, formerly `hoox-sh.axis`). This repository was
extracted from the AXIS monorepo with its commit history preserved.

## [Unreleased]

- **Themes get the language-server chrome and qualifier scopes.** The shared **HOOX AXIS** / **HOOX AXIS Light** files now define the hover, suggest, peek, inlay-hint, ghost-text, action-list, separator, and quick-input keys the PYNE LSP UI uses, plus TextMate rules for the grammar's `storage.type.qualifier.series.pinescript` / `storage.type.qualifier.simple.pinescript` scopes (colors match the theme's semantic `series` / `simple`). The same files ship in PYNE Language Support (`hoox-sh.pyne`) — the two extensions now contribute one identical theme pair.

- **README gets the family presentation.** Header/footer parity with the sibling repos (axis, hoox, pynescript, pyne-ts): SPDX header comment, version line, the shared HOOX banner `brand/png/tagline-distributed-by-design-github-1280x640-br-split-dark.png` (byte-identical copy; referenced via this repo's raw GitHub URL like every other README image, so the Marketplace renders it and the VSIX stays lean), the fixed-order badge row (HOOX · PYNE · AXIS · CI · version · VS Code · Bun · tests 1,539 · coverage 100% · AGPL-3.0-only), links line, role sentence, and the shared `## Ecosystem` / `## License` footer. Body copy is unchanged apart from adding ™ to the one bare “Pine Script” in the themes paragraph. GitHub description/topics follow package.json (TM/R marks kept) — see the repo metadata change.

- **Activation is measured.** `activate()` now emits `performance.mark`/`measure` (`axis:activate`) for the Extension Host profiler and logs the duration to the AXIS Run output ("AXIS IDE activated (lightweight core 0.5.1) in 12ms."). The Electron activation test asserts the measure exists. The Pyodide calculator was re-verified as already lazy — it closes over injected loaders at construction and boots Wasm only on the first run, never at activation — so no code change was needed there.
- **Pick Data from a focused chart is Electron-covered at the resolution seam.** VS Code 1.102's quick-input widget is not drivable through `vscode.commands` from a test (the accept commands resolve but never submit headlessly), so the Pick Data wizard itself cannot be walked from Electron. A new test instead locks the branch that previously fell through to "no Pine editor" / defaults-only: with a real focused `axis.chart` tab (custom editor, so `activeTextEditor` is undefined), it extracts the chart URI from `tabGroups` exactly as the command does and asserts `resolvePickDataTarget` classifies it as the chart target pointing at that chart document. The prompt → persist → apply chain remains covered by the 100%-covered pure helpers (`planDataPickPersist`, `applyDataPickToDoc`) and the focused-chart run/compare Electron tests. Closes the UX plan §5.5 item as far as VS Code's test API allows.
- **Post diagnostics shut down cleanly.** Pending diagnostic debounce timers (250 ms) are now flushed when the extension deactivates — first in `context.subscriptions` — so a timer firing inside the shutdown window can no longer touch the disposed diagnostic collection.
- **Post language features work in remote workspaces.** The `post` provider selector now names `vscode-remote` alongside `file` and `untitled` (`POST_LANGUAGE_SELECTOR` in `src/post/post-language.ts`): the extension runs on the remote host via `extensionKind: workspace`, where open files carry the `vscode-remote` scheme — previously remote posts kept highlighting and snippets (scheme-independent) but silently lost tag completions, hover docs, and diagnostics. The Electron post-language test asserts the scheme coverage; diff editors (`git` scheme) stay excluded as read-only.
- **Post preview tabs close cleanly after a window reload.** The script-free preview persists no webview state, so its content cannot be restored — but the panel now registers a `WebviewPanelSerializer` (new `onWebviewPanelSerializer:axis.post.preview` activation event; CSP unchanged, still no script) that disposes the stale tab instead of letting VS Code show a "lost state" error page; the preview commands reopen it. The no-source hint now names the full previewable set (.post / .tvpost / .txt / .md).
- **Leaner VSIX.** Doc-only screenshots no longer ship in the package — the README embeds them from the GitHub repo, so the Marketplace renders them from there. The VSIX drops from 9.87 MB / 68 files to 7.51 MB / 51 files. Runtime media (extension icon, activity/panel icons, quickpick icons, builtins catalog, walkthrough pages, agent knowledge pack, Pyodide wheels, vendored backend wheel) is unchanged, and the unreferenced `media/axis-panes.svg` left over from the removed AXIS Panes container is deleted.
- **Lint hygiene: dead code removed, safe lint class cleared.** All 11 dead-code findings are gone (unused imports/variables/params — including the never-called `readSidecarStatus` post helper, a dead `makeProfile` test helper, a dead `clearDrawingHoverTimers` in the chart webview, and `chart-editor`'s unused `notifyChart` import / `sessionForDocument` context param), and the safe biome classes are fixed: `Object.hasOwn` replaces `hasOwnProperty.call` (host `lib` bumps to ES2022 for the type), optional chains replace `x && x.trim()` guards, `import type` for type-only imports, `Math.max` for clamp ternaries, `const`/template-literal fixes. 149 warnings → 101; the remainder are the deliberately kept `noNonNullAssertion` (81), CSS `!important`/specificity and template-curly-string styles. No behavior change; gates stay green (1539 unit tests, pure-host and protocol coverage still 100%).

- **Dead venue ids fixed.** `fixtures/sample.axis.json`, `fixtures/pyodide-strategy.axis.json`, `examples/sma.axis.json`, `examples/strategy.axis.json` now say `exchange: "bybit"` (USDT pairs; product default) with matching `source`, instead of `binance`.

- **Electron tests run on VS Code 1.102.0.** The test harness now calls `downloadAndUnzipVSCode('1.102.0')` so the PYNE 0.6.1 VSIX (`engines ^1.102.0`) installs; `engines.vscode` stays `^1.95.0` for users.

- **P2 polish: Copilot clamp, mode-aware engine status, honest error copy, settings order, and contrast/focus fixes.** `axis_set_config` now clamps `historyBars` to the contributed 1..20000 maximum (`clampLmHistoryBars` in `src/host/lm-tools.ts`, exercised through the `src/lm/register.ts` invoke path) so a 999999 request applies 20000 instead of an out-of-schema value; the lower bound still refuses. `axis.engine.status` copy is mode-aware — hosted endpoint for `server`, in-editor Pyodide for `pyodide`, local sidecar state for `local`, and the path that would run for `auto` — instead of always saying “local engine stopped” (`engineStatusMessage()` in `src/host/engine-status.ts`, unit-tested). The chart `HISTORY_FETCH` chip uses the new pure `hostErrorHint()` helper (`webview/chart/src/host-error.ts`) and no longer tells users to pick Coinbase/Bybit; the hint is “Bars unavailable — check the connection, or use Sample candles.” The six core settings (`axis.engine.mode`, `axis.chart.useMockBars`, `axis.chart.location`, `axis.chart.openBeside`, `axis.run.onSave`, `axis.statusbar.enabled`) now carry Settings-UI `order` + `tags`, with the Electron inventory test asserting unique orders and non-empty tags. Accessibility: the empty-chart hint uses the readable `--axis-text` foreground (was ~2.9:1 `--axis-dim`) with a forced-colors `CanvasText`/`GrayText` fallback, the start panel's border fallback rises to alpha 0.7, its programmatic heading focus now shows a visible ring instead of `outline: none`, and card `min-height` drops from 268px to 200px.

- **Chart opens beside the script; runs keep editor focus.** `axis.openChart` now opens a new chart in `ViewColumn.Beside` (new setting **`axis.chart.openBeside`**, default `true`) so the script and the chart stay visible together. Reopening an existing chart always reuses its column; same-group charts still take focus so the paint is visible. A normal **Run Script** now preserves editor focus when the chart is beside it (typing and Ctrl+Enter stay in the script), while silent / LM runs keep the previous layout. Reusing an already-open chart no longer reveals or focuses it at all — the run paints through the chart bus — so repeated runs cannot move keyboard focus. `openChartColumn()` is the pure decision helper; Electron tests assert two columns after Open Chart and that Run does not steal focus.
- **Readable tmp chart names, with legacy fallback.** New tmp charts live at `<tmp>/axis-charts/<hash>/<stem>.axis.json`, so the tab reads `orb.axis.json` instead of `orb-b8ee2269df.axis.json` (a custom editor tab label cannot be overridden through `webviewPanel.title` in VS Code 1.95). Charts created before this change still resolve through `resolveChartPathForPine()` (new path first, legacy `<stem>-<hash>.axis.json` when it already exists), so no drawings are orphaned. `planChartOpen()` accepts a pre-resolved `chartPath`; the LM `axis_open_chart` path uses the same resolver.
- **First hosted run asks for consent.** A server-mode run now asks once per remote host (`Send this script to pynescript.online?` → **Send and run** / **Choose engine** / **Cancel**) before the source leaves the machine. Consent is stored per host in `globalState` (`axis.engine.consentHost`), never a setting, so a workspace cannot pre-approve an upload. Picking **Hosted** in **AXIS: Choose How to Run** records the consent; **Compare Engines** uses the same gate; save hot reload (`interactive: false`) skips with an output-channel note instead of prompting. Pure policy + prompt mapping live in `src/host/consent.ts` and are unit-tested.
- **Empty-chart hint.** A fresh chart now shows a short, pointer-transparent “No plots yet — run a script with Ctrl+Enter” note over the stage. It hides as soon as the chart has plots, engine drawings, a strategy report, divergence markers, a run in flight, or a host error. `emptyHintState()` is the pure decision helper (`webview/chart/src/empty.ts`) and is unit-tested; the CSP is unchanged.
- **Small P1 polish.** `axis.telemetry.offline` now says it is reserved (AXIS sends no product telemetry) instead of implying a working switch; the Post language icon gains a dark-stroke light-theme variant (`media/icons/post-light.svg`); and the start panel focuses the first card (`Hosted`) so the pick screen is keyboard-reachable without tabbing.
- **Post language actually registers.** VS Code 1.95 rejects the string `icon` in `contributes.languages`, so `.post` / `.tvpost` files opened as `plaintext` and the tag completions, hover, diagnostics, and every `editorLangId == post` menu/keybinding never fired. The language icon is now the required `{ light, dark }` object, the completion/hover selector names the `file` and `untitled` schemes explicitly (no “document selector without scheme” warning), and a new Electron test opens a real `.post` file and asserts `languageId === 'post'` instead of only reading the manifest.
- **Run and Pick Data work from a focused chart.** A custom editor has no `activeTextEditor`, so Ctrl+Enter in the chart and the desk **Pick Data** action previously fell through to “no Pine editor” / defaults-only. `axis.runScript` now resolves the active `axis.chart` tab, runs that chart's coupled script against its own bars, and Ctrl+Enter is bound for `activeCustomEditorId == axis.chart` (Run and Stop). **Pick Data** updates the focused chart document instead of only writing defaults. The desk **Pick Data** path keeps its previous behavior when a Pine editor is focused.
- **Local engine install is cancellable.** `AXIS: Install Local Engine` now uses a cancellable progress notification. The token aborts an `AbortController` threaded through `provisionLocalEngine`, `ensureStandalonePython`, the spawned pip/venv/tar commands (SIGTERM, then SIGKILL after 2 s), the runtime download (fetch signal), hashing, and extraction. A cancel before the setting write leaves `axis.engine.mode` unchanged and reports “install cancelled. Local mode was not selected.” The start-panel setup path shares the plumbing but has no cancel control of its own. Unit tests cover aborts at every provisioning stage.
- **Coinbase + 4h is caught before the chart fails.** Pick Data still asks for the timeframe before the source, but after the source pick `timeframeSupportedByExchange()` detects the unsupported pair and offers **Use 1h** / **Switch to Bybit** / **Cancel**. Cancel writes nothing; every other source keeps 4h. The helper is unit-tested.
- **Compare Engines and Open Chart also work from a focused chart.** `compareEnginesCore` resolves the active chart's coupled Pine source and chart document (chart-bound comparison; `RUN_NO_CHART_SCRIPT_MESSAGE` when the chart has no readable source), and `axis.openChart` on a focused chart reveals that chart instead of returning the no-Pine error. The Run/Pick Data fallback already did this.
- **Deactivation no longer logs an unhandled rejection.** `setRunRunning` now settles the `setContext` promise; when the command service is already gone during `deactivate`, the rejection is swallowed instead of surfacing as `Canceled: Canceled` in the extension-host log.
- **Start cards and walkthrough polish.** The start cards no longer put a `<ul>` inside a `<button>` (facts are spans with list roles, same visual result), and walkthrough steps 1–2 now complete on `axis.openWalkthroughFixture` / `axis.runScript` instead of staying open.
- **Start panel announces setup progress in place.** Setup steps no longer repaint the whole webview document on every change: after the first paint the host posts `axis.start.view` snapshots (`startViewMessage()` in `src/host/start-run.ts`) and the single nonce'd script applies them with `textContent` / `replaceChildren` only — heading, banner, step list, and a polite `role="status"` live region (`startAnnouncement()`: the failed step first, then the active step, then the last finish). A `ready` post from the document replays the current view so an update sent during load cannot be lost, keyboard focus survives step changes (the heading takes focus entering setup; the first card regains it on back), and a failed `postMessage` delivery falls back to a full repaint. `enableScripts` stays true with one nonce script, `enableCommandUris` stays off, `localResourceRoots` stay empty, and `docs/csp-matrix.md` documents the new message contract. The start-panel a11y polish named in the P2 entry above (border fallback alpha 0.7, visible focus ring on the programmatic heading, 200 px cards) ships here.
- **README install command** uses the `axis-ide-*.vsix` glob instead of a stale `0.4.0` file name.
- **UX audit and optimization plan.** New `docs/plans/ux-optimization-plan-2026-12-01.md` records the verified gate/test state, the fixes landed (post language, chart focus, consent/placement, empty hint, Coinbase 4h), and the remaining prioritized steps (cancellable local install, start-panel in-place progress announcements). Docs only.

- **Save hot-reloads the coupled chart.** Saving a Pine/PYNE file now finds the open chart coupled to it (by `sourceFile`, `scripts[].uri`, or the canonical `axis.chart.location` path), re-runs the saved buffer against that chart's bars/seriesKey, and hot-paints the result without Ctrl+Enter. Saves are debounced 300 ms; Save All queues one run per saved Pine file, sequentially. Runs are chart-bound (no sibling chart is created), keep editor focus, and report failures only on the chart chip/output channel. Blank scripts are skipped (the existing no-script state), unrelated files are ignored, and chart documents refresh the desk after save. New setting **`axis.run.onSave`** (default `true`) disables the behavior; the script still goes to the selected engine (hosted by default).
- **Glyphs pane inserts at the editor cursor.** Clicking a glyph or plotshape cell now posts `{ type: 'glyph.insert', text, label }` to the host instead of copying immediately. The host replaces every selection in the visible active editor, moves the cursors after the inserted text, and keeps focus in the Glyphs pane so multiple glyphs can be clicked in a row. When there is no writable visible editor (chart/terminal focused, read-only editor, no editor), it falls back to clipboard copy. The pane status reports **Inserted** or **Copied**; the one nonce'd script and pane CSP are unchanged.
- **Chart and sidebar hot-path review.** The chart host no longer rebuilds the full session (mock bars + Pine input parsing + script read) on every webview message: sessions are built only for `webview.ready` / `chart.requestReload`, viewport messages reuse a cached bar count, and an open chart's desk state is read from the in-memory chart document instead of disk. The chart webview now skips full candle/overlay/chrome repaints for status-only messages (`host.run.status`, `host.error`, `chart.debugCursor`), defers hidden legend/layers/data-window rebuilds until they open, and validates inputs only while the modal is open. The desk view defers rendering while hidden, caches Pro-key presence with `SecretStorage.onDidChange` invalidation, and swaps **Run Script** for a promoted **Stop** while a run is in flight (matching Ctrl+Enter). No protocol or CSP changes.
- **Post preview is per-document (Markdown-preview parity) and Create Post can no longer open a preview of the wrong source.** The preview panel manager now keeps **one panel per source document** instead of one window-wide panel that rebound to “whatever editor was active.” Opening preview for another post opens a second preview; reopening the same post reuses its panel. Commands resolve the target document *before* revealing the webview, and **Create Post (Preview)** passes the untitled document explicitly, so focus changes during reveal cannot retarget the preview. Panel titles now use `Preview <file name>` (`Preview Post` when unnamed), `Ctrl+Shift+V` / `Ctrl+K V` open the preview in the current column / to the side (matching Markdown), closing the source keeps the last rendered snapshot instead of replacing it with a “Source closed” error, and the empty-state hint names the current command (`AXIS: Open Post Preview`). Spec §6/§7 updated.
- **Run reveals the chart; blank Pine is a clear no-op.** Normal **Run Script** now reveals/focuses the chart tab so the paint is visible without a separate window. A chart already open in another editor group keeps that group (an existing source/chart split survives); a new chart opens in the source's active group. Silent and Copilot runs keep the current layout and editor focus. Running an empty `.pine`/`.pyne` buffer no longer looks like “no Pine editor”: it shows **“The active Pine Script™ file is empty. Add code, then run again.”**, creates no chart, and **Compare Engines** applies the same blank-script guard. `src/run/script-source.ts` gains the pure `classifyMissingRunScript` helper (unit-tested).
- **Post spec §11 follow-ups.** Four items from `docs/post-language-spec.md` §11 are implemented and the spec is synced: (1) `[list]` with any attribute value other than exactly `1` now yields a dedicated `invalid-list-value` warning instead of `unknown-tag` (surfaced as an editor diagnostic, warning severity; `[list]`/`[list=1]` stay clean, `[url=]` behavior unchanged); (2) completions offer `list1` (ordered-list shorthand mirroring the `list1` snippet — inserts `list=1]…[/list]` with a `[*]` item, never in closing context); (3) the Post preview refreshes when the bound file changes on disk, via a `FileSystemWatcher` on the file's directory (only `file`-scheme bindings; shares the 250 ms debounce; a watcher event can land one frame ahead of the editor's auto-revert, so a stale frame may paint until the revert re-triggers the refresh — documented in the spec); (4) `axis.post.saveVersion` on an untitled `post` document now prompts for a slug, prefilled from the first non-empty line with markdown heading markers stripped, validated inline against the safe-slug rule `^[a-z0-9]+(-[a-z0-9]+)*$` (≤ 80 chars), and writes only the versioned artifacts — the untitled buffer stays open and is not rewritten (open decision point documented for review). Spec §4/§5/§6/§7/§8/§11 updated to match the code; the untitled-saveVersion paragraph and watcher behavior are documented in §8/§11.
- **Post language spec.** New `docs/post-language-spec.md`: normative description of the `post` language as implemented — file identity, lexical grammar (caps, case-insensitivity, no escapes/entities, raw `[pine]`), the full tag reference table, diagnostics severities, completions/hover/snippets/commands, preview architecture and CSP, versioned save flow, and the in-extension-vs-LSP decision record (stays in-extension; extraction path documented) with open items. Docs only; verified against the code, no behavior change.
- **Glyphs pane: catalog expansion + denser visual design.** `src/pine/glyphs.ts` grows from 124 to 279 entries (+155): new `greek` (25 lowercase + 8 capitals), `scripts` (superscripts, subscripts, vulgar fractions) and `symbols` (misc) categories; extended `arrows` (diagonals, doubles, hooks, swaps), `box` (arcs, heavy lines), `shapes` (white/small triangles, bullseye, half moons), `checks` (ballot X family), `stars` (dingbat starbursts), `finance` (world currencies), `insert` (dashes, quotes, primes, daggers, ™), `math` (logic, sets, calculus operators), and `emoji` (money/chart). All ids and chars unique; every hex re-verified against the code point by unit test. Glyphs pane CSS tightened: 15px glyphs (was 18px), 10px names / 9px hex, 44px cell min-height (was 64px; still ≥24px hit target), 72px grid tracks (was 96px), 3px gaps, 4px radii throughout the pane, 24px search/category controls. Colors pane untouched; focus-visible rings and forced-colors handling preserved. MWG `accessibility` + `color` guides applied (focus-visible ≥3:1, ≥24px targets, contrast).
- **Worker-key UI entry point removed; Create Post (Preview) added.** The Worker key is no longer offered anywhere in the UI: the `axis.secrets.setWorkerKey` Command Palette entry, the desk sidebar “Worker Key” action, and the status-bar popup item are all gone. The command itself stays registered (with its `onCommand` activation event) for programmatic / LM-tool callers, the secret itself is untouched, and the Pro key path is unchanged. New desk sidebar **Post** group with **Create Post (Preview)** (`axis.post.create`, palette too): opens an untitled `post` document seeded from `src/post/starter.ts` (title line, a `[pine]` raw hint block, one live `[b]` and one `[quote]`, verified to parse with zero error diagnostics) and opens the Post preview to the side. Untitled `post` documents have no `.post` file name, so `resolvePreviewSource` now also routes on the editor language id (`post`) — a non-empty selection still wins, other untitled documents stay in the empty state. `src/post/create.ts` is VS Code glue (excluded from the pure-host coverage floor, like `post-commands.ts`); the pure logic stays in `src/preview/preview-source.ts` and `src/post/diagnostics.ts`, both unit-tested.
- **Post TextMate grammar is engine-verified.** `syntaxes/post.tmLanguage.json` is now exercised by a real TextMate engine in unit tests (`syntaxes/post.grammar.test.ts`, run under `bun test --isolate` via `test:unit`): it loads the grammar through `vscode-textmate` + `vscode-oniguruma` (dev-only dependencies; nothing new ships in the VSIX) and asserts scope names for `[b]`/`[i]`/`[s]` emphasis, `[url=]`/`[list=1]` attribute values (including quoted values), `[list]`/`[*]`, `[quote]`, `[image]`, `[pine]` raw blocks (inner tags stay raw), named/decimal/hex and unknown entities (`&bogus;`), tag case-insensitivity, nested inline formatting, unterminated tags, and the `[img]`/`[bogus]` non-tags. Grammar fixes shipped with the test: `[pine]` begin/end now match case-insensitively, and open vs. close tags are separate patterns so the closing `/` keeps tag-punctuation scope while the name gets `entity.name.tag.post` (stray `[/pine]` outside a block now highlights as a close tag). Residual limits: no semantic tokens, no cross-file intelligence, and entity names are not validated (any `&name;` is scoped as an entity, matching the parser's non-decoding stance). Not covered: live VS Code editor rendering.

- **Add Type Declarations.** New `axis.addTypeDeclarations` command rewrites the active Pine script in place, inserting missing type1 (`series` / `simple` / `const`) and type2 (`int` / `float` / `bool` / `string` / `color` / drawing types) qualifiers on untyped `name = expr` bindings — the same pass the AXIS PWA ships. Surfaced in the Pine editor context menu, the editor title bar (`$(symbol-type-parameter)`), and the Command Palette, all gated to Pine files. Lines inside comments and multi-line strings are skipped, `:=` reassignments and already-typed declarations are untouched, and `import *` / `export` / control-flow / function-definition lines are left alone. Indented code inside `if`/`for` blocks is still processed (those are real assignments). When the last `chart.full` carries named engine series, those names feed the pass as `series float` hints. Edits apply as one `WorkspaceEdit` (one range per changed line) and the cursor is mapped through the insertion. Ported from the PWA's `pine-declare-types` (AGPL-3.0-only, same org); the PWA's CodeMirror stream tokenizer was **not** vendored — the line-state scanner (block comments, single-/triple-quoted strings) is a minimal reimplementation. Known limits inherited from the PWA: a trailing `//`/`/* … */` comment after an RHS defeats type inference for that line (the line is left untouched), and `str.format()` infers `float` (PWA quirk kept for parity). Note the PWA gates this action behind "run once first"; the IDE command always runs and simply reports when nothing is missing.

- **Library imports on Run.** A Pine `import namespace/name/version` (optional `as` alias) is read from the script before the engine call. When every import resolves from `axis.libraries.path`, that file or folder is used and no dialog opens. Otherwise a quick pick titled "This script imports libraries" lists each import (a saved path that missed one is marked "not found") plus **Choose a file or folder…**, which opens the native dialog with label **Use for imports**. Cancel writes nothing and stops the run. A file is accepted only for a single import (`.pine`, `.pyne`, `.pinescript`). A folder resolves `namespace/name/version`, then `namespace/name`, then `name`. Sources go out as `libraries` on hosted and local `POST /run`. The in-editor runtime forwards a non-empty list to the existing `run_script` libraries argument and does not change the vendored wheel. The `UNKNOWN_FIELDS` retry still drops only `timeframe`.
- **Post is a first-class language; the Post sidebar is gone.** The activity-bar Post view (`axis.post`) and its webview are removed, and `.post` / `.tvpost` files are now a real language: TextMate grammar and language configuration (`syntaxes/post.tmLanguage.json`, `language-configuration.json`), snippets (`snippets/post.json`), tag completions, hover docs, and diagnostics for the BBCode subset (`[b] [i] [s] [url=] [pine] [list] [list=1] [*] [quote] [image]`) driven by the same parser the preview uses (`src/post/`; diagnostics never disagree with the preview, and `[pine]` raw blocks are skipped). Ctrl+S saves a `.post` file like any other text file — the old save gate is gone. The preview commands are now **AXIS: Open Post Preview** (`axis.post.openPreview`, reveals in the active column) and **AXIS: Open Post Preview to the Side** (`axis.post.openPreviewToSide`, `ViewColumn.Beside`), Markdown-preview style; both replace `axis.previewPost` and open the same offline, read-only BBCode panel (no scripts, `default-src 'none'`, active-selection or whole-file preview of `.post`/`.tvpost`/`.txt`/`.md`). Versioned saves are unchanged and host-side only: **AXIS: Save Post Version** (`axis.post.saveVersion`) writes the next `v<N>` as `draft`, **AXIS: Set Post Status** (`axis.post.setStatus`) writes the status sidecar (`draft`/`review`/`published`/`archived`), and **AXIS: Choose Post Save Layout** (`axis.post.chooseLayout`) picks where they land. The `axis.post.layout` setting stays (`root` | `media` | `post` | `per-post`) and now governs only those three commands. The old sidebar's image attachment is dropped — reference images with `[image]https://…[/image]` (placeholder in preview, never fetched). The desk Panes list and the desk contributed commands no longer show Post. Save layouts, versions, and statuses behave exactly as before (version integers from 1, status never in the file name, `per-post` also writes `posts/<slug>/status.json`, cancel writes nothing).
- **Glyphs, Colors, and Logs join the bottom AXIS panel.** Those three views move out of the activity-bar container `axisPanes` into `axisPanel`, as tabs beside Strategy Report. Tab order is Strategy Report, Logs, Glyphs, Colors (`axis.strategy`, `axis.logs`, `axis.glyphs`, `axis.colors`). `viewsContainers.activitybar` no longer contributes `axisPanes`, so the AXIS Panes icon is gone. The desk container `axis` (Chart) stays. Show, copy-CSV, and clear-logs commands are unchanged, and the views are not folded back into the chart webview.
- **Pick Data without a script.** **AXIS: Pick Data** no longer needs an open Pine script or `*.axis.json`. The same prompts save the pick as the default (`axis.chart.symbol`, `axis.chart.interval`, `axis.chart.barsPath`, plus Sample or Coinbase/Bybit on the existing settings). The next new chart copies symbol, timeframe, bars path, and exchange. An open chart is still updated and other chart files are not. Cancel writes nothing.
- **Copilot P1 local spawn allowlist + LM invoke tests.** `axis_set_config` may set `axis.engine.local.command` / `local.python` / `local.package` only to the package.json defaults (`pyne-backend` / `python3` / `hoox-pyne-backend`). Non-default values (`/tmp/x`, `bash`, absolute python, extra args) are refused with a Settings error and never patched — Copilot auto-approve cannot spawn them (LLM06). Settings UI and `axis.engine.setup` are unchanged. Invoke-path unit tests drive `src/lm/register.ts` (`OK_LM_INVOKE_PATH_2026_11_22`).
- **Copilot P0 lock + CSV confirm.** Electron `src/test/extension.test.ts` contribute lock matches current chrome (desk + `axisPanes` + `axisPanel`) and again asserts the 13 `languageModelTools` names (including `axis_compare_engines` / `axis_inspect_trade`), field-level equality with `LM_TOOL_CONTRIBUTES`, and absence of `mcpServerDefinitionProviders` / chatParticipants / languageModelToolSets. `axis_open_chart.modelDescription` copy drift (`axis.chart.location`) is closed. Copilot `axis_pick_data` no longer applies an absolute / out-of-workspace `.csv` silently — `prepareInvocation` confirms; workspace-relative paths stay silent. `DESIGN.md` no longer says Copilot was removed.
- **Auto-rerun on Apply inputs + chart loading overlay.** Applying inputs in the chart inputs modal now reruns the chart's script automatically instead of only persisting the values. The rerun is bound to the chart document: an explicit chart script source (`chartScriptCandidate` in `src/editors/chart-editor.ts`, resolved by the new `chooseRunScript` in `src/run/script-source.ts` — explicit beats the focused editor and is never shadowed by it), bars and `seriesKey` taken from this chart's serialized document (not a sibling file), and `showErrors: true` so apply-time failures surface (new `RUN_NO_CHART_SCRIPT_MESSAGE` when the chart has no readable script). Direct Run is unchanged. The chart webview gains a loading overlay (`#chart-loading`, `role="status"` + `aria-live="polite"`, decision logic in `webview/chart/src/loading.ts`): the HOOX mark over the chart stage with a short status label (`Loading chart` / `Running script`) while bars load or a run is in flight; pointer-transparent, hidden when idle. The mark flickers with a stepped opacity animation only under `prefers-reduced-motion: no-preference` (WCAG 2.3.1, below the 3-flashes-per-second threshold); forced-colors gets a `CanvasText` fallback. The desk sidebar's HOOX mark flickers the same way while a run is in flight (`data-run="running"`, fed by `setRunRunning`); the status bar cannot animate (status-bar items are static `iconPath`s), so it keeps its static mark. No CSP change — the overlay ships inside the existing allowlisted chart bundle; see `docs/csp-matrix.md` (unchanged). MWG `motion` + `spinner` guides applied (located via search: busy-state `role=status`, motion gated behind no-preference, opacity-only animation).
- **Panes relocated out of the chart (supersedes the tabbed bottom pane below).** The chart webview no longer has a bottom pane. Four standalone views now carry the content: **AXIS Strategy** (`axis.strategy`, webview in the new **AXIS** panel container `axisPanel`, next to the terminal; script-free, `script-src 'none'`), **AXIS Logs** (`axis.logs`), **AXIS Glyphs** (`axis.glyphs`) and **AXIS Colors** (`axis.colors`) — the latter three in a new **AXIS Panes** activity-bar container (`axisPanes`). Glyphs/Colors ship one nonce'd inline script each (search filter + click-to-copy); Strategy/Logs are script-free and act via allowlisted `command:` URIs (`axis.strategy.copyCsv`, `axis.inspectTrade?[barIndex]`, `axis.logs.clear`). All four render from a shared host-side run-results store (`src/run/run-results.ts`, fed by `chart.full` via the chart bus; retained per `seriesKey`, logs capped at 200 lines) and repaint on resolve. New commands `axis.strategy.show|copyCsv`, `axis.logs.show|clear`, `axis.glyphs.show`, `axis.colors.show` (palette + HOOX status-bar popup: Logs / Colors / Glyphs / Strategy Results), plus `view/title` buttons on the Logs/Strategy views. The HOOX desk gains a **Panes** group with the same four actions. The chart toolbar's strategy toggle and all `chart-strategy-*`/`chart-logs-*`/`chart-glyphs-*` markup, CSS, and tab logic are removed (`chart.full` is unchanged on the wire). Known limits: the views cannot default to the secondary side bar (not a stable contribution point on the declared engine `^1.95.0`; users can drag any pane there via Move View), and `command:axis.inspectTrade?[barIndex]` argument decoding is unverified in a live VS Code session. MWG: accessibility guidance applied to the new pane markup (focus-visible rings, aria-live status lines, role=status/group, labelled search, caption-scoped trades table).
- **Tabbed bottom pane: Strategy / Logs / Glyphs.** *(Removed in the entry above: the bottom pane is gone; the views live on as standalone panes.)* The chart's bottom panel is now a `role=tablist` with three tabs (Strategy keeps every existing `chart-strategy-*` id; the toolbar toggle is always available). Keyboard: ArrowLeft/ArrowRight/Home/End move selection with focus (selection follows focus), roving `tabindex`, `aria-selected` + underline indicator, hidden panels stay out of the a11y tree. New **Logs** tab renders engine `log.*` output forwarded from `chart.full` (`logs?: RunLogLine[]`, additive optional; `RunLogLine = { level, message, bar?, time? }`; `normalizeRunLogs` caps 200 lines / 500 chars; absent key keeps prior lines, `logs: []` clears them; bar/time render only when the engine sends them). Logs badge shows the total line count; Clear empties the list. New **Glyphs** tab is a searchable, category-filtered Pine glyph/symbol/emoji reference (ported from the AXIS PWA catalog plus fixed-width/special spaces U+202F/U+205F/U+200A/U+200B/U+200C/U+200D/U+2060/U+FEFF/U+2028/U+2029) with click-to-copy, plus a Pine named-color reference (`src/pine/colors.ts`, pynescript `_NAMED_COLORS` values — deliberately not the PWA CSS hexes) that copies `color.<name>` on click. New `src/pine/glyphs.ts` reference module; webview imports both via relative path (no new alias, no new dependency, no CSP change). Logs only arrive on successful runs (error runs return before `chart.full` and carry no logs — reported, not worked around). Coverage gate unchanged at 100% (pure-host 7760/7760 lines, protocol 628/628). MWG `tabs` guide applied (tablist/tab/tabpanel, selection-follows-focus, aria-selected + `::after` underline without layout shift); `focusgroup` deliberately not used (would need the unsupported `focusgroup` attribute polyfill story).

- **Pine input parity (P1).** `input.timeframe` renders a select fed by the host's timeframe list (current chart timeframe first); `input.enum` dropdowns show declared titles with an 'enum titles unavailable' fallback instead of raw identifiers; a `confirm = true` input now gates the run — webview Apply flow swaps to a Confirm step, direct Run shows a modal listing effective values and cancels the run on dismiss.
- **`AXIS: Preview Post` (read-only, offline).** New commands `axis.post.openPreview` and `axis.post.openPreviewToSide` (renamed from `axis.previewPost` when the Post sidebar became a language) open a TradingView-style preview of the active selection or `.post`/`.tvpost`/`.txt`/`.md` document: BBCode parser (`src/preview/bbcode.ts`) limited to the spec-verified tags (`[b] [i] [s] [pine] [list] [list=1] [*] [quote] [url=] [image] $SYMBOL`) with warnings instead of throwing; unknown/unverified tags render as literal text; an allowlist renderer + sanitizer (`render.ts`, `url.ts`, https-only) builds static HTML with no scripts; an offline webview panel (`preview-panel.ts`, `enableScripts: false`, `default-src 'none'`, nonced `<style>` only) shows the result with a persistent "not affiliated with TradingView" label and warnings footer. No login, no network, no TradingView assets. Spec: `.oo/plans/post-publish-preview-2026-11-21.md` (MWG: accessibility, color, dark-mode).
- **Chart inputs: id-keyed apply contract end-to-end.** The inputs modal posts declaration ids (`chart.applyInputs`); the host re-validates them against the live script (`src/host/script-source.ts` + `src/run/apply-inputs.ts`), persists id-keyed overrides, and translates to the engine's title-keyed map — legacy title-keyed maps migrate on apply. The modal gains group sections and inline rows, per-type controls, tooltip and validation UI, and a duplicate-title badge; anonymous declarations are rejected by declaration validation instead of broadcasting one value to every blank title.

- **Desk sidebar copy and narrow-width polish.** Applied the 64-key desk copy deck: the empty state branches on `scriptName` (“Open Chart for this script. Bars: …”), the meta line drops the chart document’s `exchange`, the engine line states `(auto)`, the script line is labelled `Script · …`, the flow share rail reads `{bars} feeds every engine`, Server/Pro say the script leaves the machine, Edge says `worker host, not wired`, Sample says `built-in, no network`, and idle/ok read `Idle` / `Run ok`. At 250 px the two-column grid now uses `minmax(0, 1fr)` with text-only secondary buttons, so every action stays in a 108 px track and no label needs three lines; primary actions keep their icons. Hover styles sit behind `@media (hover: hover)`, coarse pointers get 40 px buttons, `prefers-reduced-motion: reduce` neutralises the 120 ms button transition, forced colors give primary buttons a 2 px `ButtonText` border, and the four action groups no longer add redundant `region` landmarks.
- **Chart inputs are a native modal.** The script inputs pane is now a `<dialog>` opened from the toolbar: `showModal()`/`close()`, Escape and both close buttons sync `aria-pressed`, Apply posts `chart.applyInputs` and closes so the chart is visible, and the first field takes focus. The form uses a two-column label/control grid (labels wrap at narrow widths), a sticky header/footer with a scrolling body, 24 px targets, a theme-token `::backdrop`, forced-colors borders, and a reduced-motion opt-out. Current flat `ChartInputDef` rendering is unchanged; Pine group/inline/tooltip/confirm/display parity is a separate spec pass. No new commands, settings, views, or CSP.
- **Extension host hygiene.** Added module-local `appendRunLine()` in extension.ts (all scrubSecrets→runOutput call sites route through it; the three narrowed-non-null `output` sites deliberately kept inline), replaced the one stray `console.warn` with the host logger, and consolidated the ad-hoc `runGeneration`/`deskRefresh` counters into `src/host/generation-guard.ts` (`makeGenerationGuard()`, 4 new tests). No behavior change intended.
- **Dormant webview/shared modules removed; wire-parity tests added.** Removed the unused studio-era shared runtime (components/state/dom/vscode-api/announce/clipboard/vite helpers, theme/motion/components CSS — tokens.css kept, still imported by the chart). New `src/protocol/wire-parity.test.ts` enforces host↔webview parity: PROTOCOL_VERSION equality, webview HOST_TYPES = host HOST_TO_VIEW_TYPES minus the documented studio.*/results.* omission set, and drawing-tool list/arity equality. No behavior change intended; webview decode no longer accepts `results.set`.
- **Dead chart-messages code removed.** `_PLUGIN_HUD_KEYS` and the no-op `copyChartPlugins` are gone from `src/editors/chart-messages.ts`. `CHART_PLUGIN_KEYS` is kept deliberately — still live in protocol validation.
- **Shared host helpers extracted.** New `src/shared/guards.ts` (`isPlainObject`, `errorMessage`), `src/host/html.ts` (`escapeHtml`/`escapeHtmlAttr`/`nonce`/`buildHtmlDoc`), and `src/host/bars/vendor-bars.ts` (spot-kline venue config). The Bybit and Coinbase bars clients are now thin venue configs over it, and `desk.ts` / `start-run.ts` render through `buildHtmlDoc` (output byte-identical).
- **Duplicated helpers removed.** 11 `isPlainObject` copies and 38 inline `instanceof Error` idioms across `src/run`, `src/host`, `src/editors` now use the shared helpers.
- **More drawing tools.** User drawings: Trendline, Ray, Arrow (two clicks), Rect, Ellipse (two clicks), H-Line, V-Line (one click), and Text labels (inline editor on the chart; persisted with the drawing, max 512 chars). Engine drawings: `arrow`, `ellipse`/`circle`, `hline`, `vline` are painted alongside box/polyline/line/label. Overlay clips at the chart bounds; tool icons, toolbar wiring, and host/webview normalizers cover the new tools; Escape cancels placement, the text editor swallows Escape while open.
- **No more synthetic local runs.** If Pyodide cannot start (bad WASM / CDN blocked), AXIS no longer falls back to a toy JS subset that painted fake plots/trades. The run fails with an actionable message pointing at the hosted engine (default) or the local engine (`axis.engine.setup`). `src/run/pyodide-subset.ts` is gone; `declarePineInputs` moved to `pine-inputs.ts` (used for the Inputs pane, unchanged behavior).
- **Strategy pairing and overlay clip.** Round-trip pairing is FIFO (oldest matching leg first; otherwise the oldest open leg) and supports `strategy.close_all()` (closes every open leg) and partial exits (exit qty below the leg closes that slice; FIFO consumes legs in order; a larger exit qty stays ambiguous and blanks the report rather than guess). Drawing overlay clips at the chart bounds, so rays/h-lines/v-lines no longer paint over the toolbar or pane chrome.
- **Chart JSON saves to tmp by default.** New `axis.chart.location` setting chooses where `axis.openChart` creates the `*.axis.json` workspace file: `tmp` (default) writes `<os-tmp>/axis-charts/<name>-<hash>.axis.json` (hash of the Pine path; your folders stay clean), `file` keeps the previous sibling-next-to-the-Pine behavior. Tmp charts remember their Pine file in `sourceFile` so relative script URIs and CSV `barsPath` still resolve against the script folder.
- **Accent back to one voice.** The darker-surface pass added cyan find-highlight / gutter-modified / series aliases; these revert to the main accent (`#8b9cff`, theme-wide) so accent roles are single-hue in both themes. Cyan stays only on info/builtins, amber on warnings/numbers, lime on gains; red stays down/error. Light theme already single-accent (`#3d4fd4`) and unchanged.
- **Darker surfaces.** HOOX AXIS dark adopts the AXIS Void surface ramp from `pyne-lsp` (`editor #030304`, raised `#0A0B10`, bars/inputs `#0C0E14`, hover stays `#161A24`); borders stay `#1C2230`. Webview fallbacks follow. Pine syntax nudges toward the AXIS PWA editor mapping: series/`bar_index` builtins render cyan (they are builtins), keywords render periwinkle `#8b9cff` (PWA uses accent for keywords).
- **More chart tools.** Drawing tools gained **Ray** (two clicks, extends past the second point), **Rect** (two clicks), **H-Line** and **V-Line** (one click) next to Trendline; Escape cancels an armed tool; toolbar shows the active tool. Bar debug gains one/ten-step back/forward, jump to first/last bar, and previous/next trade seeking (bar index from the run's trades); the step buttons disable when there is nowhere honest to go.
- **Terminal accent palette.** HOOX AXIS dark theme and the webview token fallbacks adopt the measured reference-terminal palette: warm off-white `#bfbdb6` body text, periwinkle `#8b9cff` (the original AXIS accent, kept), cyan `#39bae6` (info/find-highlight/modified gutter), amber `#ffb454` (warnings), light green `#aad94c` (up/success). `#f07178` stays for down/error. Chart candles/markers/plot rotation, desk and start accents, and the dark theme are aligned; Pine named-color semantics in the Pyodide subset are unchanged. Accents land on UI chrome (badges, lists, gutter, panels, charts); editor syntax keeps the classic assignment.
- **Flowchart selects data and engine.** The sidebar flowchart sets Sample, Coinbase, and Bybit (`axis.chart.useMockBars`, `axis.datafeed.exchange`) and Server, Local, and Pyodide (`axis.engine.mode` when that engine is ready). CSV opens Pick Data. An unprovisioned Local runs Install Local Engine. Pro runs Set Pro API Key and selects server when the resolved engine is not already server. Edge is not a control. `axis.datafeed.source` is no longer a setting; a leftover saved value is ignored.
- **Native Coinbase and Bybit bars.** Live history is two public candle clients behind Sample and CSV. Chart paint and the run share one resolver (`resolveHistoryBars`: `barsPath` CSV → Sample → venue). The default stays Sample, so a fresh install does not call the network. A removed saved exchange uses Sample. HTTP errors and empty candle lists fail the chart and the run.
- **Chart oscillator subpane for RSI and non-overlay studies.** `chart.full` keeps the engine `overlay` boolean and `scriptName` when the run sent them. A study whose script name, plot id, or plot title matches the oscillator set (RSI, MACD, …) paints on the oscillator pane even when `overlay` is true and the series id is `plot`. `overlay: false` sends ordinary plots there too. Explicit `plot_meta.pane` still wins. Equity stays on price, volume ids stay on volume, and bgcolor, barcolor, and shapes stay on price. `hline` follows the oscillator pane (RSI 30/70 are not candle price lines). An `overlay: true` SMA stays on the price pane.
- **Desk engine flowchart.** The AXIS sidebar lists Server, Local, Pro, Pyodide, and Edge above the session. One node is the live wiring: Pro when the resolved engine is server and a Pro key is stored (the key itself is never shown); otherwise the resolved mode. `auto` marks only that resolved node. Edge stays an opportunity — this tree has no setting that says the endpoint is the edge worker.
- **Trust the trade MVP.** Strategy table / round-trip click seeks the chart debug cursor and the live `axis-bar` session (Variables with Pine `na`). Inline teach hint + row tooltips; `axis.debug.adapter` defaults to **inline** so seek works (executable still paints the cursor but cannot command-seek Variables). Copilot `axis_inspect_trade` + command `axis.inspectTrade` return a scrubbed last-selected trade snapshot (bar/time/trade/capped series; never secrets or full plot arrays).
- **Multi-engine divergence MVP.** `axis.compareEngines` / Copilot `axis_compare_engines` runs the same script on two engines with one shared `resolveHistoryBars` feed (default hosted vs pyodide; else hosted vs local). Chart paints disagreement markers from `chart.full.divergence`; the tool returns a scrubbed summary (counts + first N points, secrets redacted). Desk Engine group gains Compare Engines.
- **Desk + Start visual polish.** Chart desk sidebar: shared spacing/focus tokens, primary actions stacked above secondary grid, left-aligned icon+label buttons, clearer empty-session hint, stronger `:focus-visible` / `:active`. Start/setup cards: matching token language, card hover/press, done/error banner surfaces, step list rhythm, back/dismiss chrome aligned with desk.
- **Copilot languageModelTools.** Thirteen AXIS tools (`axis_run_script`, `axis_compare_engines`, `axis_stop_run`, `axis_show_run_output`, `axis_open_chart`, `axis_pick_data`, `axis_set_config`, `axis_get_status`, `axis_inspect_trade`, `axis_engine_control`, `axis_secrets_prompt`, `axis_desk`, `axis_agent_knowledge`) via `contributes.languageModelTools` + `vscode.lm.registerTool`. Destructive/network actions use `prepareInvocation` confirmation; results are scrubbed (no secrets, no full plot arrays). `axis_agent_knowledge` reads packaged `media/agent/axis-ecosystem.md`. No Chat Participants; MCP provider still not restored.
- **Copilot agent knowledge pack (docs/agent).** `media/agent/axis-ecosystem.md` (+ `media/agent/README.md` index) gives agents compact HOOX / Pine / AXIS IDE / Pro `/run` / `hoox-sh.pyne` facts: Sample default, venue opt-in, openChart reuse, subpanes, no invented TV host APIs, language features stay in PYNE. Packaging allowlist + LM contribute wiring left to Engineering.
- **Chart chrome polish.** Toolbar Vol/Osc stay in the action-bar wiring tests; HUD chips (plot count / window / alerts) honor `[hidden]` so empty pills no longer show as three oval dots; plot-count chip shows the numeric count. `axis.openChart` opens with `ViewColumn.Active` (reuse/focus the existing sibling chart tab; never default to a Beside split).
- **Chart subpanes v1 (volume + oscillator).** The chart webview uses Lightweight Charts multi-pane: price on pane 0, optional volume and oscillator panes under it. Volume paints from OHLCV `volume` and volume-named / `plot_meta.pane=volume` plots; oscillators take `plot_meta.pane` / `paneHint`, RSI/MACD-style ids, and off-price histograms. Built-in pane separators resize; toolbar Vol/Osc collapse via stretchFactor. Crosshair/time stay synced on the single LWC chart.
- **Custom SVG icons.** Shared stroke set under `media/icons/` + `src/host/icons.ts` (`currentColor`, 12–20px). Start cards, desk actions / run pill, and the chart toolbar (trendline through CSV) use icon+label markup. Engine QuickPick uses `iconPath`; status-bar *text* still uses ThemeIcon glyphs where the VS Code API requires them.
- **Inputs pane.** Bool, number, source, color, and string or enum choices each get their own control. `options` (and `input.enum`) is a menu. Number inputs keep `min`, `max`, and `step`. The local subset reads those declarations when the engine does not send them.
- **Webview policy.** The chart desk and the start screen allow one nonced `<style>` block and do not use `'unsafe-inline'`. Neither view keeps its frame alive while hidden. Marketplace release publishes with `vsce publish --oidc` (`@vscode/vsce@4.1.1`) instead of `VSCE_PAT`. Open VSX still uses `OVSX_PAT`.
- **Choose how to run.** **AXIS: Choose How to Run** opens three cards: Hosted (`pynescript.online`), This computer (local engine), and In the editor (Pyodide). The chosen setup runs in that same screen and shows each step until it finishes. Auto-open persists only after a card finishes or **Skip for now** — closing the panel without either keeps first-run available. Ready copy teaches bars first (Sample candles / Pick Data / CSV / `examples/`) before Ctrl+Enter. Engine settings stay in Settings. The hosted card sets `axis.engine.mode` and `axis.engine.endpoint`. The local card sets the mode and `axis.engine.local.command` after install.
- **Walkthrough teaches the data path.** First-plot markdown and walkthrough steps mention Sample/Pick Data/CSV; `fixtures/orb.axis.json` sets `barsPath` to `sample-bars.csv` so the taught path matches product defaults.
- **README images on the extension page.** The nine screenshots now use HTTPS GitHub raw URLs. The extension page only paints `https://` images, so `./media/...` was dropped. Packaging no longer passes `--no-rewrite-relative-links`.
- **AXIS side panel and status-bar button.** The activity bar has one AXIS icon. It opens a Chart desk (symbol, timeframe, data, engine, and the run / debug / engine actions). The status-bar HOOX button shows the symbol and timeframe, spins while a run is going, and opens that panel. The old studio views (watchlist, alerts, layers, scripts, workers) stay out. **AXIS: Show AXIS Menu** still lists every command.

## [0.5.1] — 2026-11-16

- **Hosted engine is the default.** `axis.engine.mode` defaults to `server` and `axis.engine.endpoint` defaults to `https://pynescript.online` (keyless, `X-AXIS-Client: ide`). That host is allowed without `axis.engine.allowRemoteEndpoint`. Other remote hosts still need the opt-in. `auto` prefers a provisioned local engine, then the hosted server. Pyodide runs only when the mode is `pyodide`.

## [0.5.0] — 2026-11-15

- **Managed local engine (`axis.engine.mode: local`).** The extension starts `pyne-backend` (the `hoox-pyne-backend` wheel) on an ephemeral loopback port, polls `GET /health`, and routes runs through the existing `/run` transport. Commands `axis.engine.start` / `axis.engine.stop` / `axis.engine.status` / `axis.engine.setup`; settings `axis.engine.local.command` / `args` / `cwd` / `python`. **AXIS: Install Local Engine** creates an extension-owned venv in `globalStorage/pyne-engine`, installs the backend wheel vendored at `media/engine/hoox_pyne_backend-0.7.0-py3-none-any.whl`, and selects local mode (`axis.engine.local.package` overrides the wheel). When `python3` is missing or outside 3.10–3.13, setup downloads a pinned standalone CPython 3.12.16 build (SHA-256 verified, `python-build-standalone` 20261110) into `globalStorage/pyne-runtime`; `axis.engine.local.allowDownload: false` disables that for air-gapped machines. `auto` prefers local once provisioned (or when `local.command` is customised), then Pyodide, then remote `/run`. A `PYNE local` status item shows starting / ready / error; clicking it opens a Start / Stop / Install / Logs menu. A failed local start offers **Install Local Engine**. The first-run walkthrough gains an optional **full local engine** step with the same one-click install. Process logs stream to **AXIS Run**, the sidecar is stopped on `deactivate`, and a boot cancelled by Stop stays stopped.
- HOOX AXIS color theme (dark and light) with Pine Script / PYNE token colors and chart up/down colors.
- Local run subset: `input.*`, simple assignments, and `strategy.entry` so the walkthrough study plots and shows its inputs when Pyodide cannot start. Pyodide load/wheel failures, including a 45s boot timeout, fall back to that subset (`uploaded=0`). Apply Inputs is forwarded on the Pyodide path.
- Bar debug opens the script file. Editor line breakpoints are unverified instead of stopping on every bar.
- Chart candles, trade markers, and the equity line use the HOOX AXIS palette.
- Toolbar buttons with the `hidden` attribute stay hidden (a `display` rule had been showing Strategy and Live-safe on every chart). A later indicator run clears a previous strategy report. A keyed chart paint no longer lands on a chart that has not finished its handshake.
- **Pyodide 0.29.5 ships in the VSIX.** `bun run vendor:pyodide` (run by `vscode:prepublish`) fills `vendor/pyodide/0.29.5/` with the pinned boot files (`pyodide.mjs`, `pyodide.js`, `pyodide-lock.json`, `pyodide.asm.js`, `pyodide.asm.wasm`, `python_stdlib.zip`; size + SHA-256 pinned in `scripts/pyodide-assets.json`). The host boots from that read-only copy — no first-run download — and only falls back to jsDelivr → `globalStorage` when the bundle is missing. Micropip wheels still come from the CDN and cache in `globalStorage`, never in the install dir. Chart worker `data-axis-pyodide-index` now points at the bundled webview copy, so `connect-src` also allows `${webview.cspSource}`.
- **Pyodide boot fix:** `indexURL` handed to `loadPyodide` is always a **local directory**. Node's Pyodide loader runs it through `path.resolve`, so a remote index URL became `<cwd>/https:/…/pyodide.asm.js` (`Cannot find module …`).
- Strategy report: metric cards, round trips, equity sparkline, and trade filters under the chart.
- Chart plots and drawings: equity on its own scale, clearer fills, toolbar, legend, and data window.
- Run chrome: Running / Stopped, inputs Apply, plain-language Pick Data, and bar Start / Step.
- README images live in `./media/` and stay relative in the packaged extension.

## [0.4.0] — 2026-11-09

Lightweight gallery listing matches this working tree: **no studios**, Pyodide default **on**, PYNE SecretStorage, walkthrough, CSV bars, `axis-bar` debug, static lookahead hatch.

### Changed (Wave 2)

- **Pick Data CSV bars:** `axis.pickData` lists workspace `.csv` files (or Browse). The path is stored on `*.axis.json` as `barsPath`. Run and chart handshake load those OHLCV rows (unix seconds / ms / ISO). No OHLCV studio.
- **Lookahead radar (static grep):** Run stamps `chart.full.lookahead`. Chart hatches when `lookahead_on` / `request.security` / `calc_on_every_tick=true` appear in source. **Live-safe** hides overlays. PYNE warns with `pyne.lookahead.static`. This is **not** dynamic taint and **not** a live-safe proof.
- **PYNE semantic tokens + format:** `series` / `simple` token types + theme colors; Format Document gated by `pynescript.formatting.enabled`.

### Changed (Wave 1)

- **Pyodide is the default run path.** `axis.engine.allowPyodide` defaults **true**. First Run uses the local `hoox-pyne` wheel; AXIS Run logs `engine=pyodide wheel=hoox_pyne-0.6.29 uploaded=0`. `pyodide.mjs` is cached in extension `globalStorage` after the first CDN fetch (Wasm still not in the VSIX). Set the flag false to force remote `/run` only.
- **PYNE missing** is a modal: Install PYNE (`hoox-sh.pyne`) + Run is gated until it is present.
- **Bar debug:** strategy-table click posts `chart.selectTrade` and seeks the live `axis-bar` session to that bar (last-run snapshot + seek).
- **Get Started walkthrough** `axis.firstPlot` opens `fixtures/orb.pine` + sibling chart.

### Added

- Bar debugger DAP type **`axis-bar`** (not `pyne`): bar-step, chart-bar breakpoints, Bar/Series variables with Pine `na`, chart overlay `chart.debugCursor`. Native VS Code Debug view. Commands `axis.debug.start` / `axis.debug.stepBar` / `axis.debug.toggleBarBreakpoint`.
- Optional Pyodide **0.29.5** bars-in calculator when `axis.engine.allowPyodide` is true (default still **false**): host loads Wasm from jsDelivr (not the VSIX). `ready` only after `1+1` **and** pynescript Runtime smoke (`callable(run_script)`). Micropip installs a trusted `hoox-pyne` wheel from `media/pyodide/`, `axis.engine.pyodideWheelUrl`, or sibling `pynescript/dist`. Same `/run` envelope as Flask/worker (`plots`, `plot_meta`, drawings, inputs, strategy, logs, window) onto `chart.full`. Not available in Wasm: Numba compile, Cloudflare R2, cron. Chart CSP widens `script-src`/`connect-src` for `https://cdn.jsdelivr.net` plus `'wasm-unsafe-eval'` and `worker-src blob:` only when the flag is on.
- Consume HOOX Pro / pyne-worker POST `/run` envelope on the chart: `plot_meta` (histogram, step, area, hline, bgcolor, barcolor, shapes, fill, plotbar, plotcandle) plus `linestyle` / `offset` / `show_last`, engine `drawings` (line/label/box/table/polyline/linefill), `inputs` editor in chart chrome (persist `scripts[].inputs` + re-run), strategy trades/equity markers + table/CSV, `times`/`window`/`alerts`/`error_kind`/`script_type`. No studios restored.
- POST `/run` leftover host fields: `timeframe` from `*.axis.json` `interval` (worker-style `1m`/`1h`/`1d`; one retry without `timeframe` on Flask `UNKNOWN_FIELDS`), `from_bar`/`to_bar` from chart viewport or full bar window, dual `Authorization: Bearer` + `X-API-Key` when a key is present, capped `result.logs` dumped to the AXIS Run output channel (`log.info` visible via Show Run Output).
- Host chrome for lightweight chart+run: **Stop Run** (`axis.stopRun`) swaps the title-bar Run button and aborts in-flight `/run`; **Show Run Output** (`axis.showRunOutput`); **Pick Data** (`axis.pickData`) Quick Pick for symbol/timeframe/mock vs datafeed.
- Run / Open Chart menus and Ctrl/Cmd+Enter `when` clauses cover PYNE language id `pinescript` plus `.pyne` / `.pine` / `.pinev5` / `.pinev6` / `.pinescript` extnames.
- Chart toolbar chrome (webview only): layers popup, data window, legend, fullscreen, open source.
- Manifest `capabilities.untrustedWorkspaces` / `virtualWorkspaces` declared unsupported (run executes script against an engine; sibling `*.axis.json` needs a real filesystem).

### Changed (lightweight core)

- Landed the in-flight simplify on `origin/main` (open-beta #6): removed live/MCP/plugins/views/storybook/OKF bloat. Core is chart custom editor + run orchestration + Pyodide opt-in + secrets.
- Absent Pro/Worker keys still POST `/run` with `X-AXIS-Client: ide` and no Authorization. Present-but-malformed keys fail closed. Worker key still preferred when both are set.
- Key prompt commands use shared beta copy (`proKeyPromptCopy` / `workerKeyPromptCopy`).

### Added

- "Lightweight PYNE Options" section in README.md:
  - Pro (free): `axis.secrets.setProKey` command; endpoint if needed. Auto-wired to `/run` when key present in SecretStorage.
  - CF worker example: short steps + wrangler stub code for a minimal worker handling `/run` (and live ticket if needed). Emphasizes no keys in settings / IDE config.

### Changed

- Simplified lightweight focus documented: chart in VS Code + Pyodide + simple CF PYNE worker or auto-wired Pro. Cleaned README, AGENTS.md, CONTRIBUTING.md, DESIGN.md, pack/README.md, and other docs of removed feature references (Workers, Plugins, Alerts, Watchlist, Scripts, Layers studios + related live/MCP/plugin details).
- Updated Status, Commands, Settings, and develop sections in README to match core scope.
- CHANGELOG updated with simplification + docs artifacts.

### Security / docs

- Re-emphasized throughout docs: secrets only via commands / SecretStorage; never settings, never in worker example source.

### Changed (follow-on)

- Reinstalled simplified AXIS IDE VSIX (0.3.1) into local VSCodium: `bun run compile && bun run package` (exit 0) produced axis-ide-0.3.1.vsix; `codium --install-extension ./axis-ide-0.3.1.vsix --force` (exit 0); verified `codium --list-extensions --show-versions` shows hoox-sh.axis-ide@0.3.1 + hoox-sh.pyne@0.5.7.
- Continued rewriting README + supporting docs (AGENTS.md, CHANGELOG, DESIGN.md, csp-matrix.md, webview/shared/README.md, CONTRIBUTING.md, SECURITY.md) to accurately describe only the lightweight core (AXIS chart custom editor + Pyodide + minimal run orchestration + secrets for Pro or CF PYNE worker). Removed all references to removed bloat (studios/views, live, mcp, plugins, alerts, layers, scripts, watchlist, workers, profiler, results, etc.). Updated "Lightweight PYNE Options" section and layout tables.
- Board card for this objective prepared for review.

### Docs (oo-spec-1 subagent)
- Created clean rewrite plan at `docs/rewrite-plan.md` (sourced from live board.md, README, AGENTS.md, task prompt).
- Rewrote README.md sections (intro, status, install, Lightweight PYNE Options with Pro auto-wire and CF example prominent and cleaned, commands, settings, development, layout). Stripped bloat refs. Verified: `git diff --stat` shows 120 ins/82 del; grep for removed features only shows explicit disclaimer (PASS). Language now "lightweight core: chart custom editor + Pyodide".
- Extended CHANGELOG with this entry.
- Updated AGENTS.md to match new scope (cleaned layout table, hard constraints remove MCP/live-if-present, security, testing notes; removed storybook/okf/old studio refs).
- Updated CONTRIBUTING.md, DESIGN.md, pack/README.md, docs/csp-matrix.md: removed mentions of removed features (e.g. live sessions, MCP, full studios in DESIGN; pruned in csp).
- All edits only *.md files. Before/after excerpts + command verification captured. Checklist run at end.
- Coordination note (fetched live from board.md): simplify card and reinstall+rewrite card (both oo-spec-2) show bloat still present (inventory: src/live/ etc. remains); docs work proceeds on described target state. Handoff will note.

## [0.3.1] — 2026-11-06

### Fixed

- Declare the merged panel studio views (Results, Strategy, Profiler,
  Colors, Symbols, Logs) in `contributes.views["axis-panel"]` and their
  activation events. The Nov 5 views refactor updated the runtime and the
  structure test but left the stale `axis.runOutput` / `axis.toolbox`
  panel declarations in package.json, so shipped 0.3.0 installs showed
  dead panels and none of the six studio panels. Also relaxed the stale
  `version.startsWith('0.1')` structure assertion to a semver check.

## [0.3.0] — 2026-11-06

### Fixed

- Security/robustness hardening across live, run, and MCP paths: strict
  AXIS Worker host allowlist (exact host or strict subdomain of
  `worker.axis.hoox.sh` — no substring/`workers.dev` matching), `axis.worker.url`
  now application-scope, MCP stdio definitions gated by the same worker-URL
  check with send-time `pn_` key re-validation, absolute 30s deadlines for
  Pro `/run` and datafeed OHLCV round-trips with combined abort signals,
  remint failure reporting in the live resume stub, array coercion for live
  frame `bars`/`tail` payloads, chart fan-out cursor reset on reconnect,
  deep secret scrubbing of engine payloads and console logging, bounded
  results cache (100 runs), live-doc snapshot disposal on chart close, and
  an inline-script vector backstop (`on*=` attributes, `javascript:` URLs)
  for chart HTML.

### Added

- OKF knowledge bundle (`okf/`, Open Knowledge Format v0.2): a compiled,
  committed map of the repo refreshed on every commit by the pre-commit hook
  (`.githooks/`), with `okf:enrich/check/lint/query/context` scripts, an
  `okf:check` CI step, and curated agent playbooks under `okf/playbooks/`
  (`okf_lock: human`). See `docs/okf.md`.
- Storybook for the `ax-*` webview design system (`.storybook/` + `stories/`,
  `@storybook/html-vite`): the shared CSS layers render under a VS Code token
  shim with a dark / light / high-contrast toolbar switch. Stories cover the
  token board, inputs (search / field + states), underline tab bars, pill
  chips, rows, status primitives, surfaces, the profiler bar, glyph grid, and
  the Plugins studio card composition. Run `bun run storybook`.

### Changed

- `AGENTS.md` and `DESIGN.md` are now local-only (untracked, gitignored)
  alongside `.opencode/` and `opencode.json`; `.grok/` is ignored for when it
  appears. The OKF bundle no longer ingests `DESIGN.md`.

- Webview shared components aligned with the AXIS repo design language
  (`src/ui/studio/studio.css`): tabs are underline-indicator tab bars
  (animated 2px accent indicator on a hairline rail) instead of segmented
  pills; chips are transparent accent-state pills with press scale, focus
  ring, and disabled fade; inputs gain the accent caret, hover edge lighten,
  focus edge + soft ring, selection tint, autofill fix, removed native
  number/search chrome, readonly/disabled/invalid states; motion durations
  normalized to the 120ms/200ms axis tokens; high-contrast contract updated
  for the new tab rail. Class names (`ax-*`) unchanged — studios and tests
  are unaffected.

### Security

- Hardened the Worker-key trust boundary: `axis.worker.url` is now
  application-scoped and the "known Worker host" allowlist uses strict
  exact/suffix matching instead of substring matching, so a workspace setting
  can no longer exfiltrate the `pn_` key to a spoofed host.
- The MCP stdio provider now gates the worker origin with the same loopback /
  known-host / `allowRemoteEndpoint` check as the live path, and re-validates
  the Worker key shape before emitting `AXIS_API_KEY` into the child env.
- Pro `/run` and datafeed HTTP now enforce a 30s round-trip timeout, and
  `postEngineRun` re-asserts the loopback gate at the transport layer
  (fail-closed for future callers).
- Scrubbed `error` / `strategyReport` fields flowing into the Scripts and Run
  Output webviews, and the host logger console bridge, for consistent secret
  redaction.

### Fixed

- Live reconnect now resets the chart fan-out's seq/bar cursors so a remint
  that restarts the worker's sequence counter is no longer dropped as a stale
  snapshot.
- Bounded the in-memory run-results and chart live-doc caches so long sessions
  no longer grow them without bound.
- The live resume stub now reports `reminted: false` when the remint actually
  fails, instead of logging "remint ok".

## [0.2.0] — 2026-11-05

### Added

- Standalone repository layout: extension at the root, extension pack under
  `pack/`.
- CI (unit + coverage gate + electron + VSIX artifacts), tag-driven release
  workflow with optional Marketplace / Open VSX publishing.
- Dependabot, issue templates, PR template, CODEOWNERS, security and
  contribution docs.
- `webview/shared/` source-only webview runtime and design system
  (Phase 0 groundwork, no behavior change): `--axis-*` design tokens with
  VS Code semantic variables first, base theme/motion/component CSS layers,
  a typed `acquireVsCodeApi()` singleton, DOM/announce/clipboard/filter
  helpers, the `createStudio()` lifecycle runtime, first-pass `ax-*`
  component builders, and a shared
  `createStudioViteConfig()` factory. The Colors studio pilots the
  `@axis-shared` alias (inert until a studio imports it).
- `axis.webview.v1` protocol extended with a generic `studio.*` namespace
  (`studio.init`, `studio.set`, `studio.notice`, `studio.ready`,
  `studio.action`) so every studio can share one codec, one error-code
  table, and one 100%-covered test suite. Additive only — existing
  `chart.*` / `results.*` / `host.*` branches are untouched.
- Colors studio migrated end-to-end onto the shared runtime and the
  `studio.*` protocol (pilot for the webview consolidation): the webview
  side runs on `createStudio()` + shared DOM/filter helpers and inlines
  the `--axis-*` design system; the host side encodes/decodes through the
  single codec bridge (`webview/shared/studio-protocol.ts`). Wire format
  is now `studio.init`/`studio.set`/`studio.ready`/`studio.action` with
  the old payload shapes preserved verbatim; behavior and visuals are
  unchanged.
- Generic studio host infrastructure (Phase 2 groundwork, not yet wired):
  `buildStudioHtml()` (single paint-only CSP shell, byte-identical CSP to
  the current builders), a generic `StudioViewProvider`, a
  `StudioMessageRouter` (decode → route by view/action, errors logged and
  dropped), and a `StudioRegistration` registry — all pure-host with 100%
  line coverage.
- Phase 2 studio rollout: every remaining panel/activity studio now runs on
  the generic `studio.*` protocol and the shared `buildStudioHtml()` shell —
  symbols, watchlist, alerts, library, layers, logs, scripts, workers, and
  plugins on the host side, with each `webview/<studio>/` bundle migrated to
  `createStudio()` and the `@axis-shared` runtime. Old per-studio HTML
  builders (`*-html.ts` bodies) collapsed into `buildBody()` markup and the
  flat `*.ready` / `*.set` / `*.action` messages became `studio.ready` /
  `studio.init` / `studio.set` / `studio.action` with the old payload fields
  preserved verbatim (`data` / `args`). Behavior and visuals are unchanged;
  `StudioMessageRouter` now accepts async action handlers (rejections logged
  and dropped), and asset-root failures degrade to a safe fallback shell.
- Phase 3 panel consolidation: the bottom panel now hosts **Run Output**
  (`axis.runOutput`) and **Toolbox** (`axis.toolbox`) instead of six separate
  views. Run Output has client-side tabs for Summary, Strategy, Profiler, and
  Logs; Toolbox has tabs for Colors and Symbols. `axis.focusResults` reveals
  Run Output and forces the Summary tab. The VSIX now ships exactly ten
  webview bundles (chart, runoutput, toolbox, alerts, library, layers, plugins,
  scripts, watchlist, workers). Stable LM tool ids (`axis_get_results_focus`,
  `axis_get_run_logs`, `axis_get_profiler`) are retargeted to the consolidated
  data sources without renames.
- Phase 4 design-system adoption: the remaining activity-bar studios
  (alerts, layers, library, plugins, scripts, watchlist, workers) now render
  through the shared `createStudio()` runtime and `ax-*` component builders
  (`ax-panel`, `ax-header`, `ax-row`, `ax-chip`, `ax-status-dot`, `ax-capsule`,
  etc.). Per-studio `style.css` files are layout-only with zero `--vscode-*`
  references and zero raw hex colors — all tokens come from `--axis-*`. Added
  `axis-wl-flash-up/down` to watchlist rows and `axis-live-pulse` to worker/live
  status dots; all motion is capped at 350 ms and gated by
  `prefers-reduced-motion`.

### Fixed

- Electron `compile-tests` type error where `assert.deepStrictEqual` narrowed
  the activity-view id list and rejected forbidden plugin view ids.
- Activation no longer throws on VS Code builds without
  `lm.registerMcpServerDefinitionProvider` / `lm.registerTool`; both features
  are feature-detected and soft-fail while the rest of the extension activates.

### Changed

- Watchlist studio migrated onto the shared `ax-*` component system
  (`createStudio()`, `ax-panel`, `ax-header`, `ax-row`, `ax-capsule`,
  `ax-search`, `ax-empty`) with tick-direction row flashes
  (`axis-wl-flash-up/down`, 180ms, gated by `prefers-reduced-motion`).
- Plugins studio migrated onto the shared `ax-*` component system
  (`createStudio()`, `ax-panel`, `ax-header`, `ax-row`, `ax-chip`,
  `ax-status-dot`, `ax-empty`, `ax-tabs`, `ax-search`). `style.css` is now
  layout-only with zero `--vscode-*` references and zero raw hex colors.
  Plugin cards, flags (allowPyodide/liveEnabled/allowUrlInstall), activate
  action, search, copy-id, tab selection, and keyboard navigation are
  preserved.
- Repository / bugs / QnA links now point at `hoox-sh/axis-ide-vsce`.
- Build and test commands no longer use monorepo `--cwd packages/…` paths.
- `.vscodeignore` excludes repo-only docs, `pack/`, CI files, and internal
  contributes fragments from the VSIX.

## [0.1.0] — 2026-11-04

### Added

- AXIS Chart custom editor (`*.axis.json`), Open Chart, Run Script
  (`Ctrl/Cmd+Enter`), and Run Script (Silent).
- Results / Strategy panel webviews with focus rules and Focus Results.
- Activity-bar studios: Library, Layers, Scripts, Watchlist, Alerts, Plugins,
  Workers; panel studios: Results, Strategy, Profiler, Colors, Symbols, Logs.
- SecretStorage-backed Worker / Pro key commands and status bar marks.
- Live session bridge (Worker ticket mint + WebSocket), on-save run modes.
- MCP server definition provider and Copilot language-model tools.
- Bundled builtins catalog, profiler decorations, colors/symbols contributions.
- Coverage ratchet (`test:coverage:gate`) and `@vscode/test-electron` suite.
- AXIS Trading Pack (`hoox-sh.axis`) bundling PYNE + AXIS IDE.
