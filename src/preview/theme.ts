// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 of the License only.
//
// AXIS IDE is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Preview theme tokens and layout for the post preview (spec §4).
 *
 * TradingView-style visual parity using ONLY our CSS and system fonts — no
 * TradingView CSS, fonts, logos, images, or assets are copied, hotlinked, or
 * shipped. Values tagged [TV] were measured from public pages on the
 * reference publication site and its stylesheet bundles on 2026-11-25
 * (published idea/script pages); values tagged [est] are
 * approximations chosen to match the measured system. No value was copied
 * into the bundle — the palette is re-declared here as our own tokens.
 *
 * Measured on TV (see .oo/proofs/post-preview-tv-parity-2026-11-25.md):
 *   - Post body text: 18px/28px, system sans, tabular-nums [TV]
 *   - Block spacing (paragraphs/lists/quotes/images): 24px vertical [TV]
 *   - Code block: 1px border, 8px radius, 16px/24px Menlo-style stack,
 *     padding 16px, margin 24–48px (v-rhythm-spacing-5) [TV]
 *   - Quote: 4px inline-start bar in text color, radius 2px, 24px indent [TV]
 *   - Lists: ul indent 18px + li padding-inline-start 10px, ol 30px [TV]
 *   - Images: 1px border, 8px radius, max-width 100%, max-height 680px [TV;
 *     applies to real <img>; preview renders placeholders only, so the
 *     constraint is documented here, not enforced in CSS yet]
 *   - Symbol chips: pill, 22px height, 14px/18px weight 500, neutral fill [est]
 *   - Article column: max-width 800px; side gutters 20→32→40px [TV]
 *   - Link colors: light #2962ff / dark #5b9cf6, hover/active darker steps [TV]
 *   - Publication background: #fff (light) / #000 (dark) [TV]
 *   - Dark text: cold-gray-300 #b8b8b8; muted #8c8c8c; dark bg #000 [TV]
 *
 * No remote assets — every value below is local. High-contrast and
 * forced-colors modes get explicit borders. Focus is visible via :focus-visible.
 */

