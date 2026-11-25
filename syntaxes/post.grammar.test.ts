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
 * Engine-level test for the hand-written TextMate grammar.
 *
 * Loads `syntaxes/post.tmLanguage.json` through the real `vscode-textmate`
 * engine (with the `vscode-oniguruma` WASM build) and asserts token scopes
 * for the BBCode constructs the AXIS Post dialect supports. This is the
 * check that proves the grammar is not merely well-formed JSON but actually
 * tokenizes the way the documentation claims.
 *
 * Run with: bun test --isolate syntaxes/post.grammar.test.ts
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, test } from 'bun:test';
import * as oniguruma from 'vscode-oniguruma';
import * as vsctm from 'vscode-textmate';

const TAG_OPEN = 'punctuation.definition.tag.begin.post';
const TAG_CLOSE = 'punctuation.definition.tag.end.post';
const TAG_NAME = 'entity.name.tag.post';
const ATTR_VALUE = 'string.unquoted.attribute-value.post';
const ATTR_ASSIGN = 'keyword.operator.assignment.post';
const RAW_CONTENT = 'string.unquoted.raw.post';
const ENTITY = 'constant.character.entity.post';
const LIST_MARKER = 'keyword.control.list.post';
const EMBEDDED = 'meta.embedded.block.post';

interface Token {
  startIndex: number;
  endIndex: number;
  scopes: string[];
}

interface LineTokens {
  line: string;
  tokens: Token[];
}

let grammar: vsctm.IGrammar;

beforeAll(async () => {
  const wasmPath = fileURLToPath(
    new URL('../node_modules/vscode-oniguruma/release/onig.wasm', import.meta.url),
  );
  await oniguruma.loadWASM(readFileSync(wasmPath));
  const rawGrammar = JSON.parse(
    readFileSync(new URL('./post.tmLanguage.json', import.meta.url), 'utf8'),
  ) as vsctm.IRawGrammar;
  const registry = new vsctm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (sources: string[]) => new oniguruma.OnigScanner(sources),
      createOnigString: (str: string) => new oniguruma.OnigString(str),
    }),
    loadGrammar: async () => rawGrammar,
  });
  const loaded = await registry.loadGrammar('source.post');
  if (!loaded) throw new Error('failed to load source.post grammar');
  grammar = loaded;
});

function tokenize(text: string): LineTokens[] {
  const out: LineTokens[] = [];
  let ruleStack = vsctm.INITIAL;
  for (const line of text.split('\n')) {
    const result = grammar.tokenizeLine(line, ruleStack);
    ruleStack = result.ruleStack;
    out.push({ line, tokens: result.tokens as Token[] });
  }
  return out;
}

/** Token covering `offset` on the given (single) line, or undefined. */
function tokenAt(lineTokens: LineTokens, offset: number): Token {
  const token = lineTokens.tokens.find((t) => t.startIndex <= offset && offset < t.endIndex);
  if (!token) throw new Error(`no token at offset ${offset} in ${JSON.stringify(lineTokens.line)}`);
  return token;
}

/** Token whose text equals `text` and starts at or after `from`. */
function tokenWithText(lineTokens: LineTokens, text: string, from = 0): Token | undefined {
  return lineTokens.tokens.find((t) => lineTokens.line.slice(t.startIndex, t.endIndex) === text && t.startIndex >= from);
}

function scopesAt(lineTokens: LineTokens, offset: number): string[] {
  return tokenAt(lineTokens, offset).scopes;
}

function tokenText(lineTokens: LineTokens, token: Token): string {
  return lineTokens.line.slice(token.startIndex, token.endIndex);
}

/**
 * vscode-textmate reports a trailing unmatched-text run one past the line end
 * (endIndex === line.length + 1). Clamp for comparisons that assume tokens stay
 * within the line.
 */
function clampedEnd(lineTokens: LineTokens, token: Token): number {
  return Math.min(token.endIndex, lineTokens.line.length);
}

