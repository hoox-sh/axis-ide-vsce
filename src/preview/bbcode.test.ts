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
import {
  MAX_INPUT_BYTES,
  MAX_TAGS,
  normalizeSource,
  parseBbcode,
  truncateUtf8,
  type BlockNode,
  type PreviewWarningCode,
} from './bbcode';

const codes = (src: string): PreviewWarningCode[] => parseBbcode(src).warnings.map((w) => w.code);

const firstBlock = (src: string): BlockNode => {
  const { blocks } = parseBbcode(src);
  expect(blocks.length).toBeGreaterThan(0);
  return blocks[0];
};

describe('verified tags parse to the expected AST', () => {
  test('[b] strong', () => {
    const b = firstBlock('[b]bold[/b]');
    expect(b).toEqual({
      type: 'paragraph',
      children: [{ type: 'strong', children: [{ type: 'text', text: 'bold' }] }],
    });
  });

  test('[i] emphasis', () => {
    const b = firstBlock('[i]it[/i]');
    expect(b).toEqual({
      type: 'paragraph',
      children: [{ type: 'em', children: [{ type: 'text', text: 'it' }] }],
    });
  });

  test('[s] strikethrough', () => {
    const b = firstBlock('[s]gone[/s]');
    expect(b).toEqual({
      type: 'paragraph',
      children: [{ type: 's', children: [{ type: 'text', text: 'gone' }] }],
    });
  });

  test('[pine] keeps raw content verbatim', () => {
    const b = firstBlock('[pine][b]not bold[/b]\n$SPY[/pine]');
    expect(b).toEqual({ type: 'pine', content: '[b]not bold[/b]\n$SPY' });
  });

  test('[list] unordered', () => {
    const b = firstBlock('[list]\n[*] one\n[*] two\n[/list]');
    expect(b).toEqual({
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'text', text: 'one' }],
        [{ type: 'text', text: 'two' }],
      ],
    });
  });

  test('[list=1] ordered', () => {
    const b = firstBlock('[list=1]\n[*] one\n[/list]');
    expect(b).toMatchObject({ type: 'list', ordered: true });
  });

  test('[*] marker switches items; text after marker is item body', () => {
    const b = firstBlock('[list]\n[*]first line\ncontinued\n[*]second\n[/list]');
    expect(b).toMatchObject({
      type: 'list',
      items: [
        [
          { type: 'text', text: 'first line' },
          { type: 'br' },
          { type: 'text', text: 'continued' },
        ],
        [{ type: 'text', text: 'second' }],
      ],
    });
  });

  test('list preamble renders as paragraph with warning', () => {
    const { blocks, warnings } = parseBbcode('[list]intro text\n[*] a\n[/list]');
    expect(blocks[0]).toMatchObject({ type: 'paragraph' });
    expect(blocks[1]).toMatchObject({ type: 'list' });
    expect(warnings.some((w) => w.code === 'list-preamble')).toBe(true);
  });

  test('empty list items are dropped with list-empty-item', () => {
    const { blocks, warnings } = parseBbcode('[list]\n[*]\n[*] real\n[/list]');
    expect(blocks[0]).toMatchObject({ type: 'list', items: [[{ type: 'text', text: 'real' }]] });
    expect(warnings.some((w) => w.code === 'list-empty-item')).toBe(true);
  });

  test('[*] outside a list is literal text with list-marker-outside', () => {
    const { blocks, warnings } = parseBbcode('a [*] b');
    expect(blocks[0]).toMatchObject({ type: 'paragraph' });
    expect(JSON.stringify(blocks)).toContain('[*]');
    expect(warnings.some((w) => w.code === 'list-marker-outside')).toBe(true);
  });

  test('[quote] wraps blocks', () => {
    const b = firstBlock('[quote]hello [b]world[/b][/quote]');
    expect(b.type).toBe('quote');
  });

  test('[quote] can contain a pine block and a list', () => {
    const b = firstBlock('[quote]\n[list]\n[*] a\n[/list]\n[pine]x[/pine]\n[/quote]');
    expect(b.type).toBe('quote');
    if (b.type === 'quote') {
      expect(b.children.map((c) => c.type)).toEqual(['list', 'pine']);
    }
  });

  test('[url=https://…] captures the URL (normalized)', () => {
    const b = firstBlock('[url=https://example.com]label[/url]');
    expect(b).toEqual({
      type: 'paragraph',
      children: [
        {
          type: 'url',
          href: 'https://example.com/',
          children: [{ type: 'text', text: 'label' }],
        },
      ],
    });
  });

  test('[url=] with no URL warns invalid-url and keeps the label', () => {
    const { blocks, warnings } = parseBbcode('[url=]label[/url]');
    const para = blocks[0];
    if (para.type !== 'paragraph') throw new Error('expected paragraph');
    expect(para.children[0]).toMatchObject({ type: 'url', href: null });
    expect(warnings.some((w) => w.code === 'invalid-url')).toBe(true);
  });

  test('empty link label falls back to the URL with empty-link-label', () => {
    const { blocks, warnings } = parseBbcode('[url=https://example.com][/url]');
    const para = blocks[0];
    if (para.type !== 'paragraph') throw new Error('expected paragraph');
    expect(para.children[0]).toMatchObject({
      type: 'url',
      href: 'https://example.com/',
      children: [{ type: 'text', text: 'https://example.com' }],
    });
    expect(warnings.some((w) => w.code === 'empty-link-label')).toBe(true);
  });

  test('[url=] without closing bracket is literal text + unclosed-tag', () => {
    const { blocks, warnings } = parseBbcode('[url=https://example.com here');
    expect(JSON.stringify(blocks)).toContain('[url=https://example.com here');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });

  test('[image] captures a valid URL', () => {
    const b = firstBlock('[image]https://cdn.example.com/a.png[/image]');
    expect(b).toEqual({ type: 'image', url: 'https://cdn.example.com/a.png', href: 'https://cdn.example.com/a.png' });
  });

  test('[image] with empty content is literal text + empty-image', () => {
    const { blocks, warnings } = parseBbcode('[image][/image]');
    expect(JSON.stringify(blocks)).toContain('[image]');
    expect(warnings.some((w) => w.code === 'empty-image')).toBe(true);
  });

  test('[image] with javascript: URL is literal text + invalid-image-url', () => {
    const { blocks, warnings } = parseBbcode('[image]javascript:alert(1)[/image]');
    expect(blocks[0].type).toBe('paragraph');
    expect(JSON.stringify(blocks)).toContain('javascript:alert(1)');
    expect(warnings.some((w) => w.code === 'invalid-image-url')).toBe(true);
  });

  test('symbols: $SPY and $AMEX:SPY become symbol nodes', () => {
    const b = firstBlock('long $SPY and $AMEX:SPY');
    if (b.type !== 'paragraph') throw new Error('expected paragraph');
    expect(b.children).toEqual([
      { type: 'text', text: 'long ' },
      { type: 'symbol', text: '$SPY' },
      { type: 'text', text: ' and ' },
      { type: 'symbol', text: '$AMEX:SPY' },
    ]);
  });

  test('nested quote/list content does not duplicate tokenizer warnings', () => {
    // One warning per uppercase tag ([B] and [/B]), not two per tag.
    const quote = parseBbcode('[quote][B]x[/B][/quote]');
    expect(quote.warnings.filter((w) => w.code === 'tag-case')).toHaveLength(2);
    const list = parseBbcode('[list]\n[*] [B]x[/B]\n[/list]');
    expect(list.warnings.filter((w) => w.code === 'tag-case')).toHaveLength(2);
  });

  test('[pine] raw content emits no warnings and consumes no tag budget', () => {
    const clean = parseBbcode('[pine][UNCLOSED [tag] [B]x[/B][/pine][b]ok[/b]');
    expect(clean.warnings).toEqual([]);
    const many = parseBbcode(`[pine]${'[x]'.repeat(MAX_TAGS + 10)}[/pine]`);
    expect(many.warnings).toEqual([]);
    const pine = many.blocks.find((b) => b.type === 'pine');
    expect(pine && pine.type === 'pine' ? pine.content : '').toBe(
      '[x]'.repeat(MAX_TAGS + 10),
    );
  });

  test('$ inside [pine] is not a symbol', () => {
    const b = firstBlock('[pine]x = $SPY[/pine]');
    expect(b).toEqual({ type: 'pine', content: 'x = $SPY' });
  });

  test('$ inside a url label is not a symbol', () => {
    const b = firstBlock('[url=https://example.com]$SPY[/url]');
    if (b.type !== 'paragraph') throw new Error('expected paragraph');
    const url = b.children[0];
    expect(url.type).toBe('url');
    if (url.type === 'url') {
      expect(url.children).toEqual([{ type: 'text', text: '$SPY' }]);
    }
  });

  test('a bare $ is not a symbol', () => {
    const b = firstBlock('costs $ 5');
    expect(JSON.stringify(b)).toContain('$ 5');
  });
});

