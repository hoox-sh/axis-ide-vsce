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
 * Pure diagnostics for the Post language. Reuses the preview parser
 * (`src/preview/bbcode.ts`) so editor squiggles can never disagree with
 * what the preview renders, and filters out anything inside `[pine]…[/pine]`
 * raw blocks (contents are not parsed there).
 */

import { parseBbcode, type PreviewWarningCode } from '../preview/bbcode';

export type PostDiagnosticSeverity = 'error' | 'warning' | 'information';

export interface PostDiagnostic {
  /** 0-based line. */
  line: number;
  /** 0-based start character. */
  character: number;
  /** 0-based end character (exclusive), same line. */
  endCharacter: number;
  severity: PostDiagnosticSeverity;
  message: string;
  code: PreviewWarningCode;
}

const ERROR_CODES: ReadonlySet<PreviewWarningCode> = new Set([
  'unclosed-tag',
  'mismatched-close',
  'orphan-close',
]);

const INFO_CODES: ReadonlySet<PreviewWarningCode> = new Set(['tag-case']);

// Everything else (unknown-tag, invalid-list-value, invalid-url,
// invalid-image-url, empty-image, empty-link-label, url-too-long, nested-*,
// list-*, nesting-limit, tag-limit, truncated) is a warning. Any future code
// also fails soft to warning — never silently dropped, never an error.
function severityOf(code: PreviewWarningCode): PostDiagnosticSeverity {
  if (ERROR_CODES.has(code)) return 'error';
  if (INFO_CODES.has(code)) return 'information';
  return 'warning';
}

/** Offsets of every `[pine]…[/pine]` raw block in `text` (inclusive). */
export function pineRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const re = /\[pine\][\s\S]*?(\[\/pine\]|$)/gi;
  for (;;) {
    const m = re.exec(text);
    if (!m) break;
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x0a) {
      starts.push(i + 1);
    } else if (code === 0x0d && text.charCodeAt(i + 1) !== 0x0a) {
      // CR-only line break.
      starts.push(i + 1);
    }
  }
  return starts;
}

/**
 * Mirror `normalizeSource` (preview/bbcode.ts) while recording the original
 * index of every normalized character, so parser line/column offsets map back
 * onto the real document.
 */
function normalizeWithMap(input: string): { normalized: string; map: number[] } {
  let normalized = '';
  const map: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 0x0d) {
      if (input.charCodeAt(i + 1) === 0x0a) i++;
      normalized += '\n';
      map.push(i);
      continue;
    }
    if (code === 0x7f || (code < 0x20 && code !== 0x0a && code !== 0x09)) continue;
    if (code >= 0x80 && code <= 0x9f) continue;
    if (code === 0x061c || code === 0x200e || code === 0x200f) continue;
    if (code >= 0x202a && code <= 0x202e) continue;
    if (code >= 0x2066 && code <= 0x2069) continue;
    if (code === 0xfeff) continue;
    normalized += input[i];
    map.push(i);
  }
  map.push(input.length);
  return { normalized, map };
}

/** 1-based line/column (as emitted by the parser) → absolute offset. */
function offsetOf(starts: number[], line: number, column: number): number {
  const idx = Math.min(Math.max(line - 1, 0), starts.length - 1);
  return starts[idx] + Math.max(column - 1, 0);
}

/** Expand the range to the `[...]` token on the line containing `offset`, else the word, else one char. */
function tokenRange(text: string, offset: number): [number, number] {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  let lineEnd = text.indexOf('\n', offset);
  if (lineEnd === -1) lineEnd = text.length;
  const line = text.slice(lineStart, lineEnd);
  const rel = offset - lineStart;
  // Prefer the [...] group containing the position.
  const tagRe = /\[[^\]\n]*\]/g;
  for (;;) {
    const m = tagRe.exec(line);
    if (!m) break;
    const start = m.index;
    const end = m.index + m[0].length;
    if (rel >= start && rel <= end) return [lineStart + start, lineStart + end];
    if (start > rel) break;
  }
  // Else expand over the run of tag-ish chars around the position.
  const isWord = (ch: string) => /[A-Za-z0-9_*/=-]/.test(ch);
  let a = rel;
  let b = rel;
  while (a > 0 && isWord(line[a - 1])) a--;
  while (b < line.length && isWord(line[b])) b++;
  if (a === b) b = Math.min(b + 1, line.length);
  return [lineStart + a, lineStart + b];
}

export function diagnosePost(text: string): PostDiagnostic[] {
  const { warnings } = parseBbcode(text);
  if (warnings.length === 0) return [];
  const { normalized, map } = normalizeWithMap(text);
  const normStarts = lineStarts(normalized);
  const origStarts = lineStarts(text);
  const pine = pineRanges(text);
  const inPine = (offset: number) => pine.some(([a, b]) => offset >= a && offset < b);
  const out: PostDiagnostic[] = [];
  for (const warning of warnings) {
    const normOffset = offsetOf(normStarts, warning.line, warning.column);
    const offset = map[Math.min(normOffset, map.length - 1)] ?? text.length;
    if (inPine(offset)) continue;
    // Recompute the line from the mapped original offset (CR-only input has
    // different line starts than the normalized LF text).
    let li = 0;
    for (let i = 0; i < origStarts.length; i++) {
      const start = origStarts[i];
      if (start === undefined) continue;
      if (start <= offset) li = i;
      else break;
    }
    const [start, end] = tokenRange(text, offset);
    out.push({
      line: li,
      character: start - (origStarts[li] ?? 0),
      endCharacter: end - (origStarts[li] ?? 0),
      severity: severityOf(warning.code),
      message: warning.message,
      code: warning.code,
    });
  }
  return out;
}
