<!--
Copyright (C) 2026 jango_blockchained

This file is part of AXIS IDE (hoox-sh.axis-ide).

AXIS IDE is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, version 3 of the License only.

AXIS IDE is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.

SPDX-License-Identifier: AGPL-3.0-only
-->

# AXIS IDE — UX audit and optimization plan

| Field | Value |
| --- | --- |
| **Date** | 2026-12-01 |
| **Scope** | `hoox-sh.axis-ide` 0.5.1 working tree |
| **Method** | Static review + `bun` gates + real `@vscode/test-electron` runs + runtime probes |
| **Verdict** | Core run/chart/desk/post paths work. The runtime defects, Phase 1 consent/placement, the empty-chart hint, the small P1 polish, Coinbase 4h handling, and cancellable local install are fixed. The largest remaining gap is the start panel's in-place progress announcements (and the P2 performance/size work). |

---

## 1. What was verified

### 1.1 Gates

| Command | Result |
| --- | --- |
| `bun run lint` | exit 0; 149 pre-existing warnings, 5 infos (no new findings from this pass) |
| `bun run check` | exit 0 (host + chart webview `tsc`) |
| `bun run test:unit` | **1531 pass, 0 fail** (113 files) |
| `bun run test:coverage:gate` | pure-host **9818/9818 = 100%**; protocol **634/634 = 100%**; package **98.03%** |
| `bun run test` (Electron, PYNE 0.6.1 on VS Code 1.102.0) | **37 pass, 0 fail**; PYNE 0.6.1 installed without an engines rejection |
| `bun run package` | **68 files, 9.86 MB** |

The test harness pins VS Code 1.102.0; PYNE 0.6.1 installs without an engines rejection.

### 1.2 Real-runtime probes (Electron)

These were run as temporary integration tests and removed afterwards; the durable post-language test was kept.

| Probe | Before | After |
| --- | --- | --- |
| Open a real `.post` file | `languageId = plaintext` | `languageId = post` |
| Manifest warnings | `property 'icon'…`, `Unknown language in contributes.grammars.language… post`, `Unknown language in contributes.axis-ide.language… post` | none |
| Deactivate extension | `Canceled: Canceled` unhandled rejection at `setRunRunning` | clean exit |
| Open Chart for `fixtures/orb.pine` | chart tab `orb-b8ee2269df.axis.json` added to the **same** group as `orb.pine`; `window.activeTextEditor === null` | chart opens in a second column; tab reads `orb.axis.json`; a Run from the script keeps `activeTextEditor` on `orb.pine` |
| First hosted run | no consent; source POSTed on the default mode | modal “Send this script to pynescript.online?”; Cancel returns `aborted` with no POST |
| Post preview command | (blocked by the language bug) | `Preview audit.post` opens beside the source |
| `axis.start` | panel opens | `Choose how to run` tab |
| Status-bar click target | `axis.desk.focus` | command exists (status-bar click is wired) |

The pre-Phase-1 chart-group probe was the important one:

```text
column 1, active "orb-b8ee2269df.axis.json"
  - orb.pine
  - orb-b8ee2269df.axis.json  (viewType axis.chart)
ACTIVE_EDITOR_AFTER_CHART null
```

The chart was a tab **over** the script, not beside it, and the focused chart left no
`activeTextEditor`. That is why Ctrl+Enter and Pick Data were dead on the chart. Phase 1
now opens the chart in a second column and keeps the script focused on Run.

---

## 2. Fixes landed in this pass

These are verified and keep the existing security / CSP model.