describe('nesting and inline markup', () => {
  test('nested inline tags', () => {
    const b = firstBlock('[b]bold [i]and italic[/i][/b]');
    expect(b).toEqual({
      type: 'paragraph',
      children: [
        {
          type: 'strong',
          children: [
            { type: 'text', text: 'bold ' },
            { type: 'em', children: [{ type: 'text', text: 'and italic' }] },
          ],
        },
      ],
    });
  });

  test('nested quote flattens into the outer quote with nested-quote warning', () => {
    const { blocks, warnings } = parseBbcode('[quote]a[quote]b[/quote]c[/quote]');
    expect(blocks).toHaveLength(1);
    const quote = blocks[0];
    expect(quote.type).toBe('quote');
    if (quote.type === 'quote') {
      expect(quote.children.map((c) => c.type)).toEqual(['paragraph', 'paragraph', 'paragraph']);
    }
    expect(warnings.some((w) => w.code === 'nested-quote')).toBe(true);
  });

  test('nested [list] text inside [pine] does not trigger nested-list flattening', () => {
    const { warnings } = parseBbcode(
      '[list]\n[*] a\n[pine]s = "[list]x[/list]"\n[/pine]\n[/list]',
    );
    expect(warnings.some((w) => w.code === 'nested-list')).toBe(false);
  });

  test('nested list flattens inner items into the outer list', () => {
    const { blocks, warnings } = parseBbcode('[list]\n[*] a\n[list]\n[*] inner\n[/list]\n[*] b\n[/list]');
    expect(blocks).toHaveLength(1);
    if (blocks[0].type === 'list') {
      expect(blocks[0].items).toHaveLength(3);
    }
    expect(warnings.some((w) => w.code === 'nested-list')).toBe(true);
  });

  test('nesting deeper than 32 hits nesting-limit and stays literal', () => {
    const src = `${'[b]'.repeat(40)}x${'[/b]'.repeat(40)}`;
    const { warnings } = parseBbcode(src);
    expect(warnings.some((w) => w.code === 'nesting-limit')).toBe(true);
  });

  test('1,000 nested [b] tags hit the depth cap without crashing', () => {
    const src = `${'[b]'.repeat(1000)}x${'[/b]'.repeat(1000)}`;
    expect(() => parseBbcode(src)).not.toThrow();
    expect(codes(src)).toContain('nesting-limit');
  });

  test('empty pair renders nothing', () => {
    expect(parseBbcode('[b][/b]').blocks).toEqual([]);
  });

  test('empty inline pair with whitespace renders nothing', () => {
    expect(parseBbcode('[b]  [/b]').blocks).toEqual([]);
  });
});

