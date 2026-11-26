# Post Language — Spec

**Status:** Current implementation, verified against working tree incl. palette registration of axis.post.create/chooseLayout. Date: 2026-11-26. Re-verified 2026-11-26 after the §11 follow-ups landed: `list1` completion, `invalid-list-value`, external-change preview refresh, untitled-`post` `saveVersion` (see §11).
**Owner:** AXIS IDE (`hoox-sh.axis-ide`), seat oo-spec-2.
**Source of truth:** the code. This document mirrors it; on conflict, the code wins and this doc is stale. File references are repo-relative.

AXIS Post is a BBCode dialect for TradingView-style published posts, edited as a first-class language in AXIS IDE and previewed offline by the extension itself.

## 1. Scope and non-goals

**In scope**

- File identity, grammar, tag vocabulary, diagnostics, completions, hover, snippets, preview, versioned save flow.
- The in-extension decision (§9) and the test/gate story (§10).

**Non-goals**

- **Not an LSP.** Post is an in-extension language. No server, no protocol, no `vscode-languageclient`. See §9.
- **Not TradingView's official dialect and not affiliated with TradingView.** The preview approximates published-post rendering for local review; the header of every preview says so (`src/preview/preview-html.ts`).
- **No network.** The preview never fetches anything; `[image]` renders a placeholder figure, never an `<img>` (`src/preview/render.ts`).
- **No semantic tokens, no code actions, no rename, no formatting, no references.** Deliberate; see §6.
- **No entity decoding.** `&amp;` renders as the literal text `&amp;`. The grammar scopes entities for highlighting only.
- **Not a general markup language.** The tag set is fixed and small (§4). Unknown tags are literal text plus a warning, never an error, never rendered markup.

## 2. File identity

| Aspect | Value | Source |
|---|---|---|
| Language id | `post` | `package.json` `contributes.languages` |
| Aliases | `AXIS Post`, `Post` | same |
| Extensions | `.post`, `.tvpost` | same |
| Icon | `./media/icons/post.svg` | same |
| Language configuration | `./language-configuration.json` | same |
| TextMate grammar | `source.post` ← `./syntaxes/post.tmLanguage.json` | same |
| Snippets | `./snippets/post.json` | same |
| Word wrap default | `editor.wordWrap: on` via `configurationDefaults["[post]"]` | same |
| Activation | `onLanguage:post` + `onCommand:axis.post.*` | `package.json` `activationEvents` |

`language-configuration.json`: `brackets: []` (no auto-bracket behavior), empty `autoClosingPairs`/`surroundingPairs`, `wordPattern` = `[A-Za-z0-9_][A-Za-z0-9_-]*`, indent rules that indent on `^\s*\[(list|quote|pine)(=[^\]]*)?\]\s*$` and dedent on `^\s*\[/(list|quote|pine)\]\s*$`.

`.txt` / `.md` files can be *previewed* (badge "Whole file", see §7) but are not the `post` language and get no grammar, completions, or diagnostics.

## 3. Lexical grammar

The "parser" is `src/preview/bbcode.ts`. It is hand-written, non-throwing, and total: every input produces a tree plus warnings. Normalization happens before tokenizing:

- CRLF/CR → LF; C0/C1 controls stripped (except `\n`, `\t`); DEL stripped; bidi/format controls stripped (ALM, LRM/RLM, LRE/RLE/PDF/LRO/RLO, LRI/RLI/FSI/PDI) and U+FEFF removed (Trojan-Source defense). Literal U+2028/U+2029 are left alone.
- Hard caps: input truncated to **256 KiB** UTF-8 (`MAX_INPUT_BYTES`); `[pine]` content truncated to **64 KiB** (`MAX_PINE_BYTES`); at most **10 000 tags** per document (`MAX_TAGS`); nesting depth **32** (`MAX_DEPTH`, applies to inline tags and quotes).

**Tokens**

```
marker  := "[*]"
open    := "[" name ("=" value)? "]"         value := [^\]\n]*  (trimmed)
close   := "[/" name "]"
name    := [A-Za-z][A-Za-z0-9]*              matched case-insensitively; stored lowercase
```

