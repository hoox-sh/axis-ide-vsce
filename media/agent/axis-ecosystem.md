# AXIS / HOOX ecosystem — Copilot knowledge

Compact facts for agents helping inside **AXIS IDE** (`hoox-sh.axis-ide`). Prefer this file over inventing TradingView host APIs, competitor branding, or restored studios.

Independent, unofficial stack. Not affiliated with TradingView®, Inc. Pine Script™ and TradingView® are trademarks of TradingView®, Inc.

---

## 1. HOOX

- **HOOX** is the open trading stack (org/product framing): PYNE language + evaluate hosts, AXIS charting, edge workers.
- Publisher id: `hoox-sh`. Product sites: `hoox.sh`, `hoox.sh/pyne`, `pynescript.online` (hosted evaluate).
- In the editor, users meet two Marketplace extensions:
  - **AXIS IDE** (`hoox-sh.axis-ide`) — chart + run + desk/start.
  - **PYNE Language Support** (`hoox-sh.pyne`) — language id `pinescript`, hover, diagnostics, completion, themes/grammar.
- Do **not** brand AXIS as a clone of another IDE. Do **not** invent competitor names in user-facing help.
- AXIS themes shipped here: **HOOX AXIS** and **HOOX AXIS Light** only.

---

## 2. Pine Script™ (what AXIS runs)

- Users write Pine in `.pine` / `.pyne` / `.pinev5` / `.pinev6` / `.pinescript` (language id **`pinescript`**).
- AXIS does **not** embed TradingView. It evaluates scripts via **PYNE** (`hoox-pyne` / `pynescript`) and paints results on a Lightweight Charts webview.
- Shipped examples use `//@version=6` (e.g. `examples/sma.pine`, `fixtures/orb.pine`). Prefer real Pine builtins (`ta.*`, `input.*`, `strategy.*`, `plot`, `hline`, …).
- **Never invent** host APIs such as `TV.*`, `TradingView.*`, fake `pine.*` namespaces, or undocumented chart-library methods.
- Engine plot/drawing kinds AXIS expects from a run: `plot`, `hline`, `bgcolor`, `plotshape`, `plotchar`, `plotarrow` (plus envelope fields below). Do not invent other paint kinds.
- Bar debug in AXIS steps **bars**, not Pine source lines. Line-level language intelligence belongs to PYNE.

---

## 3. axis-ide-vsce (AXIS IDE)

Lightweight VS Code / VSCodium extension. Core surface: **chart + run + desk/start**. Chrome is **not** a single activity-bar view. Current `contributes.views` / `viewsContainers`:

| Container | id | Views |
| --- | --- | --- |
| Activity bar | `axis` | `axis.desk` (Chart) |
| Panel | `axisPanel` | `axis.strategy` (Strategy Report), `axis.logs` (Logs), `axis.glyphs` (Glyphs), `axis.colors` (Colors) |

Tab order inside `axisPanel`: Strategy Report, Logs, Glyphs, Colors. There is no activity-bar container `axisPanes`.

No Watchlist / Alerts / Plugins / Workers / Layers / Scripts studios.

### Defaults (truthful today)

| Setting | Default | Meaning |
| --- | --- | --- |
| `axis.chart.useMockBars` | `true` | **Sample** candles — a fresh install paints and runs with no network |
| `axis.datafeed.exchange` | `bybit` | Public candles when Sample is off (`coinbase` \| `bybit`). A removed saved value uses Sample |
| `axis.engine.mode` | `server` | Hosted evaluate |
| `axis.engine.endpoint` | `https://pynescript.online` | Keyless official host (`X-AXIS-Client: ide`) |
| `axis.engine.allowRemoteEndpoint` | `false` | Other remotes need this opt-in |
| `axis.engine.allowPyodide` | `true` | Wasm path allowed when mode is `pyodide` |

**Bars priority** (chart paint and `/run` share one resolver): `barsPath` CSV → Sample → Coinbase or Bybit from `axis.datafeed.exchange`. Sample is the empty-workspace default. Pair symbols stay pair-form (`BTC/USD` → Coinbase `BTC-USD`, `BTC/USDT` → Bybit `BTCUSDT`). A venue HTTP error or an empty candle list is an error, not Sample. No API keys and no orders.

### Chart behavior agents care about