describe('malformed input', () => {
  test('unclosed inline tag is literal text + unclosed-tag', () => {
    const { blocks, warnings } = parseBbcode('[b]oops');
    expect(JSON.stringify(blocks)).toContain('[b]');
    expect(JSON.stringify(blocks)).toContain('oops');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });

  test('unclosed block tag auto-closes at EOF with unclosed-tag', () => {
    const { blocks, warnings } = parseBbcode('[pine]plot(close)');
    expect(blocks[0]).toMatchObject({ type: 'pine' });
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });

  test('mismatched close renders as literal, open follows the inline rule', () => {
    const { blocks, warnings } = parseBbcode('[b]x[/i]');
    expect(JSON.stringify(blocks)).toContain('[/i]');
    expect(warnings.some((w) => w.code === 'mismatched-close')).toBe(true);
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });

  test('orphan close is literal text + orphan-close', () => {
    const { blocks, warnings } = parseBbcode('a [/b] b');
    expect(JSON.stringify(blocks)).toContain('[/b]');
    expect(warnings.some((w) => w.code === 'orphan-close')).toBe(true);
  });

  test('unknown tag renders as literal text + unknown-tag', () => {
    const { blocks, warnings } = parseBbcode('[chart]my chart[/chart]');
    expect(JSON.stringify(blocks)).toContain('[chart]');
    expect(JSON.stringify(blocks)).toContain('[/chart]');
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(true);
  });

  test('unverified tags render as literal text', () => {
    for (const tag of ['u', 'code', 'img', 'quote=author', 'spoiler', 'table', 'tr', 'td', 'th', 'hr', 'video', 'script', 'idea', 'symbol']) {
      const { warnings } = parseBbcode(`[${tag}]x[/${tag.split('=')[0]}]`);
      expect(warnings.some((w) => w.code === 'unknown-tag'), `expected unknown-tag for [${tag}]`).toBe(true);
    }
  });

  test('[url] without = is literal text + unknown-tag', () => {
    const { warnings } = parseBbcode('[url]https://example.com[/url]');
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(true);
  });

  test('[list=a] yields invalid-list-value, not unknown-tag', () => {
    const { blocks, warnings } = parseBbcode('[list=a]\n[*] x\n[/list]');
    expect(warnings.some((w) => w.code === 'invalid-list-value')).toBe(true);
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(false);
    expect(JSON.stringify(blocks)).toContain('[list=a]');
  });

  test('[list=2], [list=01] and [list=true] all yield invalid-list-value', () => {
    for (const value of ['2', '01', 'true']) {
      const { warnings } = parseBbcode(`[list=${value}]\n[*] x\n[/list]`);
      expect(warnings.some((w) => w.code === 'invalid-list-value'), `value ${value}`).toBe(true);
    }
  });

  test('[list=1] stays valid and ordered', () => {
    const { warnings } = parseBbcode('[list=1]\n[*] a\n[/list]');
    expect(warnings).toEqual([]);
  });

  test('[list] with no items renders content as paragraph + list-no-items', () => {
    const { blocks, warnings } = parseBbcode('[list]just text[/list]');
    expect(blocks).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'just text' }] },
    ]);
    expect(warnings.some((w) => w.code === 'list-no-items')).toBe(true);
  });

  test('[list] with preamble and no items does not duplicate content', () => {
    const { blocks, warnings } = parseBbcode('[list]hello[/list]');
    expect(blocks).toHaveLength(1);
    expect(warnings.some((w) => w.code === 'list-no-items')).toBe(true);
  });

  test('list with no [*] at all but only preamble warns list-no-items', () => {
    expect(codes('[list]\nplain\n[/list]')).toContain('list-no-items');
  });

  test('[list] items with nested [list] strip inner wrapper tags', () => {
    const { blocks, warnings } = parseBbcode('[list]\n[*] a\n[list]\n[*] b\n[/list]\n[/list]');
    if (blocks[0].type === 'list') {
      expect(blocks[0].items.map((i) => i.map((n) => (n.type === 'text' ? n.text : '')).join(''))).toEqual(['a', 'b']);
    }
    expect(warnings.some((w) => w.code === 'nested-list')).toBe(true);
  });

  test('300 KiB input is truncated with truncated warning', () => {
    const big = `${'a'.repeat(MAX_INPUT_BYTES + 1000)}[b]tail[/b]`;
    const { warnings } = parseBbcode(big);
    expect(warnings.some((w) => w.code === 'truncated')).toBe(true);
  });

  test('truncation never splits a multi-byte code point', () => {
    const { text } = truncateUtf8('€'.repeat(100), 10);
    expect(text).toBe('€€€');
  });

  test('more than 10,000 tags truncates the rest as text with tag-limit', () => {
    const src = '[b]x[/b]'.repeat(6000); // 12,000 tags
    const { warnings } = parseBbcode(src);
    expect(warnings.filter((w) => w.code === 'tag-limit')).toHaveLength(1);
  });

  test('mismatched block close renders as literal via inline path', () => {
    const { blocks, warnings } = parseBbcode('[b]x[/pine]');
    expect(JSON.stringify(blocks)).toContain('[/pine]');
    expect(warnings.length).toBeGreaterThan(0);
  });
});

