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
import { hoverForTag, postCompletions, tagAtOffset } from './completions';

describe('postCompletions', () => {
  test('offers all tags plus list1 and the list marker right after [', () => {
    const result = postCompletions('hello [');
    expect(result).not.toBeNull();
    const labels = result?.items.map((item) => item.label);
    expect(labels).toContain('b');
    expect(labels).toContain('pine');
    expect(labels).toContain('url');
    expect(labels).toContain('list1');
    expect(labels).toContain('*');
    expect(result?.replaceStart).toBe('hello ['.length);
  });

  test('list1 mirrors the snippets/post.json ordered-list body', () => {
    const result = postCompletions('[list1');
    const item = result?.items.find((i) => i.label === 'list1');
    expect(item?.insertText).toBe('list=1]\n\t[*] ${1:item}\n[/list]$0');
    expect(item?.insertTextFormat).toBe(2);
  });

  test('list1 is offered alongside list for shared prefixes', () => {
    expect(postCompletions('[l')?.items.map((i) => i.label)).toEqual(['list', 'list1']);
    expect(postCompletions('[list')?.items.map((i) => i.label)).toEqual(['list', 'list1']);
  });

  test('list1 is not offered in closing context', () => {
    const result = postCompletions('[/l');
    expect(result?.items.map((i) => i.label)).toEqual(['/list']);
  });

  test('filters by typed prefix', () => {
    const result = postCompletions('[ur');
    expect(result?.items.map((i) => i.label)).toEqual(['url']);
    expect(result?.replaceStart).toBe(1);
  });

  test('opening snippets exclude the leading bracket (it is already in the document)', () => {
    const result = postCompletions('[b');
    const bold = result?.items.find((i) => i.label === 'b');
    expect(bold?.insertText).toBe('b]${1:text}[/b]$0');
  });

  test('closing context offers close tags only, replacing past the slash', () => {
    const result = postCompletions('some [/u');
    expect(result?.items.map((i) => i.label)).toEqual(['/url']);
    expect(result?.replaceStart).toBe('some [/'.length);
    expect(result?.items[0]?.insertText).toBe('url]$0');
  });

  test('closing context with empty prefix offers every close tag', () => {
    const result = postCompletions('[/');
    expect(result?.items.length).toBe(8);
  });

  test('no completions after a complete tag or outside a tag', () => {
    expect(postCompletions('[b]text')).toBeNull();
    expect(postCompletions('plain text')).toBeNull();
    expect(postCompletions('a [b] c [/')).not.toBeNull();
  });

  test('does not trigger inside the tag value', () => {
    expect(postCompletions('[url=https://example.com')).toBeNull();
  });

  test('does not span lines', () => {
    expect(postCompletions('[link\nnext')).toBeNull();
  });

  test('marker completion replaces the typed asterisk', () => {
    const result = postCompletions('[*');
    expect(result?.items.map((i) => i.label)).toEqual(['*']);
    expect(result?.replaceStart).toBe(1);
    expect(result?.items[0]?.insertText).toBe('*] $0');
  });
});

describe('hoverForTag', () => {
  test('documents known tags', () => {
    expect(hoverForTag('b')).toContain('[b]');
    expect(hoverForTag('URL')).toContain('[url]');
    expect(hoverForTag('pine')).toContain('pine');
  });

  test('documents the list marker', () => {
    expect(hoverForTag('*')).toContain('[*]');
  });

  test('unknown tag returns null', () => {
    expect(hoverForTag('blink')).toBeNull();
  });
});

describe('tagAtOffset', () => {
  const text = 'a [b]bold[/b] and [url=https://x]l[/url]';

  test('finds the tag enclosing the offset', () => {
    expect(tagAtOffset(text, 3)?.tag).toBe('b');
    expect(tagAtOffset(text, 11)?.tag).toBe('b');
    expect(tagAtOffset(text, 18)?.tag).toBe('url');
    expect(tagAtOffset(text, 0)).toBeNull();
  });

  test('hover range covers the whole tag', () => {
    const hit = tagAtOffset(text, 3);
    expect(hit).toEqual({ tag: 'b', start: 2, end: 5 });
  });
});
