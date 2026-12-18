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
 * BBCode parser for the AXIS post preview (spec §2).
 *
 * Pure, host-side, no `vscode` imports. Lenient by design: unmatched inline
 * tags are literal text, block tags may auto-close at end of input, and every
 * suspicious construct produces a `PreviewWarning` instead of throwing.
 * Nothing in this file injects markup — the renderer escapes everything.
 */

import { sanitizeHttpsUrl, MAX_URL_LENGTH } from './url';

/** Spec §2.13 */
export type PreviewWarningCode =
  | 'unknown-tag'
  | 'unclosed-tag'
  | 'mismatched-close'
  | 'orphan-close'
  | 'invalid-list-value'
  | 'invalid-url'
  | 'invalid-image-url'
  | 'empty-image'
  | 'empty-link-label'
  | 'url-too-long'
  | 'nested-list'
  | 'nested-quote'
  | 'nested-inline'
  | 'list-preamble'
  | 'list-empty-item'
  | 'list-marker-outside'
  | 'list-no-items'
  | 'nesting-limit'
  | 'tag-limit'
  | 'truncated'
  | 'tag-case';

export interface PreviewWarning {
  code: PreviewWarningCode;
  message: string;
  /** 1-based line. */
  line: number;
  /** 1-based column. */
  column: number;
}

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'br' }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 's'; children: InlineNode[] }
  | { type: 'url'; href: string | null; children: InlineNode[] }
  | { type: 'symbol'; text: string };

export type BlockNode =
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] }
  | { type: 'quote'; children: BlockNode[] }
  | { type: 'pine'; content: string }
  | { type: 'image'; url: string; href: string };

export interface ParseResult {
  blocks: BlockNode[];
  warnings: PreviewWarning[];
}

/** Hard input cap: 256 KiB of UTF-8 (spec §2.10). */
export const MAX_INPUT_BYTES = 256 * 1024;
/** Per-`[pine]` content cap: 64 KiB (spec §2.6). */
export const MAX_PINE_BYTES = 64 * 1024;
/** Maximum nesting depth for quotes and inline elements (spec §2.10). */
export const MAX_DEPTH = 32;
/** Maximum recognized tag count per document (spec §2.10). */
export const MAX_TAGS = 10_000;

const BLOCK_TAGS = new Set(['pine', 'list', 'quote', 'image']);
const INLINE_TAGS = new Set(['b', 'i', 's', 'url']);
const KNOWN_TAGS = new Set([...BLOCK_TAGS, ...INLINE_TAGS]);

interface Token {
  kind: 'text' | 'open' | 'close' | 'marker';
  /** Lowercased tag name for open/close tokens. */
  name: string;
  /** Raw attribute value for `[tag=value]` opens (trimmed), else undefined. */
  value?: string;
  /** Original raw source slice, e.g. `[URL=x]`. */
  raw: string;
  /** Absolute offset of the token start in the normalized source. */
  start: number;
  /** Absolute offset one past the token end. */
  end: number;
}

interface Ctx {
  lineStarts: number[];
  warnings: PreviewWarning[];
  tagBudget: number;
  tagLimitWarned: boolean;
}

/* ------------------------------------------------------------------ */
/* Source preparation                                                    */
/* ------------------------------------------------------------------ */

/**
 * Strip C0/C1 controls (except \n and \t); normalize CRLF/CR to LF.
 * Also strips bidi/format controls (ALM, LRM/RLM, LRE/RLE/PDF/LRO/RLO,
 * LRI/RLI/FSI/PDI) so rendered output cannot reorder glyphs to spoof what the
 * reader sees (Trojan Source). U+FEFF (BOM / zero-width no-break space) is
 * stripped as well: it is invisible, carries no BBCode meaning, and can hide
 * content at line starts. Literal \u2028/\u2029 are left alone (they are line
 * separators, not directionality controls), as are other format chars outside
 * the listed ranges — keep this list explicit.
 */
