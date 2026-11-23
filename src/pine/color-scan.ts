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
 * Scan a Pine script for color literals and convert between write-as forms.
 *
 * Named colors resolve through the IDE catalog in `./colors` (Pine v6 /
 * pyne hex, e.g. `color.red` is `#F23645`). This is the same shape as the
 * AXIS PWA scanner; it does not use the PWA CSS-classic name table.
 *
 * Pure: no VS Code, no DOM.
 */

import {
  PINE_NAMED_COLORS,
  alphaToTransp,
  clampByte,
  clampTransp,
  rgbaFromChannels,
  toCssRgba,
  toHex6,
  toHex8,
  toPineNew,
  toPineRgb,
  transpToAlpha,
  type RgbaColor,
} from './colors';

/** Language id contributed by hoox-sh.pyne. Keep equal to `PINE_LANGUAGE_ID`. */
export const PINE_COLORS_LANGUAGE_ID = 'pinescript';

/** How a color literal was written in source. `color.rgba` is not scanned. */
export type PineColorKind = 'hex' | 'named' | 'rgb' | 'new';

/** One color occurrence in source. */
export type PineColorHit = {
  from: number;
  to: number;
  /** 1-based line. */
  line: number;
  text: string;
  kind: PineColorKind;
  r: number;
  g: number;
  b: number;
  /** Pine transparency 0–100 (0 = opaque). */
  transp: number;
};

/** Write-as choice in the working-color editor. */
export type ColorOutStyle = 'hex' | 'rgb' | 'new' | 'named';

/** Every representation of one RGBA value. `named` is null when no IDE color matches. */
export type ColorFormats = {
  hex6: string;
  hex8: string;
  cssRgb: string;
  cssRgba: string;
  pineRgb: string;
  pineRgbTransp: string;
  pineNew: string;
  named: string | null;
  transp: number;
};

/** One unique color, deduped by r,g,b,transp. */
export type UniqueColorChip = {
  key: string;
  r: number;
  g: number;
  b: number;
  transp: number;
  label: string;
  shortLabel: string;
  count: number;
  first: PineColorHit;
};

export function colorKey(hit: { r: number; g: number; b: number; transp: number }): string {
  return `${hit.r},${hit.g},${hit.b},${hit.transp}`;
}

/**
 * Active editor counts when its language is Pine (`pinescript` or `pine`)
 * or the path ends in `.pine`. Other suffixes do not count unless the
 * language id is Pine — a `.pyne` buffer with a plaintext language is ignored.
 */
export function isPineColorsSource(languageId: string, path: string): boolean {
  if (languageId === PINE_COLORS_LANGUAGE_ID || languageId === 'pine') return true;
  return String(path ?? '').toLowerCase().endsWith('.pine');
}

/** Expand #rgb / #rgba / #rrggbb / #rrggbbaa. */
export function parseHexColor(raw: string): RgbaColor | null {
  const s = raw.trim();
  const m = s.match(/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (!m) return null;
  const h = m[1] ?? '';
  if (h.length === 3 || h.length === 4) {
    const r = Number.parseInt(h[0]! + h[0]!, 16);
    const g = Number.parseInt(h[1]! + h[1]!, 16);
    const b = Number.parseInt(h[2]! + h[2]!, 16);
    const a = h.length === 4 ? Number.parseInt(h[3]! + h[3]!, 16) : 255;
    return rgbaFromChannels(r, g, b, a);
  }
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) : 255;
  return rgbaFromChannels(r, g, b, a);
}

/** Resolve `red` or `color.red` through the IDE catalog. Null when unknown. */
export function parseNamedColor(name: string): RgbaColor | null {
  const leaf = name.replace(/^color\./i, '').toLowerCase().trim();
  const hex = PINE_NAMED_COLORS[leaf];
  if (!hex) return null;
  return parseHexColor(hex);
}

/**
 * Parse free-form color text: hex, `color.red`, `rgb()`, `rgba()`,
 * `color.rgb(...)`, `color.new(...)`.
 */
