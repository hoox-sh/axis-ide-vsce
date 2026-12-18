<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# AXIS shared webview assets (`webview/shared/`)

Only `tokens.css` and this README remain here after the lightweight-core cleanup.

| File | Role |
|------|------|
| `tokens.css` | `--axis-*` semantic tokens (VS Code vars first, AXIS hex fallbacks last) |

The chart webview imports it directly (`import '../../shared/tokens.css'` in
`webview/chart/src/main.ts`). The `@axis-shared` alias in
`webview/chart/vite.config.ts` still points at this directory.

Former contents were removed as dormant lightweight-core leftovers:
`components.ts`, `components.css`, `theme.css`, `motion.css` (the `ax-*`
design system), `state.ts`, `dom.ts`, `vscode-api.ts`, `announce.ts`,
`clipboard.ts`, and `vite.ts` (`createStudioViteConfig`, zero callers).
They survive only in git history.