export function normalizeSource(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 0x0d) {
      if (input.charCodeAt(i + 1) === 0x0a) i++;
      out += '\n';
      continue;
    }
    if (code === 0x7f || (code < 0x20 && code !== 0x0a && code !== 0x09)) continue;
    if (code >= 0x80 && code <= 0x9f) continue;
    // Bidi embedding/override/isolate controls and marks (Trojan Source).
    if (code === 0x061c || code === 0x200e || code === 0x200f) continue;
    if (code >= 0x202a && code <= 0x202e) continue;
    if (code >= 0x2066 && code <= 0x2069) continue;
    // Byte order mark / zero-width no-break space: invisible, no meaning here.
    if (code === 0xfeff) continue;
    out += input[i];
  }
  return out;
}

/** Truncate to at most `maxBytes` of UTF-8, never splitting a code point. */
export function truncateUtf8(
  input: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  let bytes = 0;
  let cut = -1;
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i) as number;
    const width = input.charCodeAt(i) >= 0xd800 && input.charCodeAt(i) <= 0xdbff ? 2 : 1;
    const utf8 = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + utf8 > maxBytes) {
      cut = i;
      break;
    }
    bytes += utf8;
    i += width;
  }
  if (cut === -1) return { text: input, truncated: false };
  return { text: input.slice(0, cut), truncated: true };
}

function computeLineStarts(src: string): number[] {
  const starts = [0];
  for (let i = 0; i < src.length; i++) {
    if (src.charCodeAt(i) === 0x0a) starts.push(i + 1);
  }
  return starts;
}

function locate(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - lineStarts[lo] + 1 };
}

function warn(ctx: Ctx, code: PreviewWarningCode, message: string, offset: number): void {
  const { line, column } = locate(ctx.lineStarts, offset);
  ctx.warnings.push({ code, message, line, column });
}

/* ------------------------------------------------------------------ */
/* Tokenizer                                                            */
/* ------------------------------------------------------------------ */

interface MatchedTag {
  kind: 'open' | 'close' | 'marker';
  name: string;
  value?: string;
  raw: string;
  end: number;
  tagCase: boolean;
}

function matchTagAt(src: string, i: number): MatchedTag | null {
  if (src.startsWith('[*]', i)) {
    return { kind: 'marker', name: '*', raw: '[*]', end: i + 3, tagCase: false };
  }
  const nl = src.indexOf('\n', i);
  const limit = nl === -1 ? src.length : nl;
  const closeBracket = src.indexOf(']', i);
  if (closeBracket === -1 || closeBracket > limit) return null;
  const raw = src.slice(i, closeBracket + 1);
  const m = /^\[(\/)?([A-Za-z][A-Za-z0-9]*)(?:=([^\]\n]*))?\s*\]$/.exec(raw);
  if (!m) return null;
  const rawName = m[2];
  const name = rawName.toLowerCase();
  const value = m[3] !== undefined ? m[3].trim() : undefined;
  return {
    kind: m[1] ? 'close' : 'open',
    name,
    value,
    raw,
    end: closeBracket + 1,
    tagCase: rawName !== name,
  };
}