describe('normalization and positions', () => {
  test('CRLF and CR normalize to LF', () => {
    expect(parseBbcode('a\r\n\r\nb').blocks).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'a' }] },
      { type: 'paragraph', children: [{ type: 'text', text: 'b' }] },
    ]);
    expect(parseBbcode('a\rb').blocks).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'a' }, { type: 'br' }, { type: 'text', text: 'b' }] },
    ]);
  });

  test('normalizeSource strips C0/C1 controls but keeps tab and LF', () => {
    expect(normalizeSource('a\0b\tc\x7fd\x85e')).toBe('ab\tcde');
  });

  test('normalizeSource strips bidi/format controls (Trojan Source)', () => {
    const bidi = [
      '\u061C', // ALM
      '\u200E', '\u200F', // LRM / RLM
      '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', // LRE RLE PDF LRO RLO
      '\u2066', '\u2067', '\u2068', '\u2069', // LRI RLI FSI PDI
    ];
    for (const ch of bidi) {
      const out = normalizeSource(`a${ch}b`);
      expect(out).toBe('ab');
    }
    // U+FEFF (BOM / ZWNBSP) is stripped too.
    expect(normalizeSource('\uFEFFa\uFEFFb')).toBe('ab');
    // Stripped everywhere, including inside tags and pine blocks.
    const { blocks } = parseBbcode('[b]\u202Etxt\u202C[/b]\n[pine]plot(close) \u200F// x[/pine]');
    const json = JSON.stringify(blocks);
    for (const ch of [...bidi, '\uFEFF']) {
      expect(json).not.toContain(ch);
    }
  });

  test('warnings carry 1-based line and column', () => {
    const { warnings } = parseBbcode('ok\n\n[chart]x[/chart]');
    const w = warnings.find((w) => w.code === 'unknown-tag');
    expect(w).toBeDefined();
    expect(w?.line).toBe(3);
    expect(w?.column).toBe(1);
  });

  test('case-insensitive tags warn tag-case but still parse', () => {
    const { blocks, warnings } = parseBbcode('[B]bold[/B]');
    expect(blocks[0]).toMatchObject({
      type: 'paragraph',
      children: [{ type: 'strong', children: [{ type: 'text', text: 'bold' }] }],
    });
    expect(warnings.filter((w) => w.code === 'tag-case')).toHaveLength(2);
  });

  test('empty document yields no blocks and no warnings', () => {
    expect(parseBbcode('')).toEqual({ blocks: [], warnings: [] });
    expect(parseBbcode('   \n\n  ').blocks).toEqual([]);
  });

  test('single newline inside a paragraph becomes <br>', () => {
    const b = firstBlock('one\ntwo');
    expect(b).toMatchObject({
      type: 'paragraph',
      children: [{ type: 'text', text: 'one' }, { type: 'br' }, { type: 'text', text: 'two' }],
    });
  });

  test('paragraph whitespace is trimmed', () => {
    const b = firstBlock('   hello   ');
    expect(b).toMatchObject({ children: [{ type: 'text', text: 'hello' }] });
  });

  test('links inside paragraphs keep following text', () => {
    const { blocks } = parseBbcode('see [url=https://example.com]docs[/url] now');
    expect(blocks[0]).toMatchObject({
      children: [
        { type: 'text', text: 'see ' },
        { type: 'url' },
        { type: 'text', text: ' now' },
      ],
    });
  });

  test('mismatched close inside a url label is literal + nested-inline', () => {
    const { warnings } = parseBbcode('[url=https://example.com]a[/b][/url]');
    expect(warnings.some((w) => w.code === 'nested-inline')).toBe(true);
  });

  test('non-https image URLs are rejected', () => {
    for (const url of ['http://x.test/a.png', 'data:image/png;base64,AA', 'file:///etc/passwd']) {
      expect(codes(`[image]${url}[/image]`)).toContain('invalid-image-url');
    }
  });

  test('non-https link URLs are rejected', () => {
    for (const url of ['http://example.com', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://x.test/']) {
      expect(codes(`[url=${url}]x[/url]`)).toContain('invalid-url');
    }
  });

  test('protocol-relative URLs are rejected', () => {
    expect(codes('[url=//evil.test]x[/url]')).toContain('invalid-url');
    expect(codes('[image]//evil.test/a.png[/image]')).toContain('invalid-image-url');
  });

  test('URLs with credentials are rejected', () => {
    expect(codes('[url=https://user:pass@evil.test]x[/url]')).toContain('invalid-url');
  });

  test('URLs longer than 2048 chars are rejected', () => {
    const long = `https://example.com/${'a'.repeat(2048)}`;
    expect(codes(`[url=${long}]x[/url]`)).toContain('url-too-long');
    expect(codes(`[image]${long}[/image]`)).toContain('url-too-long');
  });

  test('[b] after paragraph break starts a new paragraph', () => {
    const { blocks } = parseBbcode('one\n\n[b]two[/b]');
    expect(blocks).toHaveLength(2);
    expect(blocks[1]).toMatchObject({
      type: 'paragraph',
      children: [{ type: 'strong', children: [{ type: 'text', text: 'two' }] }],
    });
  });

  test('inline tags across a paragraph boundary do not leak', () => {
    const { blocks } = parseBbcode('[b]one\n\ntwo');
    // first block: [b] unclosed → literal in paragraph 1; second paragraph plain text
    expect(blocks).toHaveLength(2);
    expect(JSON.stringify(blocks[0])).toContain('[b]');
  });
});