- **Chart on run:** `axis.runScript` creates or reuses the sibling `*.axis.json` chart as a tab in `ViewColumn.Active` — there is no separate Open Chart command, and the extension never creates a Beside split.
- **Profiler:** `axis.profiler.enabled` (default **false**) asks the engine for per-line timings (`profiler: true` on hosted/local `/run`). The editor-title pulse button / `axis.profiler.toggle` flips it and re-runs the active script; edits clear the `%` gutter, and Pyodide runs are not profiled.
- **Subpanes:** price pane + optional **volume** and **oscillator** panes (Lightweight Charts multi-pane). Toolbar Vol/Osc collapse; `plot_meta.pane` / hints route oscillators.
- Sibling `*.axis.json` remembers symbol, interval, drawings, optional `barsPath`, script inputs.
- Inputs pane: bool / number / source / color / string|enum; Apply re-runs with overrides.
- Strategy runs show stats, equity, trade table; a later indicator run clears the report.

### Commands users/agents care about

Palette / contributed commands only (`package.json` `contributes.commands`). Do not invent ids.

| Command | Id |
| --- | --- |
| Choose How to Run | `axis.start` |
| Select Data or Engine | `axis.desk.select` |
| Add Type Declarations | `axis.addTypeDeclarations` (Pine editor only; rewrites untyped `name = expr` bindings in place) |
| Run Script / Stop Run | `axis.runScript` / `axis.stopRun` (Ctrl/Cmd+Enter toggles) |
| Show Run Output | `axis.showRunOutput` |
| Toggle Profiler / Show Last Run Profile | `axis.profiler.toggle` / `axis.profiler.show` |
| Compare Engines | `axis.compareEngines` |
| Pick Data | `axis.pickData` |
| Inspect Selected Trade | `axis.inspectTrade` |
| Create Post (Preview) | `axis.post.create` (untitled `post` doc from a starter scaffold + side preview) |
| Post preview (tab in the active group) | `axis.post.openPreview` |
| Save Post version / set status | `axis.post.saveVersion` / `axis.post.setStatus` |
| Choose Post save layout | `axis.post.chooseLayout` |
| Strategy report / copy CSV | `axis.strategy.show` / `axis.strategy.copyCsv` |
| Logs show / clear | `axis.logs.show` / `axis.logs.clear` |
| Glyphs / Colors | `axis.glyphs.show` / `axis.colors.show` |
| Profiler | `axis.profiler.show` / `axis.profiler.toggle` |
| Install / engine menu | `axis.engine.setup`, `axis.engine.menu`, `axis.engine.start` / `axis.engine.stop` / `axis.engine.status` |
| Bar debug | `axis.debug.start`, `axis.debug.stepBar`, `axis.debug.toggleBarBreakpoint` |
| Secrets (Pro / Worker keys) | `axis.secrets.setProKey`, `axis.secrets.setWorkerKey` (programmatic / LM callers only — no palette, desk, or status-bar entry), `axis.secrets.clear` |
| Status / walkthrough | `axis.statusbar.showPopup`, `axis.statusbar.toggle`, `axis.openWalkthroughFixture` |

Hard dependency: `extensionDependencies: ["hoox-sh.pyne"]`.

### Copilot (13 languageModelTools)

AXIS is **LM-first**. This extension contributes **13** `#axis_*` tools (`contributes.languageModelTools`; `canBeReferencedInPrompt: true`). MCP is **not** provided by this extension and is **not** restored: no `mcpServerDefinitionProviders`, no Chat Participants, no `axis.mcp.*` settings. Do **not** tell users to configure `mcpServerDefinitionProviders`. Do not tell users MCP is mandatory.

| Tool | Purpose |
| --- | --- |
| `#axis_run_script` | Run the active Pine/PYNE buffer (scrubbed summary) |
| `#axis_compare_engines` | Same script on two engines; divergence counts |
| `#axis_stop_run` | Abort the in-flight run |
| `#axis_show_run_output` | Reveal the AXIS Run output channel |
| `#axis_pick_data` | Sample / CSV / Coinbase / Bybit |
| `#axis_set_config` | Product settings only (never API keys) |
| `#axis_get_status` | Settings, secrets presence, engine, last-run counts |
| `#axis_inspect_trade` | Last strategy-table trade snapshot |
| `#axis_engine_control` | Local engine status / start / stop / setup / menu |
| `#axis_secrets_prompt` | Presence or SecretStorage prompts (never key values) |
| `#axis_desk` | Choose How to Run / walkthrough / statusbar |
| `#axis_agent_knowledge` | Knowledge packs in `media/agent/` — this ecosystem pack + the **pine-v6-oop** Pine Script v6 writing skill (`pack` param) |

