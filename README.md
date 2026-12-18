<!--
  Copyright (c) 2026 HOOX · jango-blockchained (hoox-sh)
  SPDX-License-Identifier: AGPL-3.0-only
-->

# AXIS IDE

A chart for Pine Script™, in the editor.

**0.5.4** · VS Code extension [`hoox-sh.axis-ide`](https://marketplace.visualstudio.com/items?itemName=hoox-sh.axis-ide) · requires PYNE [`hoox-sh.pyne`](https://marketplace.visualstudio.com/items?itemName=hoox-sh.pyne)

<div align="center">

![HOOX — Distributed by design](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/brand/png/tagline-distributed-by-design-github-1280x640-br-split-dark.png)

[![HOOX](https://img.shields.io/badge/HOOX-mesh-f38020?style=flat-square)](https://github.com/hoox-sh/hoox)
[![PYNE](https://img.shields.io/badge/PYNE-engine-3776ab?style=flat-square)](https://github.com/hoox-sh/pyne)
[![AXIS](https://img.shields.io/badge/AXIS-chart-5a0fc8?style=flat-square)](https://github.com/hoox-sh/axis)
[![CI](https://img.shields.io/github/actions/workflow/status/hoox-sh/axis-ide-vsce/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/hoox-sh/axis-ide-vsce/actions/workflows/ci.yml)
[![version](https://img.shields.io/badge/version-0.5.4-5a0fc8?style=flat-square)](https://github.com/hoox-sh/axis-ide-vsce/releases)
[![VS Code](https://img.shields.io/badge/VS_Code-1.95%2B-0078d4?style=flat-square&logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/)
[![Bun](https://img.shields.io/badge/Bun-1.4%2B-000000?style=flat-square&logo=bun&logoColor=white)](https://bun.sh)
[![tests](https://img.shields.io/badge/tests-1%2C645-22c55e?style=flat-square)](src/)
[![coverage](https://img.shields.io/badge/coverage-100%25-22c55e?style=flat-square)](scripts/check-coverage.mjs)
[![License](https://img.shields.io/badge/license-AGPL--3.0--only-6b7280?style=flat-square)](LICENSE)

[hoox.sh](https://hoox.sh) · [hoox.sh/axis](https://hoox.sh/axis) · [docs](https://hoox.sh/axis/docs) · [CHANGELOG](CHANGELOG.md)

</div>

AXIS IDE is the **VS Code extension**: the chart, the run, and the bar debugger in the editor. [PYNE](https://github.com/hoox-sh/pyne) is the engine; [HOOX](https://github.com/hoox-sh/hoox) is the execution mesh; [AXIS](https://github.com/hoox-sh/axis) is the chart. All publish under [hoox.sh](https://hoox.sh).

---

You write Pine Script™. You open the chart as a tab. You hit Ctrl+Enter (Cmd+Enter on a Mac). The plot lands on the candles.

![The script and the chart after a run](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/hero.gif)

AXIS IDE is the chart and the run (`hoox-sh.axis-ide`). PYNE (`hoox-sh.pyne`) is the language extension: color, hover, warnings, and completion. You need PYNE to write Pine; AXIS is what runs it and paints the picture.

AXIS IDE also ships two color themes, **HOOX AXIS** and **HOOX AXIS Light**, with Pine Script™ / PYNE token colors and chart up/down colors that match the candles.

Independent, unofficial extension. Not affiliated with, endorsed by, or sponsored by TradingView®, Inc.
Pine Script™ and TradingView® are trademarks of TradingView®, Inc.

## Chart as a tab

Open a `.pine` or `.pyne` file and press Ctrl+Enter (or **AXIS: Run Script**). The chart opens as a tab in the active editor group — the extension never splits your window. If you want the script and the chart visible together, drag the chart tab to the side yourself. A chart file (`*.axis.json`; temp by default) remembers the symbol, the timeframe, and any trendlines you draw.

![The script and the chart side by side](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/chart-beside-script.png)

## Run & Stop

**AXIS: Run Script** and **AXIS: Stop Run** share one key: Ctrl+Enter (Cmd+Enter on a Mac). Stop shows up while a run is going. The same key runs/stops when the chart is focused, and a run reveals the chart tab in the same group. Saving a Pine script that is coupled to an open chart re-runs it and hot-reloads the chart automatically; the script goes to the selected engine. Turn this off with `axis.run.onSave`.

**AXIS: Choose How to Run** picks the engine. **Hosted** is the default: AXIS sends the script to `pynescript.online`. The first hosted run asks before the source leaves the machine; the approval is for the current host. Switching to a different host asks again; **This computer** installs the PYNE engine here and does not send the script. **In the editor** runs Pine in Pyodide and logs `uploaded=0`. Numba, sessions, and cron are not available there. If Pyodide cannot start, the run fails with a message pointing at the hosted engine or the local install — AXIS never fabricates strategy results locally.

![AXIS run output](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/run-output.png)

![Choose how to run: Hosted, This computer, or In the editor](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/choose-engine.png)

## Plots & Inputs

Run a study and the line shows up on the candles. `examples/sma.pine` plots an SMA and opens **Inputs** with Length and Source. Apply runs again with those values; **Reset** restores every input to its declared default. The chart can also paint a histogram, an area, a fill, bars, candles, a horizontal line, and shapes when a run returns them. **Info** in the Inputs header adds a declaration line per input (type, default, range, step, options, group); **Groups** shows a numbered gutter overlay for `group=` sections. Both toggles are remembered.

![Close, an SMA, and the Length input](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/plots-and-inputs.png)

## Strategy results

A strategy gets a short stats line, an equity sparkline, and a trade table. Click a trade to jump to that bar. `examples/strategy.pine` enters long on the first bar. The next indicator run clears the report so it doesn't linger. **AXIS: Copy Strategy Trades as CSV** copies the table, and **AXIS: Export Strategy Trades as CSV…** writes it to a file.

![Strategy stats, equity, and the entry](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/strategy-results.png)

## Drawings (trendline)

**Trendline** draws a line on the candles and saves it in the sibling `*.axis.json`. Lines, labels, boxes, tables, and fills from the script are drawn when a run returns them. The Draw menu also has Ray, Arrow, Rect, Ellipse, H-Line, V-Line, Text, a non-persistent **Measure** tool (two clicks show Δprice, Δ%, duration, and bar count), color/width controls for the next drawing, and **Delete last** / **Clear all** for user drawings. The toolbar **Go to** control scrolls to the nearest bar for a UTC date/time.

![A trendline saved on the chart](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/drawings.png)

![The drawing tools menu: Trendline, Ray, Rect, H-Line, V-Line, Arrow, Ellipse, Text](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/chart-draw-tools.png)

## Pick a symbol

**AXIS: Pick Data** asks for a symbol, then a timeframe (`1m`, `5m`, `15m`, `1h`, `4h`, or `1d`). Bars can come from a CSV in the workspace, from sample candles, or from public **Coinbase** or **Bybit** candles. A CSV path outside the workspace needs a one-time read approval before the chart or a run reads it. Symbols stay pair-form (`BTC/USD`, `BTC/USDT`). Sample candles are on by default (`axis.chart.useMockBars`) so a fresh install never calls the network.

![Pick a symbol](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/pick-data.png)

## Step a bar / debug

**AXIS: Start Bar Debug** opens the debug view on the script and parks on a bar. **AXIS: Step Bar** moves one bar; **AXIS: Continue to Breakpoint** runs to the next bar breakpoint and **AXIS: Run to Bar…** jumps to a chosen bar. Variables show the candle and the series, with Pine `na` where a value is missing; expand a series to see its `name[0]`, `name[1]`, … history. This isn't a line-by-line script debugger — use **AXIS: Toggle Bar Breakpoint** to stop on a bar.

Hover, diagnostics, and completion live in PYNE, not in AXIS.

![Bar debug with the script, variables, and chart](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/bar-debug.png)

## Profiler (per line)

Turn the profiler on with the pulse button in the editor title (or **AXIS: Toggle Profiler**). AXIS re-runs the active script and asks the engine for per-line timings, then paints a `%` chip at the start of every profiled line, a hot-line accent for the top three, and a hover with ms / execs / share. Editing the script clears the profile; turning the profiler off removes it. Hosted and local engines support it — the in-editor Pyodide calculator does not. The same switch keeps the stage timings behind **AXIS: Show Last Run Profile**.

![Per-line profiler chips on the script](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/profiler.png)

## HOOX AXIS themes

**HOOX AXIS** is the dark theme (near-black surfaces, periwinkle accent, pale periwinkle strings and soft lavender numbers). **HOOX AXIS Light** is the light pair. Both color Pine Script™ / PYNE scopes, including plot and builtin calls, and chart greens and reds use the same up/down pair as the candles. The same two theme files ship with PYNE Language Support (`hoox-sh.pyne`), so the editor colors match in both extensions.

Pick either with **Preferences: Color Theme**. The `examples/` folder sets HOOX AXIS when you open that folder.

![Pine Script colored with the HOOX AXIS theme](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/theme-pine.png)

![Pine Script in the HOOX AXIS Light theme](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/theme-light.png)

## Live candles (Coinbase and Bybit)

Sample candles are the default, so a fresh install paints and runs without calling the network. For public candles, set `axis.chart.useMockBars` to `false` and pick `axis.datafeed.exchange` (`bybit` when nothing is saved, or `coinbase`). The desk **Flow** section sets both. **AXIS: Pick Data** offers the same Coinbase / Bybit choice. Symbols stay pair-form: `BTC/USD` maps to Coinbase `BTC-USD`, and `BTC/USDT` maps to Bybit `BTCUSDT` (spot). One request per history load. No API key and no orders. Coinbase Exchange does not offer `4h`. A removed saved exchange uses Sample candles instead of fetching. An HTTP error or an empty candle list fails the chart and the run.

**AXIS: Pick Data** stops at a **Bars** step so you can choose CSV, Sample candles, Coinbase, or Bybit before the chart loads.

![Choose CSV, Sample candles, Coinbase, or Bybit in Pick Data](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/pick-data-bars.png)

## AXIS side panel

The **AXIS** icon on the activity bar opens the chart desk. It shows the symbol, the timeframe, where the bars come from (**CSV**, **Sample**, **Coinbase**, or **Bybit**), and the engine. The **Flow** section keeps a collapsed **Data** lane and **Engines** lane — each summary shows the live pick (`Data · Bybit`, `Engines · Server (auto)`), and expanding either reveals the full wiring map with one click per choice; the `Sample feeds every engine` bridge sits between them. Run, Stop, Pick Data, bar debug, the engine menu, and **Create Post (Preview)** (Post group) are buttons on that panel. The same Run action sits in the panel's title bar.

![The AXIS side panel with collapsible Flow lanes](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/axis-desk.png)

![Expanded Flow lanes: Data sources and Engines wiring](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/axis-desk-flow.png)

## Post files

`.post` and `.tvpost` files are a first-class language. You get tag completions, hover docs, and diagnostics for the BBCode subset (`[b]`, `[i]`, `[s]`, `[url=]`, `[pine]`, `[list]`, `[list=1]`, `[*]`, `[quote]`, `[image]`) — driven by the same parser that renders the preview, so the editor never warns about something the preview accepts. Unknown tags render as literal text in the preview, and `[pine]` blocks are raw.

**AXIS: Create Post (Preview)** (also the desk sidebar's **Post** group) opens an untitled `post` document seeded with a short starter scaffold and shows the preview as a tab — no save required. **AXIS: Open Post Preview** shows the rendered file in the active group; the preview never opens a split. Each source document keeps its own preview, and the preview follows edits live; `Ctrl+Shift+V` / `Cmd+Shift+V` opens it in place. The preview is offline and read-only; `[image]` renders a placeholder and nothing is ever fetched.

![A .post file and its rendered preview](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/post-preview.png)

Ctrl+S saves a `.post` file like any other file. When you want a versioned snapshot, **AXIS: Save Post Version** writes the next `v<N>` next to the post; **AXIS: Set Post Status** (`draft`, `review`, `published`, `archived`) writes a `.status.json` sidecar (never part of the file name); **AXIS: Choose Post Save Layout** picks where versions go — workspace root, `media/`, `post/`, or `posts/<slug>/v<N>/` (stored in `axis.post.layout`). Cancelling the layout dialog writes nothing. To embed an image, use `[image]https://…[/image]`; there is no upload button.

## Bottom panel: Logs, Glyphs, Colors

**Logs**, **Glyphs**, and **Colors** sit in the AXIS bottom panel beside the Strategy Report.

**Logs** collects the `log.info`, `log.warning`, and `log.error` lines from the last run, with level chips and a **Clear** button (**AXIS: Show Logs**, **AXIS: Clear Logs**).

![Logs in the AXIS bottom panel](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/logs.png)

**Glyphs** is a searchable catalog of plot shapes and characters. Clicking a cell inserts it at the editor cursor, or copies it when no writable editor is open (**AXIS: Show Glyphs**).

![Glyphs pane with plot shapes and symbols](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/glyphs.png)

**Colors** scans the active script for colors and shows each one's Hex, CSS, `color.rgb`, `color.new`, and named forms, with **Replace**, **Copy**, and **Jump** actions (**AXIS: Show Colors**).

![Colors pane with the script's color and Pine formats](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/colors.png)

## Status bar

A HOOX mark sits in the status bar. Next to it is the open symbol and timeframe (`BTC/USDT · 1h`). While a script runs, the label spins. Click the button to open the AXIS side panel. The full command list is still **AXIS: Show AXIS Menu**. Turn the button off with `axis.statusbar.enabled`.

![The HOOX status-bar button and the AXIS menu](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/statusbar.png)

## Install

Search for **AXIS IDE** in the extension view. PYNE is required and installs with it.

From this repo, with [Bun](https://bun.sh):

```bash
bun run package
codium --install-extension axis-ide-*.vsix
```

You need an editor compatible with VS Code 1.95 or newer.

## If you work on this repo

```bash
bun install
bun run check
bun run test:unit
```

Sample scripts live in `examples/`. The walkthrough fixture is `fixtures/orb.pine`.

## Full local engine (optional)

The hosted engine is already the full PYNE runtime. Use the local engine when the script should stay on this machine:

1. Run **AXIS: Install Local Engine** (also offered in the first-run walkthrough). It creates a venv under `globalStorage/pyne-engine`, installs the backend wheel shipped in the VSIX, and switches `axis.engine.mode` to `local`.
2. Run a script with Ctrl+Enter.

No Python 3.10–3.13? Setup downloads a pinned standalone CPython 3.12 (~50 MB, SHA-256 verified) into `globalStorage/pyne-runtime`. Turn off `axis.engine.local.allowDownload` for air-gapped machines and point `axis.engine.local.python` at an interpreter instead.

AXIS starts `pyne-backend` on an ephemeral loopback port and sends runs to it through `/run`. A `PYNE local` status item shows starting / ready / error. **AXIS: Start Local Engine** and **AXIS: Stop Local Engine** control it by hand.

Bugs and questions: <https://github.com/hoox-sh/axis-ide-vsce/issues>

---

## Ecosystem

```
                    https://hoox.sh
           ┌──────────────┼──────────────┐
           ▼              ▼              ▼
         HOOX            PYNE           AXIS
    (edge execution)  (Pine engine)  (charting UI)
```

| Product      | Role                                                                       | Docs                                           |
| ------------ | -------------------------------------------------------------------------- | ---------------------------------------------- |
| **HOOX**     | Signal in → risk → CEX / DEX hop → notify                                  | [docs.hoox.sh](https://docs.hoox.sh)           |
| **PYNE**     | Pine Script™ grammar, AST, dual-engine runtime, LSP, Pro API               | [hoox.sh/pyne/docs](https://hoox.sh/pyne/docs) |
| **AXIS**     | Installable charting PWA (Solid + Vite; offline via Pyodide)               | [hoox.sh/axis/docs](https://hoox.sh/axis/docs) |
| **AXIS IDE** | VS Code extension: chart, run, and bar debug beside the editor (this repo) | [hoox.sh/axis](https://hoox.sh/axis)           |

Satellites: [PyneTS](https://github.com/hoox-sh/pynets), [pyne-worker](https://github.com/hoox-sh/pyne-worker), [pyne-agent-worker](https://github.com/hoox-sh/pyne-agent-worker), [pyne-lsp / pyne-vscode](https://github.com/hoox-sh/pyne-lsp-vsce), [axis-plugin-boilerplate](https://github.com/hoox-sh/axis-plugin-boilerplate).

---

## License

**SPDX:** AGPL-3.0-only · Copyright (C) 2026 jango_blockchained · [LICENSE](./LICENSE) · [LICENSING.md](./LICENSING.md) · [NOTICE](./NOTICE).

Educational and research use. Trading involves substantial risk of loss. This is not financial advice.

_Pine Script™_ and _TradingView®_ are trademarks of [TradingView®, Inc.](https://www.tradingview.com/); _Cloudflare®_ is a trademark of Cloudflare, Inc. AXIS IDE is an independent, unofficial extension. It is not affiliated with, authorized by, sponsored by, or endorsed by TradingView®, Inc. or Cloudflare, Inc.
