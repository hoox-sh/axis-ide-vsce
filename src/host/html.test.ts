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
import { buildHtmlDoc, escapeHtml, escapeHtmlAttr, nonce } from './html';

describe('escapeHtml', () => {
  test('escapes ampersands, angle brackets and quotes', () => {
    expect(escapeHtml(`a & b <c> "d"`)).toBe('a &amp; b &lt;c&gt; &quot;d&quot;');
  });

  test('leaves safe text untouched', () => {
    expect(escapeHtml('plain text 123')).toBe('plain text 123');
  });
});

describe('escapeHtmlAttr', () => {
  test('escapes quotes and markup for double-quoted attributes', () => {
    expect(escapeHtmlAttr('a" onclick="alert(1)')).toBe('a&quot; onclick=&quot;alert(1)');
    expect(escapeHtmlAttr(`<img src=x onerror=alert(1)>`)).toBe(
      '&lt;img src=x onerror=alert(1)&gt;',
    );
    expect(escapeHtmlAttr('a & b')).toBe('a &amp; b');
  });

  test('tolerates nullish input', () => {
    expect(escapeHtmlAttr(undefined as unknown as string)).toBe('');
    expect(escapeHtmlAttr(null as unknown as string)).toBe('');
  });
});

describe('nonce', () => {
  test('keeps alphanumerics', () => {
    expect(nonce('abcXYZ019')).toBe('abcXYZ019');
  });

  test('strips everything else', () => {
    expect(nonce('a/b+c=d e\tf\ng')).toBe('abcdefg');
  });

  test('falls back to axis when nothing survives', () => {
    expect(nonce('')).toBe('axis');
    expect(nonce('!!!///')).toBe('axis');
  });
});

describe('buildHtmlDoc', () => {
  test('assembles the document shell byte-for-byte', () => {
    const doc = buildHtmlDoc({
      title: 'T & <t>',
      csp: `default-src 'none' & <x>`,
      nonce: 'n/once',
      css: 'a { color: red; }\n',
      body: '<p>hi</p>\n',
    });
    expect(doc).toBe(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none' &amp; &lt;x&gt;">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>T &amp; &lt;t&gt;</title>
<style nonce="nonce">
a { color: red; }
</style>
</head>
<body>
<p>hi</p>
</body>
</html>
`);
  });

  test('inserts headExtra before the title and sanitizes the nonce', () => {
    const doc = buildHtmlDoc({
      title: 'AXIS',
      csp: "default-src 'none'",
      nonce: 'ab!cd',
      css: 'x{}\n',
      body: '',
      headExtra: '<meta name="color-scheme" content="light dark">',
    });
    expect(doc).toContain(
      `<meta name="color-scheme" content="light dark">\n<title>AXIS</title>`,
    );
    expect(doc).toContain('<style nonce="abcd">');
  });
});