/** A `[` that begins something tag-like but never closes on this line. */
function isUnterminatedTagAt(src: string, i: number): boolean {
  if (!/^\[[A-Za-z0-9*/*]/.test(src.slice(i, i + 3)) && !/^\[\//.test(src.slice(i, i + 2))) {
    return false;
  }
  const nl = src.indexOf('\n', i);
  const line = src.slice(i, nl === -1 ? src.length : nl);
  return !line.includes(']');
}

function textToken(raw: string, start: number, end: number): Token {
  return { kind: 'text', name: '', raw, start, end };
}

function tokenize(ctx: Ctx, src: string, base: number, quiet = false): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let textStart = 0;
  const flushText = (end: number) => {
    if (end > textStart) tokens.push(textToken(src.slice(textStart, end), base + textStart, base + end));
  };
  while (i < src.length) {
    if (src.charCodeAt(i) !== 0x5b /* [ */) {
      i++;
      continue;
    }
    const tag = matchTagAt(src, i);
    if (tag) {
      if (ctx.tagBudget <= 0) {
        if (!ctx.tagLimitWarned && !quiet) {
          ctx.tagLimitWarned = true;
          warn(ctx, 'tag-limit', `More than ${MAX_TAGS} tags; the rest is rendered as text`, base + i);
        }
        flushText(i);
        tokens.push(textToken(src.slice(i), base + i, base + src.length));
        i = src.length;
        textStart = i;
        continue;
      }
      ctx.tagBudget -= 1;
      flushText(i);
      if (tag.tagCase && !quiet) {
        warn(ctx, 'tag-case', `Tag [${tag.kind === 'close' ? '/' : ''}${tag.name}] should be lowercase`, base + i);
      }
      tokens.push({
        kind: tag.kind,
        name: tag.name,
        value: tag.value,
        raw: tag.raw,
        start: base + i,
        end: base + tag.end,
      });
      if (tag.kind === 'open' && tag.name === 'pine') {
        // `[pine]` content is raw: skip to its closing tag without tokenizing,
        // warning on, or budget-counting anything inside.
        const rest = src.slice(tag.end);
        const closeAt = rest.toLowerCase().indexOf('[/pine]');
        if (closeAt >= 0) {
          const closeStart = tag.end + closeAt;
          const closeEnd = closeStart + '[/pine]'.length;
          tokens.push({
            kind: 'close',
            name: 'pine',
            raw: src.slice(closeStart, closeEnd),
            start: base + closeStart,
            end: base + closeEnd,
          });
          i = closeEnd;
          textStart = i;
        } else {
          i = src.length;
          textStart = i;
        }
        continue;
      }
      i = tag.end;
      textStart = i;
      continue;
    }
    if (isUnterminatedTagAt(src, i)) {
      flushText(i);
      const nl = src.indexOf('\n', i);
      const end = nl === -1 ? src.length : nl;
      tokens.push(textToken(src.slice(i, end), base + i, base + end));
      if (!quiet) warn(ctx, 'unclosed-tag', 'Tag is missing its closing "]"', base + i);
      i = end;
      textStart = i;
      continue;
    }
    i++;
  }
  flushText(src.length);
  return tokens;
}

/** Split a text token into paragraph-run pieces at blank lines. */
type Piece = { break: true } | { break: false; text: string; offset: number };

function splitParagraphPieces(text: string): Piece[] {
  const pieces: Piece[] = [];
  const lines = text.split('\n');
  const multiLine = lines.length > 1;
  let buffer = '';
  let bufferStart = 0;
  let offset = 0;
  for (const line of lines) {
    if (multiLine && /^[ \t]*$/.test(line)) {
      if (buffer) {
        pieces.push({ break: false, text: buffer, offset: bufferStart });
        buffer = '';
      }
      pieces.push({ break: true });
    } else {
      if (buffer) buffer += `\n${line}`;
      else {
        buffer = line;
        bufferStart = offset;
      }
    }
    offset += line.length + 1;
  }
  if (buffer) pieces.push({ break: false, text: buffer, offset: bufferStart });
  return pieces;
}

/** Find index of the token matching `close <name>` at the same nesting depth. */
function findMatchingClose(tokens: Token[], openIndex: number, name: string): number {
  let depth = 0;
  for (let j = openIndex + 1; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.kind === 'open' && t.name === name) depth++;
    else if (t.kind === 'close' && t.name === name) {
      if (depth === 0) return j;
      depth--;
    }
  }
  return -1;
}

/* ------------------------------------------------------------------ */
/* Inline parsing                                                      */
/* ------------------------------------------------------------------ */

interface InlineOptions {
  /** Recognize $SYMBOL tokens. */
  symbols: boolean;
  /** Parsing a [url=…] label: nested tags become literal text + warning. */
  label: boolean;
}

interface InlineResult {
  nodes: InlineNode[];
  /** Index after the closing token, or tokens.length when unclosed. */
  next: number;
  closedBy: string | null;
}

const SYMBOL_RE = /\$[A-Za-z][A-Za-z0-9_]*(?::[A-Za-z][A-Za-z0-9_]*)?/g;

function pushSymbolSplitText(nodes: InlineNode[], text: string, symbols: boolean): void {
  if (!symbols) {
    if (text) nodes.push({ type: 'text', text });
    return;
  }
  SYMBOL_RE.lastIndex = 0;
  let last = 0;
  for (;;) {
    const m = SYMBOL_RE.exec(text);
    if (m === null) break;
    if (m.index > last) nodes.push({ type: 'text', text: text.slice(last, m.index) });
    nodes.push({ type: 'symbol', text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) });
}