export function parseColorInput(raw: string): RgbaColor | null {
  const s = raw.trim();
  if (!s) return null;

  const hex = parseHexColor(s);
  if (hex) return hex;

  const named = parseNamedColor(s);
  if (named) return named;

  const mRgba = s.match(
    /^rgba?\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:\s*,\s*([+-]?\d+(?:\.\d+)?))?\s*\)$/i,
  );
  if (mRgba) {
    const r = Number(mRgba[1]);
    const g = Number(mRgba[2]);
    const b = Number(mRgba[3]);
    let a = 255;
    if (mRgba[4] != null) {
      const v = Number(mRgba[4]);
      a = v <= 1 ? clampByte(v * 255) : clampByte(v);
    }
    return rgbaFromChannels(r, g, b, a);
  }

  const mRgb = s.match(
    /^color\.rgb\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)(?:\s*,\s*([+-]?\d+(?:\.\d+)?))?\s*\)$/i,
  );
  if (mRgb) {
    const r = Number(mRgb[1]);
    const g = Number(mRgb[2]);
    const b = Number(mRgb[3]);
    const transp = mRgb[4] != null ? Number(mRgb[4]) : 0;
    return rgbaFromChannels(r, g, b, transpToAlpha(transp));
  }

  const mNew = s.match(/^color\.new\s*\(\s*(.+?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)$/i);
  if (mNew) {
    const base = parseColorInput((mNew[1] ?? '').trim());
    if (!base) return null;
    return rgbaFromChannels(base.r, base.g, base.b, transpToAlpha(Number(mNew[2])));
  }

  return null;
}

/** Build picker rows. Opaque exact IDE-catalog matches also report `color.<name>`. */
export function colorFormats(c: RgbaColor): ColorFormats {
  const transp = alphaToTransp(c.a);
  const hex6 = toHex6(c);
  let named: string | null = null;
  if (clampByte(c.a) >= 255) {
    for (const [name, hx] of Object.entries(PINE_NAMED_COLORS)) {
      if (hx.toUpperCase() === hex6) {
        named = `color.${name}`;
        break;
      }
    }
  }
  return {
    hex6,
    hex8: toHex8(c),
    cssRgb: `rgb(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)})`,
    cssRgba: toCssRgba(c),
    pineRgb: toPineRgb({ r: c.r, g: c.g, b: c.b, a: 255 }, false),
    pineRgbTransp: toPineRgb(rgbaFromChannels(c.r, c.g, c.b, c.a), true),
    pineNew: toPineNew(hex6, transp),
    named,
    transp,
  };
}

/** Replacement text for the working-color draft. Named falls back to hex. */
export function formatReplacement(
  r: number,
  g: number,
  b: number,
  transp: number,
  style: ColorOutStyle,
): string {
  const c = rgbaFromChannels(r, g, b, transpToAlpha(transp));
  const fmts = colorFormats(c);
  switch (style) {
    case 'named':
      return fmts.named || fmts.hex6;
    case 'rgb':
      return transp > 0 ? fmts.pineRgbTransp : fmts.pineRgb;
    case 'new':
      return transp > 0 ? fmts.pineNew : fmts.hex6;
    default:
      return transp > 0 ? fmts.pineNew : fmts.hex6;
  }
}

/** Map a scanned hit kind to a write-as style. */
export function styleFromColorKind(kind: PineColorKind): ColorOutStyle {
  if (kind === 'named') return 'named';
  if (kind === 'rgb') return 'rgb';
  if (kind === 'new') return 'new';
  return 'hex';
}

/** Chip caption. Transparent and long calls use hex plus `tN`. */
export function chipShortLabel(
  r: number,
  g: number,
  b: number,
  transp: number,
  sourceText?: string,
): string {
  const hex = toHex6({ r, g, b });
  if (transp > 0) return `${hex} t${clampTransp(transp)}`;
  const src = (sourceText || '').trim();
  if (src && src.length <= 16 && !src.includes('(')) return src;
  return hex;
}

/** Unique colors in first-seen order. `count` is the occurrence count. */
export function uniqueColorChips(hits: readonly PineColorHit[]): UniqueColorChip[] {
  const map = new Map<string, UniqueColorChip>();
  for (const hit of hits) {
    const key = colorKey(hit);
    const cur = map.get(key);
    if (cur) {
      const shorter = hit.text.length < cur.label.length;
      map.set(key, {
        ...cur,
        count: cur.count + 1,
        label: shorter ? hit.text : cur.label,
        shortLabel: shorter
          ? chipShortLabel(hit.r, hit.g, hit.b, hit.transp, hit.text)
          : cur.shortLabel,
      });
    } else {
      map.set(key, {
        key,
        r: hit.r,
        g: hit.g,
        b: hit.b,
        transp: hit.transp,
        label: hit.text,
        shortLabel: chipShortLabel(hit.r, hit.g, hit.b, hit.transp, hit.text),
        count: 1,
        first: hit,
      });
    }
  }
  return [...map.values()];
}