- A `[` that does not match the tag pattern is literal text. A `[tag` with no `]` on the same line yields an `unclosed-tag` warning and literal text.
- **Case-insensitive tags.** `[B]` works and emits a `tag-case` (information) diagnostic. The grammar and parser both accept any case; lowercase is canonical.
- **No attribute syntax** beyond `[tag=value]`. `[b x]`, `[b foo=bar]` are not tags at all (literal text). `[tag=]` is allowed syntactically and fails semantic validation (e.g. `[url=]` → `invalid-url`).
- **No self-closing tags.** `[b/]` is not a tag; there is no `<br/>` analogue. `<br>` does not exist — a single newline renders as `<br>`.
- **No escapes.** There is no `\[`. A literal `[` that starts a tag-shaped sequence always starts a tag. If you need literal tag-looking text, it cannot be expressed (open item, §11).
- **No comments.** `[comment]` is an unknown tag (warning + literal).
- **Entities are not decoded.** `&amp;` renders as the literal text `&amp;` (renderer escapes `&`). The grammar scopes `&name;` / `&#123;` / `&#x1F;` as `constant.character.entity.post` for color only.
- **`$SYMBOL` tokens** (`\$[A-Za-z][A-Za-z0-9_]*(:[A-Za-z][A-Za-z0-9_]*)?`, e.g. `$AAPL`, `$NASDAQ:AAPL`) become `symbol` nodes → rendered as a chip. Symbols are *not* recognized inside `[url=…]` labels.
- **`[pine]…[/pine]` is raw.** Contents are never tokenized; the closing tag is found by string search. Unterminated `[pine]` runs to end of input with an `unclosed-tag` warning.
- **Nesting.** Inline tags (`b`, `i`, `s`, `url`) nest to depth 32. `[quote]` nests to 32 but a nested quote is *flattened* into the parent (with a `nested-quote` warning). Nested `[list]` is flattened into the outer list (`nested-list` warning); lists do not nest semantically. `[url=]` labels nest **nothing** — any tag inside a label is literal text + `nested-inline` (or `unknown-tag`).
- **Paragraphs** split on blank lines; single newlines inside a paragraph become `<br>`. Leading/trailing whitespace and `<br>`s are trimmed at block edges.

## 4. Tag reference

Exactly these tags exist. `tags.ts` (`POST_TAGS`) is the source for completions/hover; `bbcode.ts` decides rendering and diagnostics. `[list=1]` shares the `list` row.

| Tag | Form | Attribute | Semantics → preview HTML | Diagnostics (parser-level) |
|---|---|---|---|---|
| `[b]…[/b]` | inline | none (`[b=x]` → `unknown-tag`) | bold → `<strong>` | unclosed → `unclosed-tag` (error) |
| `[i]…[/i]` | inline | none | italic → `<em>` | same |
| `[s]…[/s]` | inline | none | strikethrough → `<s>` | same |
| `[url=URL]label[/url]` | inline | **required** `=URL`; https only, ≤ 2048 chars (`MAX_URL_LENGTH`), `new URL()` parse, no user/pass, no backslashes/controls, not protocol-relative | `<a rel="noopener noreferrer" target="_blank">`; invalid → label + literal ` (invalid link)`; empty label → URL used as label + `empty-link-label` | missing `=URL` → `unknown-tag`; bad/empty URL → `invalid-url`; too long → `url-too-long`; unclosed → `unclosed-tag`; label nesting → `nested-inline` |
| `[pine]…[/pine]` | block, raw | none (`[pine=x]` → `unknown-tag`) | `<pre tabindex=0 role=region aria-label="Pine code block"><code class="language-pine">`; content unparsed, ≤ 64 KiB | unterminated → `unclosed-tag`; overflow → `truncated` |
| `[list]…[/list]` / `[list=1]…[/list]` | block | `1` only for ordered; any other value → `invalid-list-value` (warning) + literal render | `<ul>` / `<ol>`; items are lines starting with `[*]`; marker optional leading whitespace | preamble text → `list-preamble`; empty item dropped → `list-empty-item`; no items → `list-no-items` (renders as paragraph); nested list flattened → `nested-list` |
| `[quote]…[/quote]` | block | none (`[quote=x]` → `unknown-tag`) | `<blockquote>`; nested quotes flattened | nested → `nested-quote`; depth > 32 → `nesting-limit`; unclosed → `unclosed-tag` |
| `[image]URL[/image]` | block | URL as element **content**, not attribute | placeholder `<figure class="pv-image-placeholder">` — **never fetched**, URL shown as escaped text | empty → `empty-image` (renders as literal paragraph); bad/too-long URL → `invalid-image-url` / `url-too-long`; unclosed → `unclosed-tag` |
| `[*]` | marker | — | list item marker; only meaningful directly in `[list]` | outside a list → `list-marker-outside` (warning) + literal `[*]` |