| Fix | Files |
| --- | --- |
| **Post language registers.** `contributes.languages[].icon` must be `{ light, dark }` in VS Code 1.95; a string silently rejects the whole language. | `package.json` |
| **Post selector names schemes** (`file`, `untitled`), removing the “document selector without scheme” warning. | `src/post/post-language.ts` |
| **Run from a focused chart.** `runScriptCore` resolves the active `axis.chart` tab, reads its coupled script, and runs it chart-bound (its own bars/seriesKey). Ctrl+Enter is bound for `activeCustomEditorId == axis.chart` (Run + Stop). | `src/extension.ts`, `package.json` |
| **Pick Data from a focused chart** updates that chart instead of only writing defaults. | `src/extension.ts` |
| **Deactivation no longer logs an unhandled `setContext` rejection.** | `src/extension.ts` |
| **Start cards are valid HTML.** A `<button>` cannot contain a `<ul>`; facts are now spans with list roles. | `src/host/start-run.ts` |
| **Walkthrough steps 1–2 complete** on their commands. | `package.json` |
| **README install command** uses `axis-ide-*.vsix` instead of a stale `0.4.0`. | `README.md` |
| **Regression coverage** for the runtime `.post` language, the chart keybindings, and chart-focused run resolution. | `src/test/extension.test.ts` |
| **Chart opens beside the script** (`axis.chart.openBeside`, default true); reopening reuses the column; Run keeps editor focus when the chart is beside. | `src/host/open-chart.ts`, `src/extension.ts`, `package.json` |
| **Readable tmp chart names** `<hash>/<stem>.axis.json` with a legacy `<stem>-<hash>.axis.json` fallback; `planChartOpen` accepts a resolved path. | `src/host/open-chart.ts`, `src/extension.ts`, `src/lm/register.ts` |
| **First hosted run asks for consent** per remote host; the start panel's Hosted card records it; Compare Engines shares the gate; hot reload skips. | `src/host/consent.ts`, `src/extension.ts` |
| **Phase 1 tests**: beside placement + readable tab label, Run focus retention, consent policy/prompt mapping. | `src/test/extension.test.ts`, `src/host/consent.test.ts`, `src/host/open-chart.test.ts` |
| **Empty-chart hint**: a pointer-transparent “No plots yet — run a script” note over a settled, content-free stage; hides for plots, engine drawings, strategy, divergence, running, and host errors. | `webview/chart/src/empty.ts`, `webview/chart/src/main.ts`, `src/editors/chart-html.ts`, `webview/chart/src/style.css` |
| **Telemetry setting is honest** (“reserved; no product telemetry”) and the **post icon** has a dark-stroke light-theme variant. | `package.json`, `media/icons/post-light.svg` |
| **Start panel autofocus** on the first card. | `src/host/start-run.ts` |
| **Compare Engines / Open Chart from a focused chart** resolve the active chart instead of returning the no-Pine error. | `src/extension.ts` |
| **Coinbase + 4h recovery**: Pick Data offers **Use 1h** / **Switch to Bybit** / **Cancel** instead of letting the chart fail. | `src/host/data-pick.ts`, `src/extension.ts` |
| **Cancellable local install**: `withProgress` token → `AbortSignal` → provisioning/download/extract; children are killed; mode is unchanged on cancel. | `src/extension.ts`, `src/run/provision.ts`, `src/run/runtime-download.ts` |

---

## 3. Findings

Severity: **P0** = breaks a promise or a whole feature; **P1** = high friction on a core path; **P2** = polish / maintainability.

### P0

#### 3.1 First-run chooser bypassed / hosted upload consent — **fixed in Phase 1**

Before Phase 1, `activate()` auto-revealed the start panel until `axis.start.seen` was
true (`src/extension.ts`, around the `START_SEEN_KEY` check). On a fresh install the first
`Ctrl+Enter` ran `axis.runScript` in the same activation. `runScriptCore` defaults to
`axis.engine.mode = server`, calls `ensureSiblingChart` → `revealChart`, which focuses the
chart tab. The start panel is still open as a background tab, but the script has already
been POSTed to `pynescript.online`.

**Impact:** privacy/trust (source leaves the machine before the user picks “Hosted”), and
the onboarding panel the product built is not actually seen. This is the highest-value UX
fix in the repo.

**Implemented:** `requestHostedConsent()` in `src/host/consent.ts` asks for the current remote host; the approval is a single slot, so switching hosts (or switching back) asks again. The modal is `Send this script to <host>?` → **Send and run** / **Choose engine** / **Cancel**, shown before the first server-mode POST. Consent is stored per host in `globalState`
(`axis.engine.consentHost`), never a setting. Picking **Hosted** in `axis.start` records
it; **Compare Engines** shares the gate; save hot reload (`interactive: false`) skips with
an output-channel note instead of prompting. A runtime probe with a stubbed modal
confirmed the message and that Cancel returns `aborted` without a POST.

