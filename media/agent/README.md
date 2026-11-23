# Agent knowledge (AXIS IDE)

Markdown packs **shipped in the VSIX** for Copilot / language-model instructions.

| File | Purpose |
| --- | --- |
| [`axis-ecosystem.md`](./axis-ecosystem.md) | HOOX + Pine + AXIS IDE + `/run` + PYNE LSP + Copilot 13-tool LM-first surface + how the pieces fit |

**Packaging:** `.vscodeignore` allowlists `!media/agent/` and `!media/agent/**`. Both files ship in the installed extension. Copilot reads `axis-ecosystem.md` through `#axis_agent_knowledge`. Docs owns the prose; Engineering owns the LM contribute.

AXIS is LM-first. This extension does **not** provide MCP (`mcpServerDefinitionProviders` is absent; MCP is not restored). Do not tell users to configure MCP.
