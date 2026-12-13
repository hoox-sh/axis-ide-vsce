# AXIS IDE

A chart for Pine Script™, in the editor.

You write Pine Script™. You open a chart beside the file. You hit Ctrl+Enter (Cmd+Enter on a Mac). The plot lands on the candles right next to your script. That's the whole idea.

![The script and the chart after a run](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/hero.gif)

AXIS IDE is the chart and the run (`hoox-sh.axis-ide`). PYNE (`hoox-sh.pyne`) is the language extension: color, hover, warnings, and completion. You need PYNE to write Pine; AXIS is what runs it and paints the picture.

AXIS IDE also ships two color themes, **HOOX AXIS** and **HOOX AXIS Light**, with Pine Script / PYNE token colors and chart up/down colors that match the candles.

Independent, unofficial extension. Not affiliated with, endorsed by, or sponsored by TradingView®, Inc.
Pine Script™ and TradingView® are trademarks of TradingView®, Inc.

## Chart beside the script

Open a `.pine` or `.pyne` file and choose **AXIS: Open Chart**. The chart opens beside the script by default, so both stay visible. A chart file (`*.axis.json`; temp by default) remembers the symbol, the timeframe, and any trendlines you draw. Turn off `axis.chart.openBeside` if you prefer the chart as a tab in the script's group.

![Chart beside the script](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/chart-beside-script.png)

## Run & Stop

**AXIS: Run Script** and **AXIS: Stop Run** share one key: Ctrl+Enter (Cmd+Enter on a Mac). Stop shows up while a run is going. The same key runs/stops when the chart is focused, and a normal run keeps typing focus in the script when the chart is beside it. Saving a Pine script that is coupled to an open chart re-runs it and hot-reloads the chart automatically; the script goes to the selected engine. Turn this off with `axis.run.onSave`.

**AXIS: Choose How to Run** picks the engine. **Hosted** is the default: AXIS sends the script to `pynescript.online`. The first hosted run asks before the source leaves the machine; the approval is for the current host. Switching to a different host asks again; **This computer** installs the PYNE engine here and does not send the script. **In the editor** runs Pine in Pyodide and logs `uploaded=0`. Numba, sessions, and cron are not available there. If Pyodide cannot start, the run fails with a message pointing at the hosted engine or the local install — AXIS never fabricates strategy results locally.

![AXIS run output](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/run-output.png)

## Plots & Inputs

Run a study and the line shows up on the candles. `examples/sma.pine` plots an SMA and opens **Inputs** with Length and Source. Apply runs again with those values. The chart can also paint a histogram, an area, a fill, bars, candles, a horizontal line, and shapes when a run returns them.

![Close, an SMA, and the Length input](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/plots-and-inputs.png)

## Strategy results

A strategy gets a short stats line, an equity sparkline, and a trade table. Click a trade to jump to that bar. `examples/strategy.pine` enters long on the first bar. The next indicator run clears the report so it doesn't linger.

![Strategy stats, equity, and the entry](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/strategy-results.png)

## Drawings (trendline)

**Trendline** draws a line on the candles and saves it in the sibling `*.axis.json`. Lines, labels, boxes, tables, and fills from the script are drawn when a run returns them.

![A trendline saved on the chart](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/drawings.png)

## Pick a symbol

**AXIS: Pick Data** asks for a symbol, then a timeframe (`1m`, `5m`, `15m`, `1h`, `4h`, or `1d`). Bars can come from a CSV in the workspace, from sample candles, or from public **Coinbase** or **Bybit** candles. Symbols stay pair-form (`BTC/USD`, `BTC/USDT`). Sample candles are on by default (`axis.chart.useMockBars`) so a fresh install never calls the network.

![Pick a symbol](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/pick-data.png)

## Step a bar / debug

**AXIS: Start Bar Debug** opens the debug view on the script and parks on a bar. **AXIS: Step Bar** moves one bar. Variables show the candle and the series, with Pine `na` where a value is missing. This isn't a line-by-line script debugger — use **AXIS: Toggle Bar Breakpoint** to stop on a bar.