The remaining first-run polish is the auto-open/focus behavior (3.10), not the upload.

#### 3.2 Chart placement and tab identity — **fixed in Phase 1**

Before Phase 1, `openChartEditorOptions()` returned `ViewColumn.Active` and
`revealChart()` used `findOpenChartColumn(uri) ?? ViewColumn.Active`. The runtime probe
confirmed the chart was added to the script's group and became active. The README promises “the chart sits next
to the script”; the actual first-open experience hides the script.

The tmp chart file name is `<tmp>/axis-charts/<stem>-<hash>.axis.json`, so the tab reads
`orb-b8ee2269df.axis.json`. `webviewPanel.title` does not override a custom editor tab
label in 1.95 (verified), so the fix has to be the file layout or a different editor type.

**Implemented:**

1. New charts open in `ViewColumn.Beside` when `axis.chart.openBeside` is true (default);
   an existing chart always reuses its column. A same-group chart still takes focus so
   the paint is visible.
2. Tmp charts are `<tmp>/axis-charts/<hash>/<stem>.axis.json`; the tab reads
   `orb.axis.json`. `resolveChartPathForPine()` prefers the new path but reuses a legacy
   `<stem>-<hash>.axis.json` when it already exists, so old drawings survive.
3. A normal Run preserves editor focus when the chart is beside; reusing an already-open
   chart skips reveal/focus entirely and paints through the chart bus, so repeated runs
   cannot move keyboard focus. Silent / LM runs keep the previous layout. Ctrl+Enter also
   works from the chart (3.3).

**Acceptance (Electron):** after Open Chart, `tabGroups` has two columns, the chart tab
label contains `orb` and no hash, and a Run from the script leaves `activeTextEditor` on
`orb.pine`. All three assertions are in `src/test/extension.test.ts`.

#### 3.3 Focused chart had no run/pick path (fixed)

`window.activeTextEditor` is `null` for a custom editor, so Ctrl+Enter did nothing and
Pick Data fell through to defaults. The fallback and keybindings are in place, and the
beside placement (3.2) keeps the script visible while the chart has focus.

### P1

#### 3.4 The empty chart gives no next action — **fixed in Phase 2a**

A fresh chart paints sample candles and an empty legend. There was no “No plots yet — run
a script (Ctrl+Enter)” hint. `#chart-empty` now renders over the stage when
`barsReady && !hasContent && !runBusy && !hostError`; `hasContent` covers plots, engine
drawings, a strategy, and divergence markers. `emptyHintState()` is the pure decision
helper (`webview/chart/src/empty.ts`), the hint is pointer-transparent and
`role="status"`/`aria-live="polite"`, and the CSP is unchanged.

#### 3.5 Local engine install cannot be cancelled — **fixed**

`axis.engine.setup` now uses `withProgress({ cancellable: true })`; the token aborts an
`AbortController` threaded through `provisionLocalEngine`, `ensureStandalonePython`,
`runProvisionCommand`, `downloadToFile`, `sha256File`, and `extractTarGz`. Child
processes get `SIGTERM` and `SIGKILL` after 2 s; the download uses the fetch signal; a
cancel before the setting write leaves `axis.engine.mode` unchanged and shows “install
cancelled. Local mode was not selected.” The start-panel path shares the plumbing but has no cancel
control of its own. Unit tests cover aborts before/during the Python probe, venv, pip,
verification, download, checksum, and extract.

#### 3.6 Coinbase + 4h is offered and then fails — **fixed**

Pick Data asks for the timeframe before the source. `4h` was offered even when the user
then picked Coinbase, which does not serve 4h. After the source pick,
`timeframeSupportedByExchange()` detects the pair and shows **Use 1h** / **Switch to
Bybit** / **Cancel**; Cancel writes nothing. The helper is unit-tested and every other
source keeps 4h.

