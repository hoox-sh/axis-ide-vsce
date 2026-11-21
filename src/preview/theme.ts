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
 * TradingView-style *approximation* only: open/system fonts, a measured
 * type scale, neutral tokens. No copied CSS, fonts, logos, or wordmarks.
 * No remote assets — every value below is local. High-contrast and forced-
 * colors modes get explicit borders. Focus is visible via :focus-visible.
 */

export const PREVIEW_CSS = `:root {
  color-scheme: light dark;
  --pv-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Ubuntu, "Helvetica Neue", Arial, sans-serif;
  --pv-font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

  --pv-body: 18px;
  --pv-leading: 28px;
  --pv-ui: 13px;
  --pv-small: 12px;
  --pv-measure: 800px;
  --pv-pad: 24px;
  --pv-gap: 16px;
  --pv-gap-sm: 8px;
  --pv-radius: 4px;

  /* Neutral light tokens — deliberately not sampled from TradingView. */
  --pv-bg: #ffffff;
  --pv-text: #1a1d23;
  --pv-muted: #5b6472;
  --pv-border: #e2e5e9;
  --pv-surface: #f6f7f9;
  --pv-link: #2457c5;
}

body.vscode-dark {
  --pv-bg: #16181d;
  --pv-text: #e6e8ec;
  --pv-muted: #9aa1ac;
  --pv-border: #2a2e36;
  --pv-surface: #1e2128;
  --pv-link: #7ea2ff;
}

@media (prefers-color-scheme: dark) {
  :root:not(.vscode-light):not(.vscode-high-contrast-light) {
    --pv-bg: #16181d;
    --pv-text: #e6e8ec;
    --pv-muted: #9aa1ac;
    --pv-border: #2a2e36;
    --pv-surface: #1e2128;
    --pv-link: #7ea2ff;
  }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--pv-bg);
  color: var(--pv-text);
  font-family: var(--pv-font);
  font-size: var(--pv-body);
  line-height: var(--pv-leading);
}

.pv-shell {
  max-width: var(--pv-measure);
  margin: 0 auto;
  padding: var(--pv-pad);
}

.pv-header {
  border-bottom: 1px solid var(--pv-border);
  padding-bottom: var(--pv-gap-sm);
  margin-bottom: var(--pv-gap);
}

.pv-label {
  margin: 0;
  font-size: var(--pv-ui);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--pv-muted);
  text-transform: uppercase;
}

.pv-source {
  margin: 2px 0 0;
  font-size: var(--pv-small);
  color: var(--pv-muted);
}

.pv-source strong { color: var(--pv-text); font-weight: 600; }

.pv-content p { margin: 0 0 var(--pv-gap); }
.pv-content p:last-child { margin-bottom: 0; }
.pv-content strong { font-weight: 700; }
.pv-content s { text-decoration: line-through; }

.pv-content ul, .pv-content ol {
  margin: 0 0 var(--pv-gap);
  padding-left: 24px;
}
.pv-content li { margin: 4px 0; }

.pv-content blockquote {
  margin: 0 0 var(--pv-gap);
  padding-left: 16px;
  border-left: 3px solid var(--pv-border);
  color: var(--pv-muted);
}

.pv-content pre {
  background: var(--pv-surface);
  border: 1px solid var(--pv-border);
  border-radius: var(--pv-radius);
  padding: 12px;
  overflow-x: auto;
  font-family: var(--pv-font-mono);
  font-size: 13px;
  line-height: 20px;
  white-space: pre;
}

.pv-content code { font-family: var(--pv-font-mono); }

.pv-content a {
  color: var(--pv-link);
  text-decoration: none;
}
.pv-content a:hover { text-decoration: underline; }
.pv-content a:focus-visible {
  outline: 2px solid var(--pv-link);
  outline-offset: 2px;
  border-radius: 2px;
}

.pv-symbol {
  display: inline-block;
  background: var(--pv-surface);
  border: 1px solid var(--pv-border);
  border-radius: 2px;
  padding: 0 6px;
  font-family: var(--pv-font-mono);
  font-size: 0.85em;
}

.pv-image-placeholder {
  margin: 0 0 var(--pv-gap);
  padding: 12px;
  border: 1px dashed var(--pv-border);
  border-radius: var(--pv-radius);
  background: var(--pv-surface);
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

.pv-footer {
  border-top: 1px solid var(--pv-border);
  margin-top: var(--pv-gap);
  padding-top: var(--pv-gap-sm);
  font-size: var(--pv-small);
  color: var(--pv-muted);
}

.pv-footer p { margin: 0 0 var(--pv-gap-sm); }

.pv-warnings summary {
  cursor: pointer;
  font-weight: 600;
}
.pv-warnings summary:focus-visible {
  outline: 2px solid var(--pv-link);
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
  border: 1px solid var(--pv-border);
  border-radius: var(--pv-radius);
  padding: 12px;
  font-family: var(--pv-font-mono);
  font-size: 13px;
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
