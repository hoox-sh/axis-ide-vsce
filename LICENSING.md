<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# Licensing

How AXIS IDE is licensed, what you may do with it, and what you owe back.
Plain words, not legal advice. The legal text is [LICENSE](./LICENSE).

## What license

AXIS IDE is free software under the GNU Affero General Public License,
**version 3 only** — **AGPL-3.0-only**. There is no "or later" option for
this project.

- Full license text: [LICENSE](./LICENSE)
- SPDX-License-Identifier: AGPL-3.0-only
- Copyright (C) 2026 jango_blockchained

## What it covers

Everything first-party in this repository and in the packaged VSIX:
source code (`src/`, `webview/`, `scripts/`), grammars, themes, snippets,
configuration, docs (including `docs/` and `okf/`), and the installed
extension. Files carry copyright and SPDX headers; their absence does not
make a file proprietary. Build output is not shipped source.

## What the AGPL asks of you

If you distribute this extension, or a modified version of it, you must keep
the copyright and SPDX notices intact and make the corresponding source
available under the same license. If you run a modified version so others
interact with it over a network, the AGPL extends the same source offer to
those network users (section 13). Derivative works stay under the AGPL,
version 3 only — you may not take this proprietary or relicense it under a
different set of terms. Keep the headers; do not strip them and relicense.

AGPL-3.0-only means exactly version 3 applies. There is no AGPL version 4,
and no later-version grant is made for this codebase.

## KD-3: the PYNE sibling is not covered by this license

The sibling extension **PYNE Language Support** (`hoox-sh.pyne`) is licensed
**AGPL-3.0-or-later**, a different grant. The AGPL-3.0-only choice here does
**not** extend to it, and neither does this file. Do not relicense PYNE, do
not strip its notices, and do not treat the two as one license. AXIS IDE,
the AXIS Trading Pack (`hoox-sh.axis-pack`), and AXIS IDE sources are
AGPL-3.0-only; PYNE is AGPL-3.0-or-later. See also `pack/README.md` and
`pack/NOTICE`.

## Third-party components

Full attribution lives in [NOTICE](./NOTICE). In short:

- **Lightweight Charts™** (Apache License 2.0) — the chart renderer bundled
  into the webview. Copyright TradingView, Inc.
- **fancy-canvas** (MIT) — dependency of Lightweight Charts.
- **Pyodide** (Mozilla Public License 2.0) — vendored under
  `vendor/pyodide/`, fetched unmodified from the upstream release. The
  bundled Python standard library (`python_stdlib.zip`) is covered by the
  Python Software Foundation License (PSF-2.0). MPL-2.0 and PSF-2.0 terms
  attach to those upstream files, not to AXIS IDE source.

Build-time tools (esbuild, Vite, TypeScript, Bun, and friends) are used to
build the extension but are **not distributed** with it; they impose no
terms on the shipped artifact.

## Trademarks

Pine Script™ and TradingView® are trademarks of TradingView, Inc.
Cloudflare® is a registered trademark of Cloudflare, Inc. VS Code® is a
trademark of Microsoft Corporation. No endorsement is claimed or implied.
AXIS IDE is an independent, unofficial extension.

## Contributions

By contributing, you agree that your contribution is licensed under the same
terms as the project: AGPL-3.0-only, copyright attributed to the project
authors. Keep the SPDX header style used across the tree.

## No warranty

This program comes with NO WARRANTY, to the extent the law allows. See
sections 15–17 of [LICENSE](./LICENSE). This file is a plain-language
guide, not legal advice; if you need certainty, read the license or ask a
lawyer.