Anything else — `[u]`, `[color]`, `[img]`, `[size]`, `[h1]`, … — is an **unknown tag**: literal text in the output, one `unknown-tag` warning (severity warning, see §5). There is deliberately no `[img]`; the tag is `[image]`.

Entities: see §3 — scoped in the grammar, never decoded.

## 5. Diagnostics

`src/post/diagnostics.ts` reuses `parseBbcode`, so editor squiggles and preview output can never disagree by construction. Diagnostics inside `[pine]…[/pine]` raw blocks are dropped (`pineRanges` split). Debounce 250 ms (`post-language.ts`); diagnostic source is `axis-post`.

Severity mapping (`diagnostics.ts`):

| Severity | Codes |
|---|---|
| error | `unclosed-tag`, `mismatched-close`, `orphan-close` |
| information | `tag-case` |
| warning | everything else: `unknown-tag`, `invalid-list-value`, `invalid-url`, `invalid-image-url`, `empty-image`, `empty-link-label`, `url-too-long`, `nested-list`, `nested-quote`, `nested-inline`, `list-preamble`, `list-empty-item`, `list-marker-outside`, `list-no-items`, `nesting-limit`, `tag-limit`, `truncated` |

False-positive policy:

- Squiggles are derived from the same parse the preview renders — no second parser to drift.
- Unknown tags are warnings, not errors: the preview shows them as literal text, so an error would overstate.
- `tag-case` is informational: `[B]` is valid, just non-canonical.
- `[pine]` regions are exempt by design (their content is not parsed).
- Mismatch with TV behavior is expected; this dialect is ours.

## 6. Tooling

**Completions** (`src/post/completions.ts`, provider in `post-language.ts`, triggers `[` and `/`):

- After `[`: the 8 tags as snippet completions (replacing the typed fragment), plus `list1` (ordered-list shorthand, mirroring the `list1` snippet in `snippets/post.json`; not a tag — it never appears in closing context), plus `*` (list marker, only if the typed prefix matches `*`). Closing context (`[/`) offers only closing tags.
- The typed prefix may contain digits (e.g. `list1`); the tag-fragment regex is `^\/?[A-Za-z0-9*]*$`.
- Insert text replaces only the typed fragment; leading `[` stays. Snippet format (`${1:…}`).
- No attribute-value completions (there is nothing to complete beyond `url=`/`list=1`, which are documented in hover, not auto-inserted); no completion inside `[url=]`; no completions in `[pine]` blocks (none are registered — editing raw code gets plain text assistance only).

**Hover** (`hoverForTag`): the 8 tags + `*`; markdown doc from `tags.ts`. Unknown tag → no hover.

**Snippets** (`snippets/post.json`): `b`, `i`, `s`, `url`, `image`, `list`, `list1` (`[list=1]`), `quote`, `pine`.

**Grammar ↔ parser ↔ snippet parity rule.** Any tag added to or changed in `bbcode.ts` MUST, in the same change: (1) be added/updated in `tags.ts` (completions/hover), (2) in `syntaxes/post.tmLanguage.json` (scope + `post.grammar.test.ts`), (3) in `snippets/post.json` if user-facing, (4) in `tags.ts` docs used by hover. Enforced by `syntaxes/post.grammar.test.ts` (real vscode-textmate engine) + `bbcode.test.ts` + `completions.test.ts`. `tags.ts` header documents itself as the single source for completions/hover.

**Commands** (all contributed in `package.json`; activation `onCommand:axis.post.*`):

| Command | Palette | Where surfaced | Purpose |
|---|---|---|---|
| `axis.post.openPreview` | yes | editor/title (`resourceLangId == post`), `Ctrl+Shift+V` / `Cmd+Shift+V` | Preview in current column |
| `axis.post.openPreviewToSide` | yes | editor/title + editor/context, `Ctrl+K V` / `Cmd+K V` | Preview beside |
| `axis.post.saveVersion` | yes (gated `editorLangId == post`) | view/title | Next `v<N>` snapshot, status `draft` (§8). Untitled `post` docs prompt for a slug first (§8) |
| `axis.post.setStatus` | yes (gated) | view/title | Rewrite status sidecar for highest version |
| `axis.post.chooseLayout` | yes (AXIS) | palette; also programmatic (invoked from the save flow when layout is unset) | Pick `axis.post.layout` |
| `axis.post.create` | yes (AXIS) | desk sidebar "Create Post (Preview)" (`src/host/desk.ts`) + palette | Untitled `post` doc from `POST_STARTER_TEMPLATE` + side preview |

