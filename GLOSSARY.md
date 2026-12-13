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

# Glossary

How axis-ide names things. Read this before naming a module, route, event,
state, or command — and add a term here in the same change that coins it.

Format: **Term** — one line. _Avoid:_ the near-synonym that causes drift.

<!-- oo:glossary-seed — delete this marker once every TODO below is filled in. -->

## Project terms

- **TODO** — replace this with the first domain term the team coins. _Avoid:_ TODO.
- **axis-ide** — AXIS chart IDE for VS Code — run Pine Script™ beside the editor with charts, results, and live sessions. Depends on PYNE Language Support (hoox-sh.pyne). Part of the HOOX open trading stack. Unofficial — not affiliated with TradingView, Inc.
- **type1/type2 (Pine qualifiers)** — Pine's two qualifier layers on a declaration: type1 is the qualifier (`series` / `simple` / `const`), type2 is the type (`int` / `float` / `bool` / `string` / `color` / drawing types). _Avoid:_ "type annotation" (too broad).
- **Add Type Declarations** — `axis.addTypeDeclarations` command: inserts missing type1/type2 qualifiers on untyped `name = expr` Pine bindings in the active document. _Avoid:_ "auto-typing".
- **Docs** — TODO: what the docs slice owns, and what it never does.
- **Engineering** — TODO: what the engineering slice owns, and what it never does.
- **Identity** — TODO: what the identity slice owns, and what it never does.
- **Design** — TODO: what the design slice owns, and what it never does.
- **AXIS Post** — first-class `.post` language (a BBCode-like dialect) for TradingView posts: TextMate grammar, snippets, completions, hover docs and diagnostics, all driven by the same parser the preview uses. _Avoid:_ "post snippet".
- **.tvpost** — legacy file-extension alias for `.post`; same language, grammar and commands. _Avoid:_ treating it as a separate language.
- **Post preview** — offline, read-only BBCode renderer webview (`axis.post.openPreview`); no scripts, `default-src 'none'`, `[image]` renders as a placeholder and is never fetched. _Avoid:_ "rendered view".
- **axis.post.layout** — workspace setting choosing where Post saves go: `root` | `media` | `post` | `per-post` (`posts/<slug>/v<N>/`). _Avoid:_ "save path".
- **Post version (save-version)** — `axis.post.saveVersion` writes the next `v<N>` snapshot as `draft`; status lives in a sidecar, never in the file name. _Avoid:_ "autosave".
- **Post status** — lifecycle state of a versioned Post: `draft` | `review` | `published` | `archived`, stored in the version's `.status.json` sidecar. _Avoid:_ "post state".
- **Safe slug** — lowercase [a-z0-9] segments joined by single dashes, ≤80 chars (`^[a-z0-9]+(-[a-z0-9]+)*$`); the naming rule for Post versioned files and any user-chosen file slug in AXIS Post. _Avoid:_ free-form titles as file names.
- **Hosted consent** — one-time per-remote-host approval before a server-mode run sends the script source; stored in `globalState` under `axis.engine.consentHost`, never a setting; save hot reload skips instead of prompting. _Avoid:_ "first-run prompt" (it is per-host, not per-install).
- **Chart beside / `axis.chart.openBeside`** — default `true`; a new chart opens in a second editor column beside the Pine script, an existing chart reuses its column, and a same-group chart takes focus. _Avoid:_ "chart tab" (beside means a second column).
- **Empty-chart hint** — "No plots yet — run a script" note over a settled chart with no plots, engine drawings, strategy, or divergence; hidden while running or on a host error. _Avoid:_ "empty state" (it only appears once bars are ready).
- **Legacy tmp chart** — old `<tmp>/axis-charts/<stem>-<hash>.axis.json` path; reused only when it already exists; new charts use `<tmp>/axis-charts/<hash>/<stem>.axis.json`. _Avoid:_ "hash folder" (the whole path).
- **Desk Flow** — data/engine flow section in the AXIS desk; previously called the sidebar flowchart. _Avoid:_ "sidebar flowchart" (stale term).

<!-- oo:glossary:begin -->
## Engineering vocabulary

Shared ground for humans and seats, adapted from the codebase-design skill.
Use these terms exactly; do not substitute near-synonyms.

- **Module** — anything with an interface and an implementation. Scale-agnostic: a function, a package, or a tier-spanning slice. _Avoid:_ unit, component, service.
- **Interface** — everything a caller must know: the signature plus invariants, ordering constraints, error modes, required configuration. _Avoid:_ API, signature (both too narrow).
- **Implementation** — what sits behind the interface. _Avoid:_ guts, internals.
- **Depth** — leverage at the interface: how much behaviour a caller exercises per unit of interface learned. A deep module hides a lot behind a small interface.
- **Seam** — where you can alter behaviour without editing in that place; the location where an interface lives. _Avoid:_ boundary (overloaded with bounded context).
- **Adapter** — a concrete thing that satisfies an interface at a seam. _Avoid:_ wrapper, shim.
- **Leverage** — what callers get from depth.
- **Locality** — what maintainers get from depth: change, bugs, and verification concentrate in one place.
- **Deep module** — small interface, large implementation. The default goal.
- **Shallow module** — the interface is nearly as complex as the implementation; complexity leaks to every caller. _Avoid:_ pass-through helpers.

## Maintaining this file

1. Coin the term in code and here in the same change.
2. One line per term; link the doc that owns the detail instead of growing entries.
3. If this file and the code disagree, one of them is wrong — fix it in the same change.
4. Reviewers: flag domain terms that appear without an entry here.
<!-- oo:glossary:end -->
