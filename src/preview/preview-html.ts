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
 * Assembles the full preview webview document (spec §3.3, §5.4–5.6).
 *
 * The CSP is `default-src 'none'` with a single nonced <style> block.
 * There is no script, no image, no network access of any kind; the panel
 * assigns the returned string to `webview.html` with `enableScripts: false`.
 */

import { buildHtmlDoc, escapeHtml } from '../host/html';
import type { PreviewWarning } from './bbcode';
import { PREVIEW_CSS } from './theme';

export type PreviewContent =
  | { kind: 'post'; html: string }
  | { kind: 'empty' }
  | { kind: 'error'; message?: string };

export interface PreviewDocumentInput {
  content: PreviewContent;
  /** Badge text: `Selection` | `.tvpost` | `Whole file`. */
  sourceBadge: string;
  /** File name shown next to the badge (escaped here). Empty when none. */
  sourceName: string;
  warnings: PreviewWarning[];
  nonce: string;
}

export function previewCsp(nonce: string): string {
  const safeNonce = nonce.replace(/[^a-zA-Z0-9]/g, '') || 'axis';
  return [
    `default-src 'none'`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `script-src 'none'`,
    `style-src 'nonce-${safeNonce}'`,
    `img-src 'none'`,
    `connect-src 'none'`,
    `font-src 'none'`,
    `media-src 'none'`,
    `object-src 'none'`,
    `frame-src 'none'`,
    `worker-src 'none'`,
  ].join('; ');
}

const EMPTY_STATE = [
  '<div class="pv-empty">',
  '<h1>Nothing to preview</h1>',
  '<p>Select the BBCode you want to preview, or open a .post / .tvpost file,',
  'then run <strong>AXIS: Open Post Preview</strong>.</p>',
  '<pre tabindex="0" role="region" aria-label="Example BBCode">[b]My script[/b]\n[pine]plot(close)[/pine]</pre>',
  '</div>',
].join('\n');

const errorState = (message: string): string =>
  [
    '<div class="pv-error">',
    '<h1>Preview failed</h1>',
    `<p>${escapeHtml(message)}</p>`,
    '</div>',
  ].join('\n');

/** Maximum number of warnings rendered as list items; the rest collapse into a trailing "and N more" row. The summary always reports the total. */
export const MAX_RENDERED_WARNINGS = 50;

function renderWarningList(warnings: PreviewWarning[]): string {
  const shown = warnings.slice(0, MAX_RENDERED_WARNINGS);
  const items = shown
    .map(
      (w) =>
        `<li>${w.line}:${w.column} — ${escapeHtml(w.message)} <code>(${escapeHtml(w.code)})</code></li>`,
    )
    .join('');
  const remaining = warnings.length - shown.length;
  const moreRow =
    remaining > 0
      ? `<li>… and ${remaining} more warning${remaining === 1 ? '' : 's'}</li>`
      : '';
  return [
    '<details class="pv-warnings">',
    `<summary>${warnings.length} preview warning${warnings.length === 1 ? '' : 's'}</summary>`,
    `<ol>${items}${moreRow}</ol>`,
    '</details>',
  ].join('\n');
}

/** Build the complete webview document. Pure; no I/O. */
export function renderPreviewDocument(input: PreviewDocumentInput): string {
  const { content, sourceBadge, sourceName, warnings, nonce } = input;
  const csp = previewCsp(nonce);
  const safeNonce = nonce.replace(/[^a-zA-Z0-9]/g, '') || 'axis';

  const namePart = sourceName ? ` · ${escapeHtml(sourceName)}` : '';
  const warningPart =
    content.kind === 'post'
      ? ` · ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
      : '';

  const bodyInner =
    content.kind === 'post'
      ? content.html
      : content.kind === 'empty'
        ? EMPTY_STATE
        : errorState(content.message ?? 'The content was not executed.');

  const footerNotes =
    content.kind === 'post' && warnings.length > 0 ? renderWarningList(warnings) : '';

  const body = [
    '<div class="pv-shell">',
    '<header class="pv-header">',
    '<p class="pv-label">Preview — not affiliated with TradingView</p>',
    `<p class="pv-source">Source: <strong>${escapeHtml(sourceBadge)}</strong>${namePart}${warningPart}</p>`,
    '</header>',
    `<main class="pv-content">${bodyInner}</main>`,
    '<footer class="pv-footer">',
    '<p>Approximation, not an exact TradingView render.</p>',
    footerNotes,
    '</footer>',
    '</div>',
  ].join('\n');

  return buildHtmlDoc({
    title: 'Preview Post',
    csp,
    nonce: safeNonce,
    css: PREVIEW_CSS,
    body,
    headExtra: '<meta name="color-scheme" content="light dark">',
  });
}