/** Split raw text into text/br/symbol nodes (single newlines become <br>). */
function pushTextWithBreaks(nodes: InlineNode[], raw: string, symbols: boolean): void {
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) nodes.push({ type: 'br' });
    pushSymbolSplitText(nodes, lines[i], symbols);
  }
}

function trimInlineNodes(nodes: InlineNode[]): InlineNode[] {
  const out = [...nodes];
  const isWsText = (n: InlineNode | undefined): boolean =>
    n !== undefined && n.type === 'text' && n.text.trim() === '';
  while (out.length > 0 && (isWsText(out[0]) || out[0].type === 'br')) out.shift();
  while (out.length > 0 && (isWsText(out[out.length - 1]) || out[out.length - 1].type === 'br')) out.pop();
  const first = out[0];
  if (first && first.type === 'text') {
    const t = first.text.replace(/^[ \t\n]+/, '');
    if (t.length === 0) out.shift();
    else out[0] = { type: 'text', text: t };
  }
  const last = out[out.length - 1];
  if (last && last.type === 'text') {
    const t = last.text.replace(/[ \t\n]+$/, '');
    if (t.length === 0) out.pop();
    else out[out.length - 1] = { type: 'text', text: t };
  }
  return out;
}

function parseInlineTokens(
  ctx: Ctx,
  tokens: Token[],
  depth: number,
  until: string[],
  opts: InlineOptions,
): InlineResult {
  const nodes: InlineNode[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];

    if (t.kind === 'text') {
      pushTextWithBreaks(nodes, t.raw, opts.symbols);
      i++;
      continue;
    }

    if (t.kind === 'marker') {
      warn(ctx, 'list-marker-outside', '[*] is only valid inside a [list] block', t.start);
      nodes.push({ type: 'text', text: t.raw });
      i++;
      continue;
    }

    if (t.kind === 'close') {
      if (until.includes(t.name)) return { nodes, next: i + 1, closedBy: t.name };
      if (opts.label) {
        warn(ctx, 'nested-inline', `Tag ${t.raw} is not allowed inside a [url=…] label`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      if (depth === 0) warn(ctx, 'orphan-close', `Closing tag ${t.raw} has no matching open tag`, t.start);
      else warn(ctx, 'mismatched-close', `Closing tag ${t.raw} does not match the open tag`, t.start);
      nodes.push({ type: 'text', text: t.raw });
      i++;
      continue;
    }

    // open tag
    const name = t.name;
    if (opts.label) {
      // Inside a [url=…] label: no nested markup at all (spec §2.7).
      if (KNOWN_TAGS.has(name)) {
        warn(ctx, 'nested-inline', `Tag ${t.raw} is not allowed inside a [url=…] label`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      warn(ctx, 'unknown-tag', `Unknown tag ${t.raw}`, t.start);
      nodes.push({ type: 'text', text: t.raw });
      i++;
      continue;
    }

    if (name === 'url') {
      if (t.value === undefined) {
        warn(ctx, 'unknown-tag', '[url] without =URL is not supported; use [url=https://…]label[/url]', t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      if (depth >= MAX_DEPTH) {
        warn(ctx, 'nesting-limit', `Nesting deeper than ${MAX_DEPTH}`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      const res = parseInlineTokens(ctx, tokens.slice(i + 1), depth + 1, ['url'], {
        symbols: false,
        label: true,
      });
      const rawValue = (t.value ?? '').trim();
      const label = trimInlineNodes(res.nodes);
      if (!res.closedBy) {
        warn(ctx, 'unclosed-tag', '[url] is missing its closing [/url]', t.start);
        nodes.push({ type: 'text', text: t.raw });
        nodes.push(...res.nodes);
        i += 1 + res.next;
        continue;
      }
      let href: string | null = null;
      if (rawValue.length === 0) {
        warn(ctx, 'invalid-url', '[url=] has no URL', t.start);
      } else if (rawValue.length > MAX_URL_LENGTH) {
        warn(ctx, 'url-too-long', `URL exceeds ${MAX_URL_LENGTH} characters`, t.start);
      } else {
        const checked = sanitizeHttpsUrl(rawValue);
        if (checked.ok) href = checked.href;
        else warn(ctx, 'invalid-url', 'URL is not a valid https: URL', t.start);
      }
      let labelNodes = label;
      if (labelNodes.length === 0) {
        warn(ctx, 'empty-link-label', 'Link label is empty; using the URL as the label', t.start);
        labelNodes = [{ type: 'text', text: rawValue }];
      }
      nodes.push({ type: 'url', href, children: labelNodes });
      i += 1 + res.next;
      continue;
    }

    if (name === 'b' || name === 'i' || name === 's') {
      if (t.value !== undefined) {
        warn(ctx, 'unknown-tag', `[${name}=…] is not supported`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      if (depth >= MAX_DEPTH) {
        warn(ctx, 'nesting-limit', `Nesting deeper than ${MAX_DEPTH}`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        i++;
        continue;
      }
      const res = parseInlineTokens(ctx, tokens.slice(i + 1), depth + 1, [name], opts);
      if (res.closedBy === name) {
        const children = trimInlineNodes(res.nodes);
        if (children.length > 0) {
          const type = name === 'b' ? 'strong' : name === 'i' ? 'em' : 's';
          nodes.push({ type, children } as InlineNode);
        }
        // empty pair renders nothing (spec §2.10)
      } else {
        warn(ctx, 'unclosed-tag', `[${name}] is missing its closing [/${name}]`, t.start);
        nodes.push({ type: 'text', text: t.raw });
        nodes.push(...res.nodes);
      }
      i += 1 + res.next;
      continue;
    }

    // Anything else (block tags that escaped interception, unknown tags) is literal.
    if (!KNOWN_TAGS.has(name)) {
      warn(ctx, 'unknown-tag', `Unknown tag ${t.raw}`, t.start);
    } else {
      warn(ctx, 'unknown-tag', `Tag ${t.raw} is not allowed here`, t.start);
    }
    nodes.push({ type: 'text', text: t.raw });
    i++;
  }
  return { nodes, next: i, closedBy: null };
}

/* ------------------------------------------------------------------ */
/* Block parsing                                                       */
/* ------------------------------------------------------------------ */

function literalParagraph(text: string): BlockNode {
  return { type: 'paragraph', children: [{ type: 'text', text }] };
}

function parseInlineString(
  ctx: Ctx,
  text: string,
  base: number,
  until: string[],
): { nodes: InlineNode[]; closedBy: string | null } {
  // Top-level tokenization already emitted tag warnings; nested parsing must
  // not duplicate them or consume the outer tag budget.
  const quietCtx: Ctx = { ...ctx, tagBudget: MAX_TAGS, tagLimitWarned: true };
  const tokens = tokenize(quietCtx, text, base, true);
  const result = parseInlineTokens(ctx, tokens, 0, until, { symbols: until.length === 0, label: false });
  return { nodes: result.nodes, closedBy: result.closedBy };
}

function makePine(ctx: Ctx, openTok: Token, inner: string, closeTok: Token | undefined): BlockNode {
  if (!closeTok) {
    warn(ctx, 'unclosed-tag', '[pine] is missing its closing [/pine]', openTok.start);
  }
  const { text, truncated } = truncateUtf8(inner, MAX_PINE_BYTES);
  if (truncated) {
    warn(ctx, 'truncated', `[pine] content exceeds ${MAX_PINE_BYTES} bytes and was truncated`, openTok.start);
  }
  return { type: 'pine', content: text };
}

function makeImage(
  ctx: Ctx,
  openTok: Token,
  inner: string,
  closeTok: Token | undefined,
): BlockNode {
  const raw = inner.trim();
  const rawSource = openTok.raw + inner + (closeTok ? closeTok.raw : '');
  if (!closeTok) warn(ctx, 'unclosed-tag', '[image] is missing its closing [/image]', openTok.start);
  if (raw.length === 0) {
    warn(ctx, 'empty-image', '[image] has no URL', openTok.start);
    return literalParagraph(rawSource);
  }
  if (raw.length > MAX_URL_LENGTH) {
    warn(ctx, 'url-too-long', `Image URL exceeds ${MAX_URL_LENGTH} characters`, openTok.start);
    return literalParagraph(rawSource);
  }
  // raw.length <= MAX_URL_LENGTH is guaranteed above, so sanitizeHttpsUrl
  // can only fail here for an 'invalid' reason.
  const checked = sanitizeHttpsUrl(raw);
  if (!checked.ok) {
    warn(ctx, 'invalid-image-url', '[image] URL is not a valid https: URL', openTok.start);
    return literalParagraph(rawSource);
  }
  return { type: 'image', url: raw, href: checked.href };
}

function makeQuote(
  ctx: Ctx,
  openTok: Token,
  inner: string,
  innerBase: number,
  closeTok: Token | undefined,
  quoteDepth: number,
): BlockNode[] {
  if (quoteDepth + 1 > MAX_DEPTH) {
    warn(ctx, 'nesting-limit', `Nesting deeper than ${MAX_DEPTH}`, openTok.start);
    return [literalParagraph(openTok.raw)];
  }
  if (!closeTok) {
    warn(ctx, 'unclosed-tag', '[quote] is missing its closing [/quote]', openTok.start);
  }
  const children = parseFragment(ctx, inner, innerBase, quoteDepth + 1, true);
  if (quoteDepth >= 1) {
    warn(ctx, 'nested-quote', 'Nested [quote] is flattened into the outer quote', openTok.start);
    return children;
  }
  return [{ type: 'quote', children }];
}

/**
 * Remove nested list wrappers outside `[pine]` raw blocks. A `[list]` written
 * inside a pine script is literal code, not a nested BBCode list.
 */
function stripNestedListTags(content: string): { content: string; nestedCount: number } {
  let nestedCount = 0;
  const stripped = content.replace(
    /\[pine\][\s\S]*?(?:\[\/pine\]|$)|\[\/?list[^\]]*\]/gi,
    (match) => {
      if (/^\[pine\]/i.test(match)) return match;
      nestedCount += 1;
      return /^\[\/?list(?:=\s*1|=[A-Za-z*])?\s*\]$/i.test(match) ? '' : match;
    },
  );
  return { content: stripped, nestedCount };
}

function makeList(
  ctx: Ctx,
  openTok: Token,
  inner: string,
  innerBase: number,
  closeTok: Token | undefined,
  ordered: boolean,
): BlockNode[] {
  if (!closeTok) {
    warn(ctx, 'unclosed-tag', '[list] is missing its closing [/list]', openTok.start);
  }
  const stripped = stripNestedListTags(inner);
  let content = inner;
  if (stripped.nestedCount > 0) {
    warn(ctx, 'nested-list', 'Nested [list] is flattened into the outer list', openTok.start);
    content = stripped.content;
  }

  // Split into lines, tracking absolute offsets for warnings.
  const lines = content.split('\n');
  let offset = innerBase;
  const preamble: string[] = [];
  let current: { text: string; offset: number }[] | null = null;
  const rawItems: { text: string; offset: number }[] = [];
  for (const line of lines) {
    const lineOffset = offset;
    offset += line.length + 1;
    const m = /^\s*\[\*\]\s?/.exec(line);
    if (m) {
      if (current !== null) rawItems.push(joinItem(current));
      current = [{ text: line.slice(m[0].length), offset: lineOffset + m[0].length }];
      continue;
    }
    if (current !== null) current.push({ text: line, offset: lineOffset });
    else preamble.push(line);
  }
  if (current !== null) rawItems.push(joinItem(current));

  const blocks: BlockNode[] = [];
  const preambleText = preamble.join('\n').trim();
  if (preambleText) {
    warn(ctx, 'list-preamble', 'Text before the first [*] in a [list]; rendered as a paragraph', openTok.start);
    const { nodes } = parseInlineString(ctx, preambleText, innerBase, []);
    const trimmed = trimInlineNodes(nodes);
    if (trimmed.length > 0) blocks.push({ type: 'paragraph', children: trimmed });
  }

  const items: InlineNode[][] = [];
  for (const item of rawItems) {
    const itemOffset = item.offset;
    const { nodes } = parseInlineString(ctx, item.text, itemOffset, []);
    const trimmed = trimInlineNodes(nodes);
    if (trimmed.length === 0) {
      warn(ctx, 'list-empty-item', 'Empty [*] item dropped', itemOffset);
      continue;
    }
    items.push(trimmed);
  }

  if (items.length === 0) {
    warn(ctx, 'list-no-items', '[list] has no [*] items; rendering content as a paragraph', openTok.start);
    return blocks;
  }

  blocks.push({ type: 'list', ordered, items });
  return blocks;
}

function joinItem(parts: { text: string; offset: number }[]): { text: string; offset: number } {
  let text = '';
  const offset = parts.length > 0 ? parts[0].offset : 0;
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) text += '\n';
    text += parts[i].text;
  }
  return { text, offset };
}

function parseFragment(
  ctx: Ctx,
  src: string,
  base: number,
  quoteDepth: number,
  quietTokenize = false,
): BlockNode[] {
  const tokenCtx: Ctx = quietTokenize
    ? { ...ctx, tagBudget: MAX_TAGS, tagLimitWarned: true }
    : ctx;
  const tokens = tokenize(tokenCtx, src, base, quietTokenize);
  const blocks: BlockNode[] = [];
  let para: Token[] = [];

  const flushPara = () => {
    if (para.length === 0) return;
    const buf = para;
    para = [];
    const result = parseInlineTokens(ctx, buf, 0, [], { symbols: true, label: false });
    const trimmed = trimInlineNodes(result.nodes);
    if (trimmed.length > 0) blocks.push({ type: 'paragraph', children: trimmed });
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    if (t.kind === 'text') {
      for (const piece of splitParagraphPieces(t.raw)) {
        if ('break' in piece && piece.break) {
          flushPara();
          continue;
        }
        const p = piece as { break: false; text: string; offset: number };
        para.push({
          kind: 'text',
          name: '',
          raw: p.text,
          start: t.start + p.offset,
          end: t.start + p.offset + p.text.length,
        });
      }
      continue;
    }

    if (t.kind === 'open' && BLOCK_TAGS.has(t.name)) {
      // Block tags with an attribute are not the verified forms.
      if (t.name === 'list') {
        if (t.value !== undefined && t.value !== '1') {
          warn(ctx, 'invalid-list-value', `[list=${t.value}] is not supported; only [list] and [list=1]`, t.start);
          flushPara();
          blocks.push(literalParagraph(t.raw));
          continue;
        }
      } else if (t.value !== undefined) {
        warn(ctx, 'unknown-tag', `[${t.name}=${t.value}] is not supported`, t.start);
        flushPara();
        blocks.push(literalParagraph(t.raw));
        continue;
      }
      flushPara();
      const localStart = t.end - base;
      const closeIdx = findMatchingClose(tokens, i, t.name);
      const closeTok = closeIdx === -1 ? undefined : tokens[closeIdx];
      const innerEnd = closeTok ? closeTok.start - base : src.length;
      const inner = src.slice(localStart, innerEnd);
      const innerBase = t.end;
      if (t.name === 'pine') {
        blocks.push(makePine(ctx, t, inner, closeTok));
      } else if (t.name === 'image') {
        blocks.push(makeImage(ctx, t, inner, closeTok));
      } else if (t.name === 'quote') {
        blocks.push(...makeQuote(ctx, t, inner, innerBase, closeTok, quoteDepth));
      } else {
        blocks.push(...makeList(ctx, t, inner, innerBase, closeTok, t.value === '1'));
      }
      i = closeTok ? closeIdx : tokens.length;
      continue;
    }

    if (t.kind === 'close' && BLOCK_TAGS.has(t.name)) {
      // A block close tag with no open block: fall through to inline (orphan-close).
      para.push(t);
      continue;
    }

    // Inline tokens (and stray closes) accumulate into the paragraph.
    para.push(t);
  }

  flushPara();
  return blocks;
}

/**
 * Parse BBCode source into an AST plus warnings. Never throws.
 * Input is truncated to {@link MAX_INPUT_BYTES} UTF-8 bytes.
 */
export function parseBbcode(source: string): ParseResult {
  const warnings: PreviewWarning[] = [];
  const input = typeof source === 'string' ? source : '';
  const normalized = normalizeSource(input);
  const { text, truncated } = truncateUtf8(normalized, MAX_INPUT_BYTES);
  if (truncated) {
    warnings.push({
      code: 'truncated',
      message: `Input exceeded ${MAX_INPUT_BYTES} bytes and was truncated`,
      line: 1,
      column: 1,
    });
  }
  const lineStarts = computeLineStarts(text);
  const ctx: Ctx = { lineStarts, warnings, tagBudget: MAX_TAGS, tagLimitWarned: false };
  const blocks = parseFragment(ctx, text, 0, 0);
  return { blocks, warnings };
}