**Starter** (`src/post/starter.ts`): title line, `[pine]` raw hint block (so tag syntax can be shown without parsing), one live `[b]` and one live `[quote]`. `starter.test.ts` parses the template and requires zero error-severity diagnostics — keep it clean.

**Deliberately absent:** formatting, code actions, rename, references, semantic tokens, signature help, folding beyond indent rules.

## 7. Preview

Pipeline (`src/preview/`):

1. `bbcode.ts` parse → AST + warnings (never throws).
2. `render.ts` → static HTML: every text node escaped; only allowlisted elements (`p`, `strong`, `em`, `s`, `a`, `ul`/`ol`/`li`, `blockquote`, `pre>code`, `figure`, `br`, `span.pv-symbol`). No scripts, no event handlers, no styles from content. `href` only from validated https URLs.
3. `preview-html.ts` wraps in a fixed document: `<meta name="color-scheme" content="light dark">`, nonced `<style>` only, header ("Preview — not affiliated with TradingView" + source badge + file name + warning count), `<main>` body, footer ("Approximation, not an exact TradingView render." + collapsible `<details>` warnings list; first 50 shown, remainder summarized; total always shown).
4. `preview-panel.ts` hosts it: `enableScripts: false`, `enableCommandUris: false`, `localResourceRoots: []`, panel id `axis.post.preview`, **one panel per source document** (Markdown-preview parity), title `Preview <file name>` (`Preview Post` when unnamed). Opening the same document again reuses and rebinds its panel; opening a different document creates a second preview, so an existing preview is never re-pointed at another source. The panel is bound to the document passed to `reveal()` — commands resolve the active/visible document *before* revealing the webview, and `axis.post.create` passes the untitled document explicitly, so focus changes while a panel is revealed cannot retarget it. Debounced re-render (250 ms) on edits/selection **or on external changes to the bound file** — a `FileSystemWatcher` (`RelativePattern` on the parent directory) fires on change/create/delete and funnels into the same 250 ms debounce. Only `file`-scheme documents are watched; selection-bound and empty sources are not. Editor auto-revert usually reaches `onDidChangeTextDocument` too, but that is not guaranteed (watcher exclusions, files outside the workspace), so the watcher is the reliable path; the render reads the in-memory document text, which may be one frame stale if the watcher event lands before the auto-revert does — the revert's `onDidChangeTextDocument` refreshes again and converges (see §11). Closing the source keeps the last rendered snapshot (Markdown-preview style) instead of replacing it with an error. Badge resolution order: non-empty selection → `.post`/`.tvpost` → `.txt`/`.md` ("Whole file") → untitled `post` via language id → empty state with usage hint.

**CSP** (`previewCsp`): `default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'none'; style-src 'nonce-<nonce>'; img-src 'none'; connect-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'`. Nonce is alphanumeric-sanitized. See `docs/csp-matrix.md`.

**Theme** (`theme.ts`, `PREVIEW_CSS`): TradingView-style parity using **our own tokens** — no TV CSS/fonts/assets. Values tagged `[TV]` were measured from public pages on 2026-11-25 (see `.oo/proofs/post-preview-tv-parity-2026-11-25.md`); `[est]` are approximations. Highlights: 18 px/28 px body type, 24 px block rhythm, 800 px column, 16/24 mono code block with 1 px border + 8 px radius, blockquote 4 px inline-start bar (text color, 2 px radius), lists (ul 18 px indent + li 10 px padding; ol 30 px), symbol chips, light/dark via `body.vscode-dark` + `prefers-color-scheme` fallback, forced-colors and high-contrast explicit borders, `:focus-visible` rings. Images: placeholder only — `max-height: 680px` is documented but **not enforced** (no `<img>` is ever emitted).

**Limits honored everywhere:** 256 KiB input, 64 KiB per `[pine]`, 10 000 tags, depth 32. Warnings listed, never thrown.

## 8. Versioning and save flow

Ctrl+S saves a `.post`/`.tvpost` like any text file — there is **no** save gate.

Versioned save is explicit via `axis.post.saveVersion` (`src/post/post-commands.ts`):