export const PREVIEW_CSS = `:root {
  color-scheme: light dark;
  --pv-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Ubuntu, "Helvetica Neue", Arial, sans-serif;
  --pv-font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;

  --pv-body: 18px;        /* [TV] post body font-size */
  --pv-leading: 28px;     /* [TV] post body line-height */
  --pv-code: 16px;        /* [TV] code block font-size */
  --pv-code-leading: 24px;/* [TV] code block line-height */
  --pv-ui: 14px;          /* [TV] meta/date/chip text */
  --pv-ui-leading: 18px;
  --pv-small: 12px;       /* local: warnings list, figcaption */
  --pv-measure: 800px;    /* [TV] article column max width */
  --pv-pad: 20px;         /* [TV] page gutter, small screens */
  --pv-gap: 24px;         /* [TV] block spacing (paragraphs/lists/quotes/figures) */
  --pv-code-gap: 32px;    /* [TV] code block vertical margin (v-rhythm-spacing-5 @ phone/tablet) */
  --pv-gap-sm: 8px;
  --pv-radius: 8px;       /* [TV] code block / image radius */
  --pv-radius-chip: 999px;/* [est] symbol chip pill */
  --pv-radius-quote: 2px; /* [TV] quote bar radius */

  /* Light palette — [TV] measured (light theme) unless noted. */
  --pv-bg: #ffffff;                 /* [TV] --color-background-primary-inverse */
  --pv-text: #000000;               /* [TV] --color-text-primary  = cold-gray-900 */
  --pv-muted: #707070;              /* [TV] --color-content-primary-neutral = cold-gray-550 */
  --pv-divider: #ebebeb;            /* [TV] --color-divider / --color-card-border = cold-gray-150 */
  --pv-border: #ebebeb;             /* alias kept for tests/back-compat */
  --pv-code-border: #ebebeb;        /* [TV] preformatted border, light = cold-gray-150 */
  --pv-surface: #f9f9f9;            /* [TV] --color-container-fill-primary-neutral-thin = cold-gray-50 */
  --pv-chip-bg: #f2f2f2;            /* [est] chip fill, cold-gray-100-ish */
  --pv-chip-text: #000000;          /* [est] chip text */
  --pv-link: #2962ff;               /* [TV] --color-link-primary-default = tv-blue-500 */
  --pv-link-hover: #1e53e5;         /* [TV] link hover = tv-blue-600 */
  --pv-link-active: #1848cc;        /* [TV] link active = tv-blue-700 */
  --pv-focus: #2962ff;              /* [TV] focus outline hue */
}

body.vscode-dark {
  --pv-bg: #000000;                 /* [TV] publication background, dark (inverse of primary) */
  --pv-text: #b8b8b8;               /* [TV] --color-text-primary = cold-gray-300 */
  --pv-muted: #8c8c8c;              /* [TV] --color-content-primary-neutral = cold-gray-450 */
  --pv-divider: #464646;            /* [TV] --color-divider / --color-card-border = cold-gray-700 */
  --pv-border: #464646;
  --pv-code-border: #303030;        /* [TV] preformatted border, dark = cold-gray-750 */
  --pv-surface: #131313;            /* [TV] container-fill-primary-neutral-thin = cold-gray-850 */
  --pv-chip-bg: #222222;            /* [est] chip fill, cold-gray-800-ish */
  --pv-chip-text: #ffffff;          /* [est] chip text (dark) */
  --pv-link: #5b9cf6;               /* [TV] link default = tv-blue-300 */
  --pv-link-hover: #3179f5;         /* [TV] link hover = tv-blue-400 */
  --pv-link-active: #2962ff;        /* [TV] link active = tv-blue-500 */
  --pv-focus: #5b9cf6;
}

@media (prefers-color-scheme: dark) {
  :root:not(.vscode-light):not(.vscode-high-contrast-light) {
    --pv-bg: #000000;
    --pv-text: #b8b8b8;
    --pv-muted: #8c8c8c;
    --pv-divider: #464646;
    --pv-border: #464646;
    --pv-code-border: #303030;
    --pv-surface: #131313;
    --pv-chip-bg: #222222;
    --pv-chip-text: #ffffff;
    --pv-link: #5b9cf6;
    --pv-link-hover: #3179f5;
    --pv-link-active: #2962ff;
    --pv-focus: #5b9cf6;
  }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--pv-bg);
  color: var(--pv-text);
  font-family: var(--pv-font);
  font-size: var(--pv-body);
  line-height: var(--pv-leading);           /* [TV] 18/28 */
  font-variant-numeric: lining-nums tabular-nums; /* [TV] */
  overflow-wrap: break-word;                /* [TV] ast overflow-wrap */
}

.pv-shell {
  max-width: var(--pv-measure);
  margin: 0 auto;
  padding: var(--pv-pad);
}
@media (min-width: 768px) {
  .pv-shell { padding: 28px 32px; }          /* [TV] page gutter ≥ 768px (~32px) */
}

/* -- Chrome (local "preview, not affiliated" frame) ------------------ */

.pv-header {
  border-bottom: 1px solid var(--pv-divider);
  padding-bottom: 12px;
  margin-bottom: var(--pv-gap);
}

.pv-label {
  margin: 0;
  font-size: var(--pv-ui);
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--pv-muted);
  text-transform: uppercase;
}

.pv-source {
  margin: 4px 0 0;
  font-size: var(--pv-small);
  color: var(--pv-muted);
}

.pv-source strong { color: var(--pv-text); font-weight: 600; }

/* -- Post body — TradingView published-post rhythm -------------------- */

/* [TV] every AST block node: margin 24px 0; first/last flush */
.pv-content > :first-child { margin-top: 0; }
.pv-content > :last-child { margin-bottom: 0; }

.pv-content p { margin: 0 0 var(--pv-gap); }
.pv-content p:last-child { margin-bottom: 0; }
.pv-content strong { font-weight: 600; }   /* [TV] strong weight 600 */
.pv-content s { text-decoration: line-through; }

/* [TV] ul: padding-inline-start 18px + li padding-inline 10px; ol: 30px */
.pv-content ul, .pv-content ol {
  margin: 0 0 var(--pv-gap);
  padding-inline-start: 18px;
}
.pv-content ol { padding-inline-start: 30px; }
.pv-content ul { list-style-type: disc; }
.pv-content ul > li { padding-inline: 10px 0; }
.pv-content ol > li { padding-inline: 0; }
.pv-content li { margin: 0; line-height: inherit; }

/* [TV] blockquote: 4px inline-start bar in TEXT color, radius 2px, max-width 600px */
.pv-content blockquote {
  margin: 0 0 var(--pv-gap);
  max-width: 600px;
  padding-inline-start: 24px;
  border-inline-start: 4px solid var(--pv-text);
  border-radius: var(--pv-radius-quote);
  color: inherit;
}
.pv-content blockquote blockquote { margin: 12px 0 0; }
@media (max-width: 479px) {
  .pv-content blockquote { padding-inline-start: 16px; }
}

/* [TV] pine/code block: border-only container, 8px radius, 16/24 mono */
.pv-content pre {
  background: transparent;
  border: 1px solid var(--pv-code-border);
  border-radius: var(--pv-radius);
  padding: 16px;
  margin: var(--pv-code-gap) 0;
  overflow-x: auto;
  font-family: var(--pv-font-mono);
  font-size: var(--pv-code);
  line-height: var(--pv-code-leading);
  white-space: pre;
  direction: ltr;
}

.pv-content code { font-family: var(--pv-font-mono); font-size: 0.9em; }
.pv-content pre code { font-size: inherit; }

/* [TV] inline code: neutral fill, no border (estimated — not observed on TV) */
.pv-content :not(pre) > code {
  background: var(--pv-surface);
  border-radius: 4px;
  padding: 1px 5px;
}

/* [TV] links: blue, no default underline; colored hover/active steps */
.pv-content a {
  color: var(--pv-link);
  text-decoration: none;
}
.pv-content a:hover { color: var(--pv-link-hover); text-decoration: underline; }
.pv-content a:active { color: var(--pv-link-active); }
.pv-content a:focus-visible {
  outline: 2px solid var(--pv-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

/* [est] symbol/cashtag chip: pill, 22px min-height, neutral fill, 500 weight.
   Shape/palette consistent with TV's neutral chip pattern; exact chip metrics
   not conclusively located in the scraped bundles — treated as estimate. */
.pv-symbol {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  background: var(--pv-chip-bg);
  border: 1px solid transparent;
  border-radius: var(--pv-radius-chip);
  padding: 0 8px;
  margin-inline: 2px;
  font-family: var(--pv-font);
  font-weight: 500;
  font-size: var(--pv-ui);
  line-height: var(--pv-ui-leading);
  font-variant-numeric: lining-nums tabular-nums;
  color: var(--pv-chip-text);
  vertical-align: baseline;
  white-space: nowrap;
}

/* [TV] image node: 1px border, 8px radius, max 100% wide / 680px tall.
   Preview renders placeholders only (no network), so the frame is kept but
   max-height is not enforced here; the dashed edge is a deliberate local
   marker that no fetch happened. */
.pv-image-placeholder {
  margin: 0 0 var(--pv-gap);
  padding: 16px;
  border: 1px dashed var(--pv-divider);
  border-radius: var(--pv-radius);
  background: var(--pv-surface);
  max-width: 100%;
}

.pv-image-placeholder figcaption {
  font-size: var(--pv-small);
  color: var(--pv-muted);
  margin-bottom: var(--pv-gap-sm);
}

.pv-image-url {
  font-family: var(--pv-font-mono);
  font-size: var(--pv-small);
  overflow-wrap: anywhere;
  color: var(--pv-muted);
}

/* -- Preview chrome footer ------------------------------------------- */

.pv-footer {
  border-top: 1px solid var(--pv-divider);
  margin-top: var(--pv-gap);
  padding-top: 12px;
  font-size: var(--pv-small);
  color: var(--pv-muted);
}

.pv-footer p { margin: 0 0 var(--pv-gap-sm); }

.pv-warnings summary {
  cursor: pointer;
  font-weight: 600;
}
.pv-warnings summary:focus-visible {
  outline: 2px solid var(--pv-focus);
  outline-offset: 2px;
  border-radius: 2px;
}
.pv-warnings ol { margin: var(--pv-gap-sm) 0 0; padding-left: 24px; }
.pv-warnings li { margin: 2px 0; font-family: var(--pv-font-mono); font-size: 11px; }

.pv-empty h1, .pv-error h1 {
  font-size: var(--pv-body);
  line-height: var(--pv-leading);
  margin: 0 0 var(--pv-gap-sm);
}
.pv-empty pre {
  background: var(--pv-surface);
  border: 1px solid var(--pv-code-border);
  border-radius: var(--pv-radius);
  padding: 12px;
  font-family: var(--pv-font-mono);
  font-size: var(--pv-code);
  line-height: var(--pv-code-leading);
  overflow-x: auto;
}
.pv-muted { color: var(--pv-muted); }

@media (forced-colors: active) {
  .pv-image-placeholder,
  .pv-content blockquote,
  .pv-content pre,
  .pv-symbol,
  .pv-footer {
    border: 1px solid CanvasText;
  }
}

body.vscode-high-contrast .pv-image-placeholder,
body.vscode-high-contrast-light .pv-image-placeholder,
body.vscode-high-contrast .pv-content blockquote,
body.vscode-high-contrast-light .pv-content blockquote {
  border: 1px solid currentColor;
}
`;

/** Document title shown in the webview tab chrome. */
export const PREVIEW_PANEL_TITLE = 'Preview Post';