Hover, diagnostics, and completion live in PYNE, not in AXIS.

![Bar debug with the script open](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/bar-debug.png)

## HOOX AXIS themes

**HOOX AXIS** is the dark theme (near-black surfaces, periwinkle accent, pale periwinkle strings and soft lavender numbers). **HOOX AXIS Light** is the light pair. Both color Pine Script / PYNE scopes, including plot and builtin calls, and chart greens and reds use the same up/down pair as the candles.

Pick either with **Preferences: Color Theme**. The `examples/` folder sets HOOX AXIS when you open that folder.

![Pine Script colored with the HOOX AXIS theme](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/media/screenshots/theme-pine.png)

## Live candles (Coinbase and Bybit)

Sample candles are the default, so a fresh install paints and runs without calling the network. For public candles, set `axis.chart.useMockBars` to `false` and pick `axis.datafeed.exchange` (`bybit` when nothing is saved, or `coinbase`). The desk **Flow** section sets both. **AXIS: Pick Data** offers the same Coinbase / Bybit choice. Symbols stay pair-form: `BTC/USD` maps to Coinbase `BTC-USD`, and `BTC/USDT` maps to Bybit `BTCUSDT` (spot). One request per history load. No API key and no orders. Coinbase Exchange does not offer `4h`. A removed saved exchange uses Sample candles instead of fetching. An HTTP error or an empty candle list fails the chart and the run.

## AXIS side panel

The **AXIS** icon on the activity bar opens the chart desk. It shows the symbol, the timeframe, where the bars come from (**CSV**, **Sample**, **Coinbase**, or **Bybit**), and the engine. Run, Stop, Open Chart, Pick Data, bar debug, the engine menu, and **Create Post (Preview)** (Post group) are buttons on that panel. The same Run and Open Chart actions sit in the panel's title bar.

## Post files

`.post` and `.tvpost` files are a first-class language. You get tag completions, hover docs, and diagnostics for the BBCode subset (`[b]`, `[i]`, `[s]`, `[url=]`, `[pine]`, `[list]`, `[list=1]`, `[*]`, `[quote]`, `[image]`) — driven by the same parser that renders the preview, so the editor never warns about something the preview accepts. Unknown tags render as literal text in the preview, and `[pine]` blocks are raw.

**AXIS: Create Post (Preview)** (also the desk sidebar's **Post** group) opens an untitled `post` document seeded with a short starter scaffold and shows the preview to the side — no save required. **AXIS: Open Post Preview** shows the rendered file; **AXIS: Open Post Preview to the Side** opens it next to the editor, Markdown-preview style. Each source document keeps its own preview, and the preview follows edits live; `Ctrl+Shift+V` / `Cmd+Shift+V` opens it in place, `Ctrl+K V` / `Cmd+K V` opens it to the side. The preview is offline and read-only; `[image]` renders a placeholder and nothing is ever fetched.

Ctrl+S saves a `.post` file like any other file. When you want a versioned snapshot, **AXIS: Save Post Version** writes the next `v<N>` next to the post; **AXIS: Set Post Status** (`draft`, `review`, `published`, `archived`) writes a `.status.json` sidecar (never part of the file name); **AXIS: Choose Post Save Layout** picks where versions go — workspace root, `media/`, `post/`, or `posts/<slug>/v<N>/` (stored in `axis.post.layout`). Cancelling the layout dialog writes nothing. To embed an image, use `[image]https://…[/image]`; there is no upload button.

## Status bar

A HOOX mark sits in the status bar. Next to it is the open symbol and timeframe (`BTC/USDT · 1h`). While a script runs, the label spins. Click the button to open the AXIS side panel. The full command list is still **AXIS: Show AXIS Menu**. Turn the button off with `axis.statusbar.enabled`.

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

License: AGPL-3.0-only. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

Bugs and questions: <https://github.com/hoox-sh/axis-ide-vsce/issues>
