<!--
Copyright (C) 2026 jango_blockchained
SPDX-License-Identifier: AGPL-3.0-only
-->

# Agent knowledge (AXIS IDE)

Markdown packs **shipped in the VSIX** for Copilot / language-model instructions.

| File | Purpose |
| --- | --- |
| [`axis-ecosystem.md`](./axis-ecosystem.md) | HOOX + Pine + AXIS IDE + `/run` + PYNE LSP + Copilot 13-tool LM-first surface + how the pieces fit |
| [`pine-v6-oop.md`](./pine-v6-oop.md) | Pine Script v6 indicator & strategy writing skill: v6 semantic deltas, OOP core (UDTs + methods + enums), indicator/strategy patterns, pitfall checklist |

**Packaging:** `.vscodeignore` allowlists `!media/agent/` and `!media/agent/**`. All files ship in the installed extension. Copilot reads the packs through `#axis_agent_knowledge` (optional `pack` param: `all` \| `ecosystem` \| `pine-v6-oop`). Docs owns the prose; Engineering owns the LM contribute.

AXIS is LM-first. This extension does **not** provide MCP (`mcpServerDefinitionProviders` is absent; MCP is not restored). Do not tell users to configure MCP.