#### 3.7 README drifts from the tmp default — **fixed in Phase 1**

README now says the chart file is `*.axis.json` (temp by default) and that the chart
opens beside the script; `axis.chart.openBeside` is named. The run section documents the
one-time hosted consent.

#### 3.8 `axis.telemetry.offline` is a dead setting — **fixed (honest copy)**

It is contributed, documented, and asserted in Electron, but no code reads it. The
description now says “Reserved. AXIS IDE sends no product telemetry; this setting is kept
for compatibility.” Removing it would be a separate manifest/test cleanup; the no-op is
no longer presented as a working privacy switch.

#### 3.9 Post language icon is hard-coded light gray — **fixed**

`media/icons/post.svg` hard-codes `stroke="#C5C5C5"` (good on dark). New
`media/icons/post-light.svg` uses `#424242`; the language icon object points `light` at it
and `dark` at the original.

#### 3.10 Start panel focus and progress announcements — **partially fixed**

The first card on the pick screen now has `autofocus`, so keyboard users land on
**Hosted** without tabbing through the webview body. The step list still cannot use
`aria-live` meaningfully because `StartPanel.show()` reassigns `webview.html` on every
step (a full reload); announcing progress needs an in-place DOM update or a scripted
status region. Also consider not auto-opening when a Pine/`*.axis.json` editor is already
active — that is the focus-steal case in 3.1.

#### 3.11 Compare Engines / Open Chart from a focused chart — **fixed**

`compareEnginesCore` now resolves the active chart's coupled Pine source and chart
document when `activeTextEditor` is undefined, then runs the comparison chart-bound
(`RUN_NO_CHART_SCRIPT_MESSAGE` when the chart has no readable Pine source). `openChart`
on a focused chart reveals that chart instead of asking for a Pine editor. Run/Pick Data
already had the same fallback.

### P2

| Finding | Recommendation |
| --- | --- |
| Activation takes ~3 s cold in Electron; the unpacked extension is ~18 MB (12 MB Pyodide; VSIX ~10 MB). | Instrument `activate()` with `performance.mark` → **AXIS Run**; lazy-import provisioning/Pyodide modules; keep the bundled Pyodide for offline/security. |
| `HISTORY_FETCH` chip always hints “choose Coinbase or Bybit”. | Make the hint exchange-aware or generic (“check the connection, or use Sample candles”). |
| `axis.engine.status` says “local engine stopped” in hosted mode. | Mode-aware copy: hosted endpoint / local state / in-editor Pyodide. |
| LM `axis_set_config` does not clamp `historyBars` to the contributed max (20000). | Clamp in `src/lm/register.ts` and test. |
| 26 settings, no `order`/`tags`. | Add `order` and `tags` for the core six (`engine.mode`, `chart.useMockBars`, `chart.location`, `chart.openBeside`, `run.onSave`, `statusbar.enabled`). |
| Chart toolbar has many icon-only buttons. | Keep the visible labels for primary actions; add a “?”/keyboard help popover only if users ask. |
| `axis.chart.location: tmp` can be purged by the OS, losing drawings. | Document the trade-off in the setting (already partially) and consider a one-time “Keep chart beside the script?” prompt after the first drawing. |

---

## 4. Roadmap

### Phase 0 — this pass (done)

- Post language registration + runtime regression test.
- Chart-focused Run/Stop and Pick Data.
- Deactivation rejection.
- Start-card HTML and walkthrough completion events.
- README install glob.

**Exit:** all gates green; Electron 34/34; no manifest warnings; `.post` opens as `post`.

### Phase 1 — first-run and placement (**done**)

1. Consent gate for the first hosted run (3.1) — `src/host/consent.ts`.
2. Open chart beside + preserve editor focus + `axis.chart.openBeside` (3.2).
3. Tmp chart layout `<hash>/<stem>.axis.json` with legacy fallback (3.2).
4. Tests: consent policy/prompt mapping (unit), openChart column/tab label, run focus
   retention (Electron).

**Exit (met):** a fresh install asks before the first hosted upload; Open Chart shows both
the script and the chart; Ctrl+Enter works from either.

