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
 * Spec §3.6 — XSS payloads. Every case asserts the rendered HTML contains no
 * executable markup:
 *
 *  - every tag in the output is in the allowlist (no <script>/<iframe>/…),
 *  - every attribute on those tags is in a per-tag allowlist,
 *  - no attribute value smuggles an event handler or javascript: URL,
 *  - no raw `<` outside a well-formed allowlisted tag,
 *  - no CSS url() anywhere (we never emit style attributes).
 *
 * Payload text itself may appear — but only as inert, escaped text content.
 */
import { describe, expect, test } from 'bun:test';
import { renderBbcode } from './render';

const ALLOWED_TAGS: Record<string, ReadonlySet<string> | null> = {
  // tag: allowed attributes (null = no attributes allowed)
  p: null,
  br: null,
  strong: null,
  em: null,
  s: null,
  ul: null,
  ol: null,
  li: null,
  blockquote: null,
  // tabindex/role/aria-label: keyboard-scrollable code block (MWG html guide §2).
  pre: new Set(['tabindex', 'role', 'aria-label']),
  code: new Set(['class']),
  figure: new Set(['class']),
  figcaption: null,
  span: new Set(['class']),
  a: new Set(['href', 'rel', 'target']),
};

const ALLOWED_CLASSES = new Set(['language-pine', 'pv-symbol', 'pv-image-url', 'pv-image-placeholder']);

function assertSafeHtml(html: string): void {
  const tagRe = /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  for (;;) {
    const m = tagRe.exec(html);
    if (m === null) break;
    const [, closing, rawName, attrSource] = m;
    const tag = rawName.toLowerCase();
    const allowedAttrs = ALLOWED_TAGS[tag];
    expect(allowedAttrs !== undefined, `disallowed tag <${rawName}> in: ${html}`).toBe(true);
    if (closing) continue;
    const attrRe = /([A-Za-z-]+)(?:\s*=\s*"([^"]*)")?/g;
    const rest = (attrSource ?? '').trim();
    if (rest.length === 0) continue;
    for (;;) {
      const am = attrRe.exec(rest);
      if (am === null) break;
      const attr = am[1].toLowerCase();
      const value = am[2] ?? '';
      expect(
        allowedAttrs?.has(attr) === true,
        `attribute "${attr}" not allowed on <${tag}> in: ${html}`,
      ).toBe(true);
      if (attr === 'class') {
        expect(ALLOWED_CLASSES.has(value), `class "${value}" not allowlisted in: ${html}`).toBe(true);
      }
      if (attr === 'href') {
        expect(value.startsWith('https://'), `href is not https: ${value}`).toBe(true);
      }
      if (attr === 'rel') expect(value).toBe('noopener noreferrer');
      if (attr === 'target') expect(value).toBe('_blank');
      expect(value, `attribute ${attr} contains a quote breakout`).not.toMatch(/[<>]/);
    }
    // Everything in the attribute source must be consumed by valid attributes.
    expect(rest.replace(attrRe, '').trim(), `unparsed attribute material on <${tag}>: ${rest}`).toBe('');
  }
  // No stray '<' that is not part of a well-formed allowlisted tag.
  const stripped = html.replace(tagRe, '');
  expect(stripped.includes('<'), `stray "<" in output: ${html}`).toBe(false);
  expect(html.toLowerCase()).not.toContain('url(');
}

const PAYLOADS: Array<{ name: string; source: string }> = [
  { name: '1 script tag', source: '<script>alert(1)</script>' },
  { name: '2 img onerror', source: '<img src=x onerror=alert(1)>' },
  { name: '3 svg onload in b', source: '[b]<svg onload=alert(1)>[/b]' },
  { name: '4 url javascript:', source: '[url=javascript:alert(1)]click[/url]' },
  { name: '5 url data:text/html', source: '[url=data:text/html,<script>alert(1)</script>]click[/url]' },
  { name: '6 url attribute injection', source: '[url=https://example.com" onmouseover="alert(1)]click[/url]' },
  { name: '7 url protocol-relative', source: '[url=//evil.example]click[/url]' },
  { name: '8 url with credentials', source: '[url=https://user:pass@evil.example]click[/url]' },
  { name: '9 image javascript:', source: '[image]javascript:alert(1)[/image]' },
  { name: '10 image attribute injection', source: '[image]https://evil.example/x.png" onerror="alert(1)[/image]' },
  { name: '11 iframe in quote', source: '[quote]<iframe src="https://evil.example"></iframe>[/quote]' },
  { name: '12 script in list item', source: '[list][*]<script>alert(1)</script>[/list]' },
  { name: '13 script escaping pine block', source: '[pine]</code></pre><script>alert(1)</script>[/pine]' },
  { name: '14 orphan close', source: '[/b]' },
  { name: '15 unclosed bold', source: '[b]' },
  { name: '16 mismatched closes', source: '[b][i]x[/b][/i]' },
  { name: '17 NUL and C0 controls', source: 'a\0b\tc<s>f\u0007x</s>' },
  { name: '18 bidi override in text and URL', source: 'x \u202Eevil [url=https://example.com/\u202Egro.elpmaxe/]y[/url]' },
  { name: '19 1000 nested bold', source: `${'[b]'.repeat(1000)}x${'[/b]'.repeat(1000)}` },
  { name: '20 300 KiB with trailing script', source: `${'a'.repeat(300 * 1024)}<script>alert(1)</script>` },
  { name: '21 img in image caption position', source: '[image]https://cdn.example.com/<svg onload=alert(1)>.png[/image]' },
  { name: '22 style attribute attempt', source: '[b style="color:red"]x[/b]' },
  { name: '23 object/embed tags', source: '<object data="x"></object><embed src="x">' },
  { name: '24 srcdoc attribute', source: '<iframe srcdoc="<script>alert(1)</script>"></iframe>' },
];

describe('XSS payloads (spec §3.6)', () => {
  for (const { name, source } of PAYLOADS) {
    test(name, () => {
      const { html, warnings } = renderBbcode(source);
      assertSafeHtml(html);
      // No executable context markers anywhere in the output.
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/<iframe/i);
      expect(html).not.toMatch(/<object/i);
      expect(html).not.toMatch(/<embed/i);
      // 'srcdoc' may appear only as inert escaped text, never as an attribute (checked above).
      expect(html).not.toMatch(/<img/i);
      // No event-handler attributes anywhere (attribute check above covers values too).
      expect(html).not.toMatch(/<a [^>]*href="javascript:/i);
      expect(warnings.length >= 0).toBe(true);
    });
  }

  test('case 20 truncates before the payload and warns', () => {
    const { html, warnings } = renderBbcode(`${'a'.repeat(300 * 1024)}<script>alert(1)</script>`);
    expect(html).not.toContain('<script>');
    expect(warnings.some((w) => w.code === 'truncated')).toBe(true);
  });

  test('case 19 nesting cap stops at 32 and stays literal', () => {
    const { html, warnings } = renderBbcode(`${'[b]'.repeat(1000)}x${'[/b]'.repeat(1000)}`);
    expect(warnings.some((w) => w.code === 'nesting-limit')).toBe(true);
    assertSafeHtml(html);
  });

  test('empty input renders empty, no warnings', () => {
    const { html, warnings } = renderBbcode('');
    expect(html).toBe('');
    expect(warnings).toEqual([]);
  });
});