- Slug from the file name (lowercase, `[a-z0-9-]+`, ≤ 80 chars; see `versioning.ts`). Unsafe slug → error, nothing written.
- Next version = highest existing `v<N>` + 1 (first save → v1). Status forced to `draft`.
- Layout from `axis.post.layout` (`root` | `media` | `post` | `per-post`):

  | mode | post file | status sidecar | image dir |
  |---|---|---|---|
  | `root` | `<slug>.vN.tvpost` | `<slug>.vN.status.json` | `<slug>.vN-<img>` |
  | `media` | same | same | `media/…` |
  | `post` | `post/<slug>.vN.tvpost` | `post/<slug>.vN.status.json` | `post/media/…` |
  | `per-post` | `posts/<slug>/vN/post.tvpost` | `posts/<slug>/vN/post.status.json` **plus** `posts/<slug>/status.json` | `posts/<slug>/vN/media/…` |

- Setting unset → first run prompts (`axis.post.chooseLayout`); **per-post is labeled "Recommended" but is not pre-selected**; cancel writes nothing. Stored to workspace settings when a folder is open, else global. Changing it does not move existing files.
- Sidecar: `{"status":"<draft|review|published|archived>","version":N}\n`. Status never appears in file names. `axis.post.setStatus` rewrites the sidecar of the highest existing version (or v1 if none).
- `per-post` writes the aggregate `posts/<slug>/status.json` alongside the per-version sidecar.
- All path planning is pure (`src/post/layout.ts`, `versioning.ts`) and unit-tested; the command module is thin glue (excluded from coverage floor with the other VS Code shims).
- `POST_STATUSES`: `draft | review | published | archived`.

### Untitled documents (`axis.post.create`)

`axis.post.saveVersion` on an untitled `post` document has no file name to derive a slug from, so it prompts instead of erroring or writing:

- The input box is prefilled from the first non-empty line of the buffer with markdown heading markers stripped (`^#{1,6}\s+`), lowercased, non-`[a-z0-9]` runs collapsed to single dashes, leading/trailing dashes trimmed, and truncated to 80 chars (`suggestSlug` in `versioning.ts`). No non-empty line → empty prefill; cancel writes nothing.
- The value must match the safe-slug rule `^[a-z0-9]+(-[a-z0-9]+)*$` and be ≤ 80 chars (`SAFE_SLUG_RE` / `MAX_SLUG_LENGTH` / `isSafeSlug` in `versioning.ts`) — the same rule name-derived slugs obey. Invalid input is rejected inline (the input box shows the reason and cannot be accepted); it never reaches the filesystem.
- On accept it writes **only the versioned artifacts** — the `<slug>.vN.tvpost` and its sidecar(s) per the layout table above, nothing else. The untitled buffer stays open and is **not** rewritten: it is not saved, renamed, rebound, or marked dirty/clean. A message tells the user the untitled editor is still open.
- Rationale: `saveVersion` snapshots the buffer as `v<N>`; it never rewrites the working file. The versioned files are the durable artifact, the untitled editor is scratch until the user saves it as a real file.

**Open decision point for the reviewer:** whether the untitled buffer should instead be rebound — e.g. close the untitled editor and open the new `<slug>.vN.tvpost` (or save the untitled buffer to the versioned path), so follow-up edits land in the versioned file. The current behavior (buffer untouched, versioned files are the snapshot) is the conservative reading of "snapshot, never rewrite"; reversing it is a UX call, not a correctness one.

## 9. Decision record — why not pyne-lsp

**Decision (2026-11-26, user-approved): Post stays an in-extension language in AXIS IDE. It is not extracted to pyne-lsp.**

Rationale:

1. **Different problem domain.** pyne-lsp's remit is Pine/PYNE semantics — parser, type checker, engine-facing diagnostics (e.g. the planned series/`na` work). Post is presentation markup for published posts; its "type system" is "is this tag closed and https-only". There is no shared compiler pipeline to reuse.
2. **Single consumer, single process.** Only this extension uses the Post grammar/parser/preview. An LSP adds a server process, IPC, lifecycle/packaging cost, and failure modes to serve one client — with zero reuse today.
3. **Preview coupling.** The diagnostics deliberately reuse the render parser so squiggles ≡ preview output. Splitting behind an LSP boundary would either duplicate the parser (drift risk — the thing the current design eliminates) or require the server to ship the renderer too.
4. **Offline, self-contained.** Post works with no network and no engine (Sample default, no PYNE dependency). Keeping it in-extension keeps activation cost near zero (`onLanguage:post`).
5. **Extraction is cheap later.** The pure core — `bbcode.ts`, `render.ts`, `url.ts`, `render-html` pieces, `tags.ts`, `completions.ts`, `diagnostics.ts`, `versioning.ts`, `layout.ts`, `starter.ts` — imports **no `vscode`**. Only `post-language.ts`, `post-commands.ts`, `create.ts`, `preview-panel.ts` are VS Code glue. `src/preview/` and `src/post/` are covered by the 100% pure-host coverage floor, so the seam is enforced by CI.