### Phase 2 — friction removal (P1)

1. Chart empty-state hint (3.4) — **done (Phase 2a)**.
2. Cancellable local-engine install (3.5) — **done**.
3. Coinbase 4h validation (3.6) — **done**.
4. README tmp/placement copy (3.7).
5. Telemetry setting decision (3.8) — **done (honest copy)**.
6. Post icon light/dark (3.9) — **done**.
7. Start-panel focus + `aria-live` (3.10) — **autofocus done**; `aria-live` needs an
   in-place step update.
8. Compare Engines / Open Chart from a focused chart (3.11) — **done**.

**Exit (partial):** no dead-end state on a fresh chart; Pick Data cannot produce a
known-unsupported pair without an explanation; Compare/Open Chart work from the chart;
local install is cancellable. The start panel's in-place `aria-live` progress remains.

### Phase 3 — polish and performance (P2)

- Activation instrumentation, lazy imports, VSIX size review.
- Exchange-aware error copy, mode-aware engine status.
- LM clamp, settings order/tags.
- Optional chart help popover.

---

## 5. Verification plan

For every phase:

```bash
bun run lint
bun run check
bun run test:unit
bun run test:coverage:gate
bun run test   # AXIS_IDE_PYNE_VSIX=/path/to/pyne-vscode-*.vsix
bun run package
```

Add these Electron tests (they need real VS Code, not Bun):

1. **Post language** (added): open a temp `.post` file, assert `languageId === 'post'`.
2. **First-run consent** (added, unit): `requestHostedConsent()` covers already-consented
   hosts, non-interactive cancel, all three buttons, and a throwing prompt. A runtime probe
   with a stubbed modal confirmed the message and `aborted` on Cancel.
3. **Chart placement** (added): open `fixtures/orb.pine`, run `axis.openChart`, assert two
   columns, the chart tab label contains `orb` and no hash, and a Run from the script keeps
   `activeTextEditor` on the Pine document.
4. **Chart-focused run** (added): focus the chart, execute `axis.runScript` with
   `pyodide` mode and `allowPyodide: false`, assert the result is not
   `RUN_NO_PINE_MESSAGE` and no network call happens.
5. **Pick Data from chart**: assert the chart document fields change (mock the quick picks
   or extract the target-resolution helper into a pure function). Not yet covered.
6. **Install cancel** (added, unit): aborts before/during the Python probe, venv, pip,
   verification, download, checksum, and extract. The host kill path is type-checked; a
   full UI cancel test needs a manual `withProgress` interaction.
7. **Empty hint** (added, unit): `emptyHintState()` covers no content, each content kind,
   bars not ready, running, and host error; `chart-html` asserts `#chart-empty` ships.
8. **Coinbase 4h** (added, unit): `timeframeSupportedByExchange()` rejects only Coinbase
   + 4h; the command offers Use 1h / Switch to Bybit / Cancel.
9. **Compare/Open Chart from a focused chart**: the fallback is type-checked and follows
   the same active-chart resolution as Run; add an Electron test when the suite can focus
   a chart reliably.

Metrics to watch after Phase 1–2:

- Time from install to first painted plot (target: under 60 s, no docs needed).
- Number of actions before the first run (target: open fixture → Ctrl+Enter).
- Focus retention after Run (editor keeps focus when the chart is visible).
- Error recovery: every `showErrorMessage` has a next action or a named command.
- Activation time and VSIX size (report in the changelog).

---

## 6. Constraints to preserve

- Secrets stay in `ExtensionContext.secrets`; no key material in settings, logs, fixtures,
  output channels, or webview messages.
- Chart CSP stays paint-only unless `axis.engine.allowPyodide`; update
  `docs/csp-matrix.md` before any runtime CSP change.
- No competitor dossiers; no `TV.*` / fake Pine builtins.
- The host↔webview protocol mirror stays deliberate; drift is caught by
  `src/protocol/wire-parity.test.ts`.
- Pure-host coverage floor stays at 100%; new pure helpers need tests.
- AGPL-3.0-only headers; “version 3 only”.
