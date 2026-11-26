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

import { describe, expect, test } from 'bun:test';
import { previewCsp, renderPreviewDocument } from './preview-html';
import type { PreviewWarning } from './bbcode';

const NONCE = 'abc123NONCE';

const base = {
  sourceBadge: 'Selection',
  sourceName: 'notes.tvpost',
  warnings: [] as PreviewWarning[],
  nonce: NONCE,
};

describe('previewCsp', () => {
  test('matches the spec §3.3 policy exactly', () => {
    const csp = previewCsp(NONCE);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain(`style-src 'nonce-${NONCE}'`);
    expect(csp).toContain("img-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("font-src 'none'");
    expect(csp).toContain("media-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("worker-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
  });
});

describe('renderPreviewDocument', () => {
  test('document carries the CSP meta and single nonced style block', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("script-src \'none\'");
    expect(html).toContain(`<style nonce="${NONCE}">`);
    expect((html.match(/<style/g) ?? []).length).toBe(1);
  });

  test('no script, link, img, iframe markup anywhere', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<link');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
  });

  test('persistent "not affiliated" label and source badge are present', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('Preview — not affiliated with TradingView');
    expect(html).toContain('<strong>Selection</strong>');
    expect(html).toContain('notes.tvpost');
    expect(html).toContain('Approximation, not an exact TradingView render.');
  });

  test('file name and badge are HTML-escaped', () => {
    const html = renderPreviewDocument({
      ...base,
      sourceName: '<img src=x onerror=alert(1)>.tvpost',
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  test('warning list is escaped and escaped warnings count shows', () => {
    const warnings: PreviewWarning[] = [
      { code: 'unknown-tag', message: 'Unknown tag <script>alert(1)</script>', line: 3, column: 7 },
    ];
    const html = renderPreviewDocument({
      ...base,
      warnings,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('1 warning');
    expect(html).toContain('<details class="pv-warnings">');
    expect(html).toContain('3:7');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('warning list caps at 50 items but summary shows the total', () => {
    const warnings: PreviewWarning[] = Array.from({ length: 120 }, (_, i) => ({
      code: 'unknown-tag',
      message: `warning ${i + 1}`,
      line: i + 1,
      column: 1,
    }));
    const html = renderPreviewDocument({
      ...base,
      warnings,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('120 warnings');
    expect(html).toContain('— warning 50 ');
    expect(html).not.toContain('warning 51');
    expect(html).toContain('and 70 more warnings');
    expect((html.match(/<li>/g) ?? []).length).toBe(51); // 50 items + "… and N more" row
  });

  test('warning list at exactly 50 items renders no "more" row', () => {
    const warnings: PreviewWarning[] = Array.from({ length: 50 }, (_, i) => ({
      code: 'unknown-tag',
      message: `warning ${i + 1}`,
      line: i + 1,
      column: 1,
    }));
    const html = renderPreviewDocument({
      ...base,
      warnings,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('50 warnings');
    expect(html).toContain('— warning 50 ');
    expect(html).not.toContain('more warning');
    expect((html.match(/<li>/g) ?? []).length).toBe(50);
  });

  test('pluralizes warning count', () => {
    const warnings: PreviewWarning[] = [
      { code: 'unknown-tag', message: 'a', line: 1, column: 1 },
      { code: 'unclosed-tag', message: 'b', line: 2, column: 1 },
    ];
    const html = renderPreviewDocument({
      ...base,
      warnings,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('2 warnings');
  });

  test('empty state renders guidance, no raw content', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'empty' },
    });
    expect(html).toContain('Nothing to preview');
    expect(html).toContain('AXIS: Open Post Preview');
    expect(html).toContain('[b]My script[/b]');
  });

  test('error state does not echo content and shows the message', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'error', message: 'Source closed. Run AXIS: Preview Post again.' },
    });
    expect(html).toContain('Preview failed');
    expect(html).toContain('Source closed. Run AXIS: Preview Post again.');
    expect(html).not.toContain('Nothing to preview');
  });

  test('nonce is required and sanitized in the style tag', () => {
    const html = renderPreviewDocument({
      ...base,
      nonce: 'abc"</style><script>alert(1)</script>',
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('<style nonce="abcstylescriptalert1script">');
  });

  test('document has lang, title and color-scheme meta', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<title>Preview Post</title>');
    expect(html).toContain('name="color-scheme" content="light dark"');
  });

  test('no warnings renders no details block', () => {
    const html = renderPreviewDocument({
      ...base,
      content: { kind: 'post', html: '<p>hi</p>' },
    });
    expect(html).not.toContain('<details');
  });
});
