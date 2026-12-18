<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# Licensing

How the AXIS Trading Pack is licensed, what you may do with it, and what you
owe back. Plain words, not legal advice. The legal text is [LICENSE](./LICENSE).

## What license

The AXIS Trading Pack (`hoox-sh.axis-pack`) is free software under the GNU
Affero General Public License, **version 3 only** — **AGPL-3.0-only**. There
is no "or later" option for this pack.

- Full license text: [LICENSE](./LICENSE) (this directory) — identical to
  the repository-root [`../LICENSE`](../LICENSE)
- SPDX-License-Identifier: AGPL-3.0-only
- Copyright (C) 2026 jango_blockchained

## The pack bundles no code

The pack is an **extension pack** (`extensionPack` in `package.json`). It
ships no source code, no build output, and no third-party binaries — only a
manifest, icon, and docs. Installing the pack installs its members; each
member carries its own license.

## Pack members keep their own licenses

- **hoox-sh.pyne** — PYNE Language Support — **AGPL-3.0-or-later**.
- **hoox-sh.axis-ide** — AXIS IDE — **AGPL-3.0-only** (copyright
  `jango_blockchained`).

The pack's AGPL-3.0-only terms apply to the pack itself, not to the members.
Do not relicense PYNE (KD-3); do not read this file as granting AGPL-3.0-only
terms over PYNE's source. See [NOTICE](./NOTICE) for the pack-level notice
and the IDE's own NOTICE for its third-party attributions (Lightweight
Charts™ Apache-2.0, fancy-canvas MIT, Pyodide MPL-2.0 + PSF stdlib).

## What the AGPL asks of you

If you redistribute this pack or a modified version of it, keep the copyright
and SPDX notices intact and make the corresponding source available under the
same license. If you run a modified version so others interact with it over a
network, the AGPL extends the same source offer to those users (section 13).
Derivative works stay under AGPL-3.0-only. Keep the headers; do not strip
them and relicense.

## Trademarks

Pine Script™ and TradingView® are trademarks of TradingView, Inc.
Cloudflare® is a registered trademark of Cloudflare, Inc. VS Code® is a
trademark of Microsoft Corporation. No endorsement is claimed or implied.
The AXIS Trading Pack is an independent, unofficial extension pack.

## Contributions

By contributing, you agree that your contribution is licensed under the same
terms as the pack: AGPL-3.0-only, copyright attributed to the project
authors. Keep the SPDX header style used across the tree.

## No warranty

This pack comes with NO WARRANTY, to the extent the law allows. See sections
15–17 of [LICENSE](./LICENSE). This file is a plain-language guide, not legal
advice; if you need certainty, read the license or ask a lawyer.
