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

Lightweight VS Code / VSCodium extension. Core surface: **chart + run + desk/start**. One activity-bar view (`axis` / `axis.desk`). No Watchlist / Alerts / Plugins / Workers / Layers / Scripts studios.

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

- **Open Chart once / reuse:** `axis.openChart` opens or focuses the sibling `*.axis.json` chart in `ViewColumn.Active` (does **not** default to a Beside split). Walkthrough fixture may still teach a split.
- **Subpanes:** price pane + optional **volume** and **oscillator** panes (Lightweight Charts multi-pane). Toolbar Vol/Osc collapse; `plot_meta.pane` / hints route oscillators.
- Sibling `*.axis.json` remembers symbol, interval, drawings, optional `barsPath`, script inputs.
- Inputs pane: bool / number / source / color / string|enum; Apply re-runs with overrides.
- Strategy runs show stats, equity, trade table; a later indicator run clears the report.

### Commands users/agents care about

| Command | Id |
| --- | --- |
| Choose How to Run | `axis.start` |
| Open Chart | `axis.openChart` |
| Run Script / Stop Run | `axis.runScript` / `axis.stopRun` (Ctrl/Cmd+Enter toggles) |
| Show Run Output | `axis.showRunOutput` |
| Pick Data | `axis.pickData` |
| Install / engine menu | `axis.engine.setup`, `axis.engine.menu`, start/stop/status |
| Bar debug | `axis.debug.start`, `axis.debug.stepBar`, `axis.debug.toggleBarBreakpoint` |
| Secrets (Pro / Worker keys) | `axis.secrets.setProKey`, `axis.secrets.setWorkerKey`, `axis.secrets.clear` |
| Desk / status | `axis.desk.focus`, `axis.statusbar.showPopup` |

Hard dependency: `extensionDependencies: ["hoox-sh.pyne"]`.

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
- Does not require Marketplace MCP tools for basic chart/run help (do not tell users MCP is mandatory unless their install actually exposes those tools).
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
        │  Open Chart → sibling *.axis.json (axis.chart webview)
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
5. `axis.openChart` then `axis.runScript` — reuse the existing chart tab.
6. Read **AXIS Run** output on failures; Stop cancels the POST.

---

## Packaging note (for Engineering)

`.vscodeignore` currently allows only `README.md` and `media/walkthrough-*.md` among markdown. To ship this pack in the VSIX / Copilot instructions contribute, allowlist e.g. `!media/agent/**/*.md` and wire the contribute path to `media/agent/axis-ecosystem.md`.
