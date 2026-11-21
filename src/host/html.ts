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
 * Shared HTML helpers for host-rendered webviews.
 *
 * No CSP strings live here — callers own their policy. `buildHtmlDoc` only
 * assembles the document shell around caller-provided parts.
 */

/** Escape a string for HTML text/element content and double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape a value for use inside a double-quoted HTML attribute. */
export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** CSP nonce token. Anything outside `[a-zA-Z0-9]` is dropped. */
export function nonce(value: string): string {
  return String(value ?? '').replace(/[^a-zA-Z0-9]/g, '') || 'axis';
}

export interface HtmlDocOptions {
  /** Document title. Escaped as element text. */
  title: string;
  /** CSP policy for the `<meta http-equiv="Content-Security-Policy">` tag. Escaped. */
  csp: string;
  /** Raw nonce; sanitized via {@link nonce}. */
  nonce: string;
  /** Stylesheet body for the single `<style nonce="…">` block. Raw CSS. */
  css: string;
  /** Body markup, inserted verbatim between `<body>` and `</body>`. */
  body: string;
  /**
   * Extra raw head markup inserted before `<title>` (e.g. a color-scheme
   * `<meta>`). Callers pass trusted static strings only.
   */
  headExtra?: string;
}

/**
 * Assemble the shared document shell: doctype, head with CSP meta + one
 * nonced `<style>` block, and a body slot. Byte-stable for fixed inputs.
 */
export function buildHtmlDoc({ title, csp, nonce: nonceValue, css, body, headExtra }: HtmlDocOptions): string {
  const safeNonce = nonce(nonceValue);
  const extra = headExtra ? `${headExtra}\n` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
${extra}<title>${escapeHtml(title)}</title>
<style nonce="${safeNonce}">
${css}</style>
</head>
<body>
${body}</body>
</html>
`;
}
