<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# AXIS Trading Pack

**Extension pack** that installs [PYNE Language Support](https://marketplace.visualstudio.com/items?itemName=hoox-sh.pyne) (`hoox-sh.pyne`) and [AXIS IDE](https://marketplace.visualstudio.com/items?itemName=hoox-sh.axis-ide) (`hoox-sh.axis-ide`) together.

**0.4.1** · VS Code extension [`hoox-sh.axis-pack`](https://marketplace.visualstudio.com/items?itemName=hoox-sh.axis-pack) · [Open VSX](https://open-vsx.org/extension/hoox-sh/axis-pack)

<div align="center">

![HOOX — Distributed by design](https://raw.githubusercontent.com/hoox-sh/axis-ide-vsce/HEAD/brand/png/tagline-distributed-by-design-github-1280x640-br-split-dark.png)

[![HOOX](https://img.shields.io/badge/HOOX-mesh-f38020?style=flat-square)](https://github.com/hoox-sh/hoox)
[![PYNE](https://img.shields.io/badge/PYNE-engine-3776ab?style=flat-square)](https://github.com/hoox-sh/pyne)
[![AXIS](https://img.shields.io/badge/AXIS-chart-5a0fc8?style=flat-square)](https://github.com/hoox-sh/axis)
[![CI](https://img.shields.io/github/actions/workflow/status/hoox-sh/axis-ide-vsce/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/hoox-sh/axis-ide-vsce/actions/workflows/ci.yml)
[![version](https://img.shields.io/badge/version-0.4.1-5a0fc8?style=flat-square)](https://github.com/hoox-sh/axis-ide-vsce/releases)
[![License](https://img.shields.io/badge/license-AGPL--3.0--only-6b7280?style=flat-square)](./LICENSE)

[hoox.sh](https://hoox.sh) · [hoox.sh/axis](https://hoox.sh/axis)

</div>

This directory (`pack/`) is the **extension pack** that installs PYNE (the engine client) + AXIS IDE (the chart) together; [HOOX](https://github.com/hoox-sh/hoox) is the mesh.

---

| | |
| --- | --- |
| **Pack id** | `hoox-sh.axis-pack` |
| **License** | [AGPL-3.0-only](./LICENSE) |
| **Members** | `hoox-sh.pyne`, `hoox-sh.axis-ide` |

Part of the **[HOOX](https://hoox.sh) open trading stack**. Sister products: **[PYNE](https://hoox.sh/pyne)** (Pine language tooling) and **[AXIS](https://hoox.sh/axis)** (charting PWA). Lightweight core: chart custom editor + **Pyodide default on** + Pro/CF worker options. **No activity-bar studios.**

> Independent, unofficial pack. **Not** affiliated with, endorsed by, or sponsored by TradingView, Inc.
> Pine Script™ and TradingView® are trademarks of TradingView, Inc.

## Install

From the VS Code / Open VSX Marketplace, search for **AXIS Trading Pack**, or install the VSIX:

```bash
bun run pack:package                 # from repo root → pack/axis-pack-0.4.1.vsix
code --install-extension pack/axis-pack-0.4.1.vsix
```

From the repository root: `bun run pack:package`.

## Ecosystem

```
                    https://hoox.sh
           ┌──────────────┼──────────────┐
           ▼              ▼              ▼
         HOOX            PYNE           AXIS
    (edge execution)  (Pine engine)  (charting UI)
```

| Product             | Role                                                                       | Docs                                           |
| ------------------- | -------------------------------------------------------------------------- | ---------------------------------------------- |
| **HOOX**            | Signal in → risk → CEX / DEX hop → notify                                  | [docs.hoox.sh](https://docs.hoox.sh)           |
| **PYNE**            | Pine Script™ grammar, AST, dual-engine runtime, LSP, Pro API               | [hoox.sh/pyne/docs](https://hoox.sh/pyne/docs) |
| **AXIS**            | Installable charting PWA (Solid + Vite; offline via Pyodide)               | [hoox.sh/axis/docs](https://hoox.sh/axis/docs) |
| **AXIS IDE**        | VS Code extension: chart, run, and bar debug beside the editor             | [hoox.sh/axis](https://hoox.sh/axis)           |
| **AXIS Trading Pack** | Extension pack: installs PYNE + AXIS IDE together (this directory)       | [hoox.sh/axis](https://hoox.sh/axis)           |

Satellites: [PyneTS](https://github.com/hoox-sh/pynets), [pyne-worker](https://github.com/hoox-sh/pyne-worker), [pyne-agent-worker](https://github.com/hoox-sh/pyne-agent-worker), [pyne-lsp / pyne-vscode](https://github.com/hoox-sh/pyne-lsp-vsce), [axis-plugin-boilerplate](https://github.com/hoox-sh/axis-plugin-boilerplate).

**KD-3:** pack member **PYNE** (`hoox-sh.pyne`) remains **AGPL-3.0-or-later**. Do not treat pack/IDE AGPL-3.0-only as applying to PYNE, and do not relicense PYNE as AGPL-3.0-only.

---

## License

**SPDX:** AGPL-3.0-only · Copyright (C) 2026 jango_blockchained · [LICENSE](./LICENSE) · [LICENSING.md](./LICENSING.md) · [NOTICE](./NOTICE).

GNU Affero General Public License **version 3 only**. No “or later” option for this pack or for **AXIS IDE** (`hoox-sh.axis-ide`).

Educational and research use. Trading involves substantial risk of loss. This is not financial advice.

_Pine Script™_ and _TradingView®_ are trademarks of [TradingView®, Inc.](https://www.tradingview.com/); _Cloudflare®_ is a trademark of Cloudflare, Inc. AXIS Trading Pack is an independent, unofficial extension pack. It is not affiliated with, authorized by, sponsored by, or endorsed by TradingView®, Inc. or Cloudflare, Inc.