**Revisit when any of these triggers fires:**

- Semantic tokens or cross-file references for Post are wanted (symbol resolution against a repo of posts, includes).
- A second consumer appears (web editor, CI lint of `.tvpost`, another editor).
- Diagnostics must go beyond parse-shape (e.g. validating `$SYMBOL` against a symbol database, or TV-conformance checks against a live schema).
- Post grammar stabilizes and versioning matters across products (needs the LSP's capability negotiation).

**Extraction path if triggered:** publish the pure core as a small package (or a `pyne-lsp` module), keep the grammar JSON as-is (editor-agnostic), reimplement only the glue (completion/hover/diagnostic registration) per client. `syntaxes/post.tmLanguage.json` carries over unchanged; tests port as-is.

**Cost of being wrong:** low in both directions — the module boundary is enforced today by the coverage gate and import discipline (pure modules must stay `vscode`-free).

## 10. Testing and gates

Unit (`bun test --isolate`), all in-repo:

- Parser/renderer: `src/preview/bbcode.test.ts`, `render.test.ts`, `roundtrip.test.ts`, `xss.test.ts`, `url.test.ts`, `preview-html.test.ts`, `preview-source.test.ts`, `theme.test.ts`
- Language: `src/post/completions.test.ts`, `diagnostics.test.ts`, `layout.test.ts`, `versioning.test.ts`, `starter.test.ts`
- Grammar: `syntaxes/post.grammar.test.ts` — loads the real grammar through `vscode-textmate` + `vscode-oniguruma` WASM and asserts scopes (tag names, raw pine block, entity scopes, case-insensitivity, tag tiling).

Fixtures: none on disk; tests build sources inline. Preview snapshot coverage via `__snapshots__/` for `preview-html`.

Gates (`scripts/check-coverage.mjs`): `src/post/` and `src/preview/` are inside the pure-host **BASELINE 100%** floor; excluded glue: `preview-panel.ts`, `post-language.ts`, `post-commands.ts`, `create.ts`. Full local gate: `bun run lint && bun run check && bun run test:unit && bun run test:coverage:gate && bun run compile`. Electron (`bun run test`) is not required for Post changes (no Electron-specific behavior), and no VSCE publish/release is implied by this document.

Doc-only changes to this file: no gate beyond review. Any code touched to keep "spec == code" claims true needs the full gate.

## 11. Open items / next steps

Checklist for future cards (`[x]` = resolved as of 2026-11-26; the rest is not implemented — do not read as shipped):

- [x] **Attribute validation** — resolved: a dedicated `invalid-list-value` warning is emitted for `[list]` with any attribute value other than exactly `1` (`[list=2]`, `[list=01]`, `[list=true]`, …) instead of the generic `unknown-tag`; the block renders as a literal paragraph and the code is surfaced by diagnostics (warning severity). `[list]` / `[list=1]` stay clean. `[url=]` still fails at URL-validation time only — unchanged. See §4/§5.
- [ ] **No literal-bracket escape.** No way to write `[b]` literally in prose. Either add an escape (e.g. `\[`) or document the limitation in user docs.
- [x] **`axis.post.chooseLayout` / `axis.post.create` unreachable from the palette** — resolved: both are contributed to `commandPalette` (AXIS category) in the working tree as of 2026-11-26; `chooseLayout` also remains programmatic (save flow).
- [x] **Completion vs snippet drift** — resolved: completions now offer `list1` alongside `list` (ordered-list shorthand mirroring the `list1` snippet in `snippets/post.json`; it inserts `list=1]…[/list]` with a `[*]` item). `list1` is not a tag, so it is never offered in closing context and never appears as a closing item; `sortText` places it after `list`. See §6.
- [ ] **Grammar entity names are unvalidated** (`&bogus;` scopes as entity) — deliberate, matches non-decoding parser; revisit if entities ever decode.
- [ ] **`[img]` vs `[image]`** — TV uses `[img]`; we deliberately don't. Document for users or reconsider.
- [ ] **No `<img>` ever** — if real image rendering is ever wanted, it needs its own CSP/network review; the placeholder is the security posture.
- [ ] **Preview images `max-height: 680px`** documented but not enforced (no img to constrain).
- [x] **External file changes** — resolved: the preview now watches the bound file via `workspace.createFileSystemWatcher` (parent dir + base name, `RelativePattern`; only `file`-scheme bindings) and refreshes on change/create/delete, debounced into the same 250 ms refresh as editor edits. The watcher is rebuilt on every rebind and disposed on panel close; the decision logic lives in pure, unit-tested helpers (`splitWatchTarget`, `shouldRefreshOnFileEvent` in `preview-source.ts`). Residual gap: a watcher event can land **before** the in-memory document reverts, so one frame may paint pre-revert text; the revert itself fires `onDidChangeTextDocument`, which refreshes again and converges. Not atomic — bounded by one debounce window.
- [ ] **Version save overwrites sidecar of the same `v<N>`** — status is per-version, body changes on re-save of same version are not snapshotted (by design, but undocumented for users).
- [ ] **`[list=1]` value is exact-match `'1'`** — `[list=01]`, `[list=true]` all rejected; probably fine, noting for completeness.
- [ ] **Diagnostics coverage gaps**: no check that `[url]` labels are non-empty *before* render (only empty-after-trim warns), no tag-balance hint across `[pine]` boundaries beyond the raw-block skip.
- [x] **`axis.post.saveVersion` on untitled/untitled-post** — resolved: untitled `post` documents now prompt for a slug, prefilled from the first non-empty line with markdown heading markers stripped (lowercased, dash-collapsed, ≤ 80 chars), validated inline against the safe-slug rule `^[a-z0-9]+(-[a-z0-9]+)*$` (≤ 80 chars). On accept it writes only the versioned artifacts; the untitled buffer stays open and is not rewritten. See §8 ("Untitled documents").
- [ ] **Spec staleness** — this file mirrors code; add a CI grep or a doc-test if drift becomes recurrent.

## 12. Known mismatches / notes for the reviewer

- **Grammar allows whitespace before `]`** (`[b ]` matches `\s*\]`) and so does the parser — consistent, but neither documents it; this spec is the documentation.
- **Palette gating**: `saveVersion`/`setStatus` are hidden from the palette unless `editorLangId == post`; `chooseLayout`/`create` are in the palette (AXIS category, ungated) as of the working tree (see §6). Menu JSON is the source of truth.
- **`.md`/`.txt` preview** ships in `resolvePreviewSource` but is unadvertised; spec §2/§7 keep it as-is (no removal implied).
- **Changelog vs reality** for the language launch: CHANGELOG's "Post is a first-class language" entry matches code as of 2026-11-26; this spec supersedes any informal notes.

## 13. Source map

| Concern | File(s) |
|---|---|
| Tokenizer / parser / AST / warnings | `src/preview/bbcode.ts` |
| HTML renderer (escape + allowlist) | `src/preview/render.ts` |
| URL policy (https-only, ≤2048, no auth) | `src/preview/url.ts` |
| Preview HTML document + CSP + warnings footer | `src/preview/preview-html.ts` |
| Theme tokens (light/dark, TV parity) | `src/preview/theme.ts` |
| Webview host (scripts off, roots empty) | `src/preview/preview-panel.ts` |
| Source resolution (selection → file → empty) | `src/preview/preview-source.ts` |
| Grammar | `syntaxes/post.tmLanguage.json` (+ engine test `syntaxes/post.grammar.test.ts`) |
| Language configuration | `language-configuration.json` |
| Tag docs (completion/hover source of truth) | `src/post/tags.ts` |
| Completions / hover | `src/post/completions.ts` |
| Diagnostics (reuses `bbcode.ts`) | `src/post/diagnostics.ts` |
| Editor wiring (completion, hover, diagnostics) | `src/post/post-language.ts` |
| Save/status/version commands | `src/post/post-commands.ts`, `src/post/layout.ts`, `src/post/versioning.ts` |
| Starter template | `src/post/starter.ts` |
| Create-post entry point | `src/post/create.ts`, `src/host/desk.ts` |
| Commands / menus / activation | `package.json`, `src/extension.ts` |