function lineAt(doc: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < doc.length; i++) {
    if (doc.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** Match balanced call args starting at the open paren. */
function readCallArgs(source: string, openParen: number): { end: number; inner: string } | null {
  if (source[openParen] !== '(') return null;
  let depth = 0;
  let inStr: string | null = null;
  for (let i = openParen; i < source.length; i++) {
    const c = source[i] ?? '';
    if (inStr) {
      if (c === '\\') {
        i += 1;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      continue;
    }
    if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) return { end: i + 1, inner: source.slice(openParen + 1, i) };
    }
  }
  return null;
}

/** 1 at indexes inside `//` or block comments. Strings are not skipped. */
function buildCommentMask(source: string): Uint8Array {
  const mask = new Uint8Array(source.length);
  let i = 0;
  let line = false;
  let block = false;
  while (i < source.length) {
    if (line) {
      mask[i] = 1;
      if (source[i] === '\n') line = false;
      i += 1;
      continue;
    }
    if (block) {
      mask[i] = 1;
      if (source[i] === '*' && source[i + 1] === '/') {
        mask[i + 1] = 1;
        block = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (source[i] === '/' && source[i + 1] === '/') {
      mask[i] = 1;
      mask[i + 1] = 1;
      line = true;
      i += 2;
      continue;
    }
    if (source[i] === '/' && source[i + 1] === '*') {
      mask[i] = 1;
      mask[i + 1] = 1;
      block = true;
      i += 2;
      continue;
    }
    i += 1;
  }
  return mask;
}

/**
 * Scan Pine source for hex, `color.<name>`, `color.rgb`, and `color.new`.
 * Skips `//` and block comments. Does not scan `color.rgba`.
 */
export function scanPineColors(source: string): PineColorHit[] {
  if (!source) return [];
  const hits: PineColorHit[] = [];
  const seen = new Set<string>();
  const commentMask = buildCommentMask(source);

  const push = (hit: PineColorHit) => {
    const key = `${hit.from}:${hit.to}`;
    if (seen.has(key)) return;
    if (commentMask[hit.from]) return;
    seen.add(key);
    hits.push(hit);
  };

  const hexRe = /#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
  for (const m of source.matchAll(hexRe)) {
    const index = m.index ?? -1;
    if (index < 0 || commentMask[index]) continue;
    const text = m[0] ?? '';
    const rgba = parseHexColor(text);
    if (!rgba) continue;
    push({
      from: index,
      to: index + text.length,
      line: lineAt(source, index),
      text,
      kind: 'hex',
      r: rgba.r,
      g: rgba.g,
      b: rgba.b,
      transp: alphaToTransp(rgba.a),
    });
  }

  const namedRe = new RegExp(
    `\\bcolor\\.(${Object.keys(PINE_NAMED_COLORS).join('|')})\\b`,
    'gi',
  );
  for (const m of source.matchAll(namedRe)) {
    const index = m.index ?? -1;
    if (index < 0 || commentMask[index]) continue;
    const text = m[0] ?? '';
    const rgba = parseNamedColor(text);
    if (!rgba) continue;
    push({
      from: index,
      to: index + text.length,
      line: lineAt(source, index),
      text,
      kind: 'named',
      r: rgba.r,
      g: rgba.g,
      b: rgba.b,
      transp: 0,
    });
  }

  const callRe = /\bcolor\.(rgb|new)\s*\(/gi;
  for (const m of source.matchAll(callRe)) {
    const index = m.index ?? -1;
    if (index < 0 || commentMask[index]) continue;
    const token = m[0] ?? '';
    const open = index + token.length - 1;
    const call = readCallArgs(source, open);
    if (!call) continue;
    const full = source.slice(index, call.end);
    const rgba = parseColorInput(full);
    if (!rgba) continue;
    const which = (m[1] ?? '').toLowerCase();
    push({
      from: index,
      to: call.end,
      line: lineAt(source, index),
      text: full,
      kind: which === 'new' ? 'new' : 'rgb',
      r: rgba.r,
      g: rgba.g,
      b: rgba.b,
      transp: alphaToTransp(rgba.a),
    });
  }

  hits.sort((a, b) => a.from - b.from || a.to - b.to);
  return hits;
}

/** Replace one hit range. */
export function replaceColorHit(
  doc: string,
  hit: Pick<PineColorHit, 'from' | 'to'>,
  replacement: string,
): string {
  return doc.slice(0, hit.from) + replacement + doc.slice(hit.to);
}

/** Replace many hits from the end so earlier offsets stay valid. */
export function replaceAllColorHits(
  doc: string,
  hits: readonly Pick<PineColorHit, 'from' | 'to'>[],
  replacement: string,
): string {
  const sorted = [...hits].sort((a, b) => b.from - a.from || b.to - a.to);
  let next = doc;
  for (const hit of sorted) next = replaceColorHit(next, hit, replacement);
  return next;
}

export type ColorEditSpan = { from: number; to: number; expected: string };

/**
 * Edits for one undo step. Drops a span that sits inside an earlier span so
 * the VS Code edit API does not reject overlapping ranges. Verifies each
 * kept span still matches `expected`.
 */
export function planColorEdits(
  doc: string,
  spans: readonly ColorEditSpan[],
  replacement: string,
): { ok: true; edits: { from: number; to: number; text: string }[] } | { ok: false; reason: string } {
  if (!spans.length) return { ok: false, reason: 'no hits' };
  const sorted = [...spans].sort((a, b) => a.from - b.from || b.to - a.to);
  const edits: { from: number; to: number; text: string }[] = [];
  let end = -1;
  for (const span of sorted) {
    if (span.from < end) continue;
    if (doc.slice(span.from, span.to) !== span.expected) return { ok: false, reason: 'stale' };
    edits.push({ from: span.from, to: span.to, text: replacement });
    end = Math.max(end, span.to);
  }
  if (!edits.length) return { ok: false, reason: 'no hits' };
  return { ok: true, edits };
}

/** Hits of one chip key, nearest to `from` first. */
export function hitsForKey(hits: readonly PineColorHit[], key: string): PineColorHit[] {
  return hits.filter((hit) => colorKey(hit) === key);
}

export type ColorPaneRequest =
  | {
      type: 'replace' | 'replaceAll';
      uri: string;
      key: string;
      from: number;
      to: number;
      expected: string;
      r: number;
      g: number;
      b: number;
      transp: number;
      style: ColorOutStyle;
    }
  | { type: 'jump'; uri: string; from: number; to: number; expected: string };

const STYLES: readonly ColorOutStyle[] = ['hex', 'rgb', 'new', 'named'];

function readInt(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

function readFinite(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

/** Parse a webview message. Returns null when the shape is not a color action. */
export function readColorPaneRequest(message: unknown): ColorPaneRequest | null {
  if (!message || typeof message !== 'object') return null;
  const raw = message as Record<string, unknown>;
  const type = raw.type;
  if (type !== 'replace' && type !== 'replaceAll' && type !== 'jump') return null;
  if (typeof raw.uri !== 'string' || raw.uri.length < 1 || raw.uri.length > 4096) return null;
  const from = readInt(raw.from, 0, 50_000_000);
  const to = readInt(raw.to, 0, 50_000_000);
  if (from === null || to === null || to < from || to - from > 10_000) return null;
  if (typeof raw.expected !== 'string' || raw.expected.length > 10_000) return null;
  if (type === 'jump') return { type, uri: raw.uri, from, to, expected: raw.expected };
  if (typeof raw.key !== 'string' || !/^\d+,\d+,\d+,\d+$/.test(raw.key)) return null;
  const r = readFinite(raw.r);
  const g = readFinite(raw.g);
  const b = readFinite(raw.b);
  const transp = readFinite(raw.transp);
  if (r === null || g === null || b === null || transp === null) return null;
  if (typeof raw.style !== 'string' || !STYLES.includes(raw.style as ColorOutStyle)) return null;
  return {
    type,
    uri: raw.uri,
    key: raw.key,
    from,
    to,
    expected: raw.expected,
    r,
    g,
    b,
    transp,
    style: raw.style as ColorOutStyle,
  };
}