---

## 4. pyne-worker / Pro `/run` envelope

Evaluate hosts implement **`POST {endpoint}/run`**. AXIS’s default hosted endpoint is `https://pynescript.online` (same contract family as Flask Pro / pyne-worker). Local mode starts managed `pyne-backend` on loopback and uses the same transport.

### What the IDE posts

Body shape (see `src/run/engine-http.ts`):

```json
{
  "script": "//@version=6\n...",
  "data": [/* OHLCV bars */],
  "mode": "auto|interpret|compile",
  "symbol": "BTC/USDT",
  "inputs": { "Length": 14 },
  "timeframe": "1h",
  "from_bar": 0,
  "to_bar": 199
}
```

- Always sends `X-AXIS-Client: ide`. Open-beta hosted runs may be keyless; when a key is set, both `Authorization: Bearer` and `X-API-Key` go out.
- Official `pynescript.online` is always allowed; other remotes need `axis.engine.allowRemoteEndpoint`.
- If an older Flask schema rejects `timeframe` (`UNKNOWN_FIELDS`), AXIS retries once without it.
- Round-trip budget ~30s; Stop aborts in-flight runs.

### Success fields AXIS paints

`status`, `plots` / `series`, `plot_meta`, `drawings`, `inputs`, `logs`, strategy/events/report pieces, optional `times` / `window` (`from_bar`/`to_bar`).

### What AXIS does **not** fake

- Does not pretend Pyodide / local-subset is full Numba compile, R2, or cron.
- Pyodide / local-subset log `uploaded=0`; subset covers OHLCV refs, `ta.sma`, simple assigns, `input.*`, and a single `strategy.entry` when Wasm cannot start.
- MCP is **not** provided by this extension and is **not** restored (`mcpServerDefinitionProviders` absent). Do **not** tell users to configure MCP. Do not tell users MCP is mandatory for chart/run help.
- Ignores worker-only management routes the IDE does not call (`/cron`, `/scripts` admin, ingest, etc.) unless the user is operating those hosts outside AXIS.

`pyne-worker` itself is the edge Cloudflare Worker evaluate host (limits such as wall timeout / envelope size apply there). AXIS may point at hosted Pro, local backend, or (when mode is `pyodide`) in-editor Wasm — all speak the `/run` envelope to the chart.

---

## 5. pyne-lsp-vsce / `hoox-sh.pyne`

- Sister extension **PYNE Language Support** (`hoox-sh.pyne`); repo often `pyne-lsp-vsce`.
- Owns: TextMate grammar, semantic tokens, **hover**, diagnostics, completion, signature help, format (when enabled), convert helpers, PYNE themes (Void / Signal / Volt / Day live in PYNE — not duplicated as a second pack inside AXIS).
- AXIS does **not** register a Pine `HoverProvider`. If hover is wrong, fix PYNE / the language server — not AXIS chart code.
- Language id stays **`pinescript`**. Do not introduce a second chart editor in PYNE.

---

## 6. How the pieces fit

```text
  .pine / .pyne  ──edit/intel──►  hoox-sh.pyne (LSP, hover, color)
        │
        │  Run Script → sibling *.axis.json (axis.chart webview)
        │  Pick Data / Sample / CSV / venue
        ▼
  AXIS run  ──POST /run──►  hosted pynescript.online
            ──or local──►  pyne-backend (loopback)
            ──or wasm───►  Pyodide / local-subset
        │
        ▼
  envelope (plots, plot_meta, drawings, inputs, strategy, window)
        │
        ▼
  AXIS chart paint (price + volume/osc subpanes, inputs, strategy report)
```

**Agent checklist**

1. Write valid Pine; do not invent TV host APIs.
2. Ensure PYNE is installed for language features.
3. Confirm bars (Sample default, or Pick Data / CSV / venue).
4. Choose engine via `axis.start` if needed (hosted default).
5. `axis.runScript` — creates or reuses the chart tab and runs.
6. Read **AXIS Run** output on failures; Stop cancels the POST.

---

## Packaging

These packs **are packaged**. `.vscodeignore` allowlists `!media/agent/` and `!media/agent/**` (after the global `**/*.md` exclude). Copilot reads excerpts via `#axis_agent_knowledge` — `pack: "ecosystem"` for this file, `pack: "pine-v6-oop"` for the Pine Script v6 OOP indicator/strategy writing skill, default `all` serves both.
