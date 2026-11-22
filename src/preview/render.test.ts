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
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderBbcode } from './render';

const FIXTURE_DIR = join(import.meta.dir, 'fixtures');
const fixtures = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith('.tvpost'))
  .sort();

describe('render snapshots', () => {
  for (const fixture of fixtures) {
    test(`renders ${fixture}`, () => {
      const source = readFileSync(join(FIXTURE_DIR, fixture), 'utf8');
      const { html } = renderBbcode(source);
      expect(html).toMatchSnapshot();
    });
  }
});

describe('render structure', () => {
  test('anchors carry rel and target', () => {
    const { html } = renderBbcode('[url=https://example.com]x[/url]');
    expect(html).toContain('<a href="https://example.com/" rel="noopener noreferrer" target="_blank">x</a>');
  });

  test('invalid URL renders label + (invalid link), no anchor', () => {
    const { html, warnings } = renderBbcode('[url=javascript:alert(1)]click[/url]');
    expect(html).toContain('click (invalid link)');
    expect(html).not.toContain('<a ');
    expect(warnings.some((w) => w.code === 'invalid-url')).toBe(true);
  });

  test('invalid image URL renders as literal text, never <img>', () => {
    const { html, warnings } = renderBbcode('[image]javascript:alert(1)[/image]');
    expect(html).not.toContain('<img');
    expect(html).toContain('[image]javascript:alert(1)[/image]');
    expect(warnings.some((w) => w.code === 'invalid-image-url')).toBe(true);
  });

  test('valid image renders placeholder figure, no <img>, no network', () => {
    const { html } = renderBbcode('[image]https://cdn.example.com/a.png[/image]');
    expect(html).toContain('<figure class="pv-image-placeholder">');
    expect(html).toContain('<figcaption>TradingView image — not loaded in preview</figcaption>');
    expect(html).toContain('https://cdn.example.com/a.png');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('url(');
  });

  test('pine block escapes HTML inside content', () => {
    const { html } = renderBbcode('[pine]</code></pre><script>alert(1)</script>[/pine]');
    expect(html).toContain('<pre tabindex="0" role="region" aria-label="Pine code block"><code class="language-pine">');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('text nodes escape &, <, >, "', () => {
    const { html } = renderBbcode('a & b < c > d "e"');
    expect(html).toContain('a &amp; b &lt; c &gt; d &quot;e&quot;');
  });

  test('symbols render as pv-symbol spans', () => {
    const { html } = renderBbcode('$AMEX:SPY up');
    expect(html).toContain('<span class="pv-symbol">$AMEX:SPY</span>');
  });

  test('quote wraps blocks in blockquote', () => {
    const { html } = renderBbcode('[quote][b]hi[/b][/quote]');
    expect(html).toContain('<blockquote><p><strong>hi</strong></p></blockquote>');
  });

  test('unordered and ordered lists', () => {
    expect(renderBbcode('[list]\n[*] a\n[/list]').html).toBe('<ul><li>a</li></ul>');
    expect(renderBbcode('[list=1]\n[*] a\n[/list]').html).toBe('<ol><li>a</li></ol>');
  });

  test('empty document renders empty html', () => {
    expect(renderBbcode('').html).toBe('');
    expect(renderBbcode('   \n\n ').html).toBe('');
  });

  test('warnings are passed through with line and column', () => {
    const { warnings } = renderBbcode('[chart]x[/chart]');
    expect(warnings[0]).toMatchObject({ code: 'unknown-tag', line: 1, column: 1 });
  });
});
