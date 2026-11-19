# Agent knowledge (AXIS IDE)

Markdown packs the extension can ship to Copilot / language-model instructions.

| File | Purpose |
| --- | --- |
| [`axis-ecosystem.md`](./axis-ecosystem.md) | HOOX + Pine + AXIS IDE + `/run` + PYNE LSP + how the pieces fit |

**Wire-up (Engineering):** allowlist these files in `.vscodeignore` (repo currently excludes `**/*.md` except README + walkthroughs), then contribute the path from the Copilot / `languageModel*` surface. Docs seat owns the prose; Engineering owns packaging and contribute registration.