describe('branch coverage: literal brackets and tag-context limits', () => {
  test('a "[" that cannot start a tag is literal text, not unclosed-tag', () => {
    const { blocks, warnings } = parseBbcode('a [- b [ and done');
    expect(blocks).toHaveLength(1);
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(false);
  });

  test('a lone "[" at end of input is literal text', () => {
    const { warnings } = parseBbcode('trailing [');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(false);
  });

  test('a known tag inside a [url=…] label is literal + nested-inline', () => {
    const { warnings } = parseBbcode('[url=https://example.com][b]x[/b][/url]');
    expect(warnings.some((w) => w.code === 'nested-inline')).toBe(true);
  });

  test('an unknown tag inside a [url=…] label is literal + unknown-tag', () => {
    const { warnings } = parseBbcode('[url=https://example.com][zzz]x[/zzz][/url]');
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(true);
  });

  test('[url=…] at the nesting cap warns nesting-limit and stays literal', () => {
    const src = `${'[b]'.repeat(32)}[url=https://example.com]x[/url]${'[/b]'.repeat(32)}`;
    const { warnings } = parseBbcode(src);
    expect(warnings.some((w) => w.code === 'nesting-limit')).toBe(true);
  });

  test('[url=…] without a closing [/url] is literal + unclosed-tag', () => {
    const { blocks, warnings } = parseBbcode('[url=https://example.com]label');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
    expect(JSON.stringify(blocks)).toContain('[url=https://example.com]');
    expect(JSON.stringify(blocks)).toContain('label');
  });

  test('[b=1] with an attribute is not supported + unknown-tag', () => {
    const { warnings } = parseBbcode('[b=1]x[/b]');
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(true);
  });

  test('a block tag inside a list item is literal + unknown-tag (not allowed here)', () => {
    const { warnings } = parseBbcode('[list]\n[*] see [image]https://example.com/a.png[/image]\n[/list]');
    expect(warnings.some((w) => w.code === 'unknown-tag')).toBe(true);
  });

  test('[pine] content longer than 64 KiB is truncated with truncated warning', () => {
    const src = `[pine]${'x'.repeat(64 * 1024 + 1)}[/pine]`;
    const { blocks, warnings } = parseBbcode(src);
    expect(warnings.some((w) => w.code === 'truncated')).toBe(true);
    const pine = blocks.find((b) => b.type === 'pine');
    expect(pine && pine.type === 'pine' ? pine.content.length : 0).toBe(64 * 1024);
  });

  test('quote nesting deeper than 32 warns nesting-limit', () => {
    const src = `${'[quote]'.repeat(33)}x${'[/quote]'.repeat(33)}`;
    const { warnings } = parseBbcode(src);
    expect(warnings.some((w) => w.code === 'nesting-limit')).toBe(true);
  });

  test('[quote] without a closing [/quote] auto-closes with unclosed-tag', () => {
    const { warnings } = parseBbcode('[quote]some text');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });

  test('[list] without a closing [/list] auto-closes with unclosed-tag', () => {
    const { warnings } = parseBbcode('[list]\n[*] item');
    expect(warnings.some((w) => w.code === 'unclosed-tag')).toBe(true);
  });
});