describe('post.tmLanguage.json under vscode-textmate', () => {
  test('[b]…[/b] tags are tag-scoped, content is not', () => {
    const [lt] = tokenize('[b]bold[/b]');
    expect(scopesAt(lt, 0)).toContain(TAG_OPEN); // [
    expect(scopesAt(lt, 1)).toContain(TAG_NAME); // b
    expect(scopesAt(lt, 2)).toContain(TAG_CLOSE); // ]
    // "bold" content must not carry tag scopes
    const content = tokenAt(lt, 3);
    expect(content.scopes).not.toContain(TAG_NAME);
    expect(content.scopes).not.toContain(TAG_OPEN);
    // closing tag: "[" at 7, "/" at 8, "b" at 9, "]" at 10
    expect(tokenText(lt, tokenAt(lt, 7))).toBe('[');
    expect(scopesAt(lt, 8)).toContain(TAG_OPEN); // the "/"
    expect(scopesAt(lt, 9)).toContain(TAG_NAME);
    expect(scopesAt(lt, 10)).toContain(TAG_CLOSE);
  });

  test('closing tag slash is scoped as tag punctuation', () => {
    const [lt] = tokenize('[/b]');
    expect(tokenText(lt, tokenAt(lt, 0))).toBe('[');
    expect(scopesAt(lt, 1)).toContain(TAG_OPEN); // the "/"
    expect(scopesAt(lt, 2)).toContain(TAG_NAME); // b
    expect(scopesAt(lt, 3)).toContain(TAG_CLOSE); // ]
  });

  test('[url=https://…] label [/url] scopes the attribute value', () => {
    const url = 'https://example.com/page?a=1&b=2';
    const [lt] = tokenize(`[url=${url}]label[/url]`);
    const value = tokenWithText(lt, url);
    expect(value).toBeDefined();
    expect(value?.scopes).toContain(ATTR_VALUE);
    const assign = tokenWithText(lt, '=');
    expect(assign?.scopes).toContain(ATTR_ASSIGN);
    const name = tokenWithText(lt, 'url');
    expect(name?.scopes).toContain(TAG_NAME);
    // label content is plain
    const label = tokenWithText(lt, 'label');
    expect(label?.scopes).not.toContain(TAG_NAME);
  });

  test('attribute value may contain quotes; the whole value stays one token', () => {
    const value = 'https://example.com/"quoted"';
    const [lt] = tokenize(`[url=${value}]x[/url]`);
    const valueToken = tokenWithText(lt, value);
    expect(valueToken).toBeDefined();
    expect(valueToken?.scopes).toContain(ATTR_VALUE);
  });

  test('[list] with [*] items: marker is keyword.control.list.post', () => {
    const lines = tokenize('[list]\n[*] first\n[*] second\n[/list]');
    expect(lines).toHaveLength(4);
    const marker = tokenWithText(lines[1], '*');
    expect(marker?.scopes).toContain(LIST_MARKER);
    expect(scopesAt(lines[1], 0)).toContain(TAG_OPEN); // [ of [*]
    expect(scopesAt(lines[1], 2)).toContain(TAG_CLOSE); // ] of [*]
    expect(tokenWithText(lines[2], '*')?.scopes).toContain(LIST_MARKER);
  });

  test('[list=1] scopes the ordered marker value as an attribute value', () => {
    const [lt] = tokenize('[list=1]');
    expect(tokenWithText(lt, '1')?.scopes).toContain(ATTR_VALUE);
    expect(tokenWithText(lt, 'list')?.scopes).toContain(TAG_NAME);
  });

  test('[quote]…[/quote] tags are tag-scoped', () => {
    const [lt] = tokenize('[quote]wise words[/quote]');
    expect(tokenWithText(lt, 'quote')?.scopes).toContain(TAG_NAME);
    expect(tokenWithText(lt, 'wise words')?.scopes).not.toContain(TAG_NAME);
  });

  test('[image]https://…[/image] image URL content is not tag-scoped', () => {
    const [lt] = tokenize('[image]https://example.com/pic.png[/image]');
    expect(tokenWithText(lt, 'image')?.scopes).toContain(TAG_NAME);
    const url = tokenWithText(lt, 'https://example.com/pic.png');
    expect(url).toBeDefined();
    expect(url?.scopes).not.toContain(TAG_NAME);
    expect(url?.scopes).not.toContain(ATTR_VALUE); // not an attribute; it is element content
  });

  test('[pine] block: inner content is raw, inner tags are NOT tag-scoped', () => {
    const lines = tokenize('[pine]\n[b]not bold[/b]\n&amp;\n[/pine]');
    expect(lines).toHaveLength(4);
    // opening [pine] line carries the embedded-block scope
    expect(scopesAt(lines[0], 0)).toContain(EMBEDDED);
    expect(scopesAt(lines[0], 1)).toContain(TAG_NAME);
    // raw content lines carry string.unquoted.raw.post and nothing tag-like
    for (const idx of [1, 2]) {
      for (const token of lines[idx].tokens) {
        expect(token.scopes).toContain(RAW_CONTENT);
        expect(token.scopes).not.toContain(TAG_NAME);
        expect(token.scopes).not.toContain(ENTITY);
      }
    }
    // closing line leaves the raw scope
    expect(scopesAt(lines[3], 0)).toContain(TAG_OPEN);
    expect(scopesAt(lines[3], 1)).toContain(TAG_OPEN); // "/"
    expect(scopesAt(lines[3], 2)).toContain(TAG_NAME);
  });

  test('unterminated [pine] block runs to end of file as raw', () => {
    const lines = tokenize('[pine]\n[b]still raw');
    expect(lines[1].tokens.some((t) => t.scopes.includes(TAG_NAME))).toBe(false);
    expect(lines[1].tokens.every((t) => t.scopes.includes(RAW_CONTENT) || t.scopes.length <= 1)).toBe(true);
  });

  test('named, decimal and hex entities are scoped', () => {
    const [lt] = tokenize('&amp; &#65; &#x41;');
    expect(tokenWithText(lt, '&amp;')?.scopes).toContain(ENTITY);
    expect(tokenWithText(lt, '&#65;')?.scopes).toContain(ENTITY);
    expect(tokenWithText(lt, '&#x41;')?.scopes).toContain(ENTITY);
  });

  test('entity-ish &bogus; is scoped as an entity (grammar does not validate names)', () => {
    const [lt] = tokenize('&bogus;');
    expect(tokenWithText(lt, '&bogus;')?.scopes).toContain(ENTITY);
  });

  test('tag names are case-insensitive', () => {
    for (const source of ['[B]x[/B]', '[URL=https://a.test]y[/URL]', '[LIST]\n[*] i\n[/LIST]']) {
      const lines = tokenize(source);
      const names = lines.flatMap((l) =>
        l.tokens.filter((t) => t.scopes.includes(TAG_NAME)).map((t) => l.line.slice(t.startIndex, t.endIndex).toLowerCase()),
      );
      expect(names.length).toBeGreaterThan(0);
    }
    const [pineOpen] = tokenize('[PINE]\nraw\n[/PINE]');
    expect(scopesAt(pineOpen, 0)).toContain(EMBEDDED);
  });

  test('nested formatting inside [b] keeps both tags scoped', () => {
    const [lt] = tokenize('[b]bold [i]and italic[/i][/b]');
    const names = lt.tokens.filter((t) => t.scopes.includes(TAG_NAME)).map((t) => lt.line.slice(t.startIndex, t.endIndex));
    expect(names).toEqual(['b', 'i', 'i', 'b']);
  });

  test('unterminated tag line yields no tag scopes', () => {
    const [lt] = tokenize('[b bold without closing bracket');
    expect(lt.tokens.some((t) => t.scopes.includes(TAG_NAME))).toBe(false);
    expect(lt.tokens.some((t) => t.scopes.includes(TAG_OPEN))).toBe(false);
  });

  test('unknown tag [bogus] is not tag-scoped', () => {
    const [lt] = tokenize('[bogus]x[/bogus]');
    expect(lt.tokens.some((t) => t.scopes.includes(TAG_NAME))).toBe(false);
  });

  test('[img] is not a tag in this dialect (it is [image])', () => {
    const [lt] = tokenize('[img]x[/img]');
    expect(lt.tokens.some((t) => t.scopes.includes(TAG_NAME))).toBe(false);
  });

  test('stray [/pine] outside a block still scopes as a close tag', () => {
    const [lt] = tokenize('text [/pine] more');
    expect(tokenWithText(lt, 'pine')?.scopes).toContain(TAG_NAME);
  });

  test('every line tokens tile the line exactly', () => {
    const sample = [
      '[b]bold[/b] and [url=https://a.test]label[/url] &amp;',
      '[list]',
      '[*] item one',
      '[/list]',
      '[pine]',
      'const x = [b]not a tag[/b];',
      '[/pine]',
      'trailing [unterminated',
    ].join('\n');
    for (const lt of tokenize(sample)) {
      let cursor = 0;
      for (const token of lt.tokens) {
        expect(token.startIndex).toBe(cursor);
        cursor = clampedEnd(lt, token);
      }
      expect(cursor).toBe(lt.line.length);
    }
  });
});
