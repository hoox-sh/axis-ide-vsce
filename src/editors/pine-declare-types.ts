// Copyright (c) 2026 HOOX · AXIS · hoox-sh (jango_blockchained)
//
// This file is part of axis-ide (hoox-sh/axis-ide-vsce).
//
// axis-ide is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// axis-ide is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with axis-ide.  If not, see <https://www.gnu.org/licenses/>.
//
// Derived from the AXIS PWA (hoox-sh/axis) `src/editor/pine-declare-types.ts`,
// same org, same license (AGPL-3.0-only). The Pine line-state scanner below is
// a minimal reimplementation (comment/string state only); the full CodeMirror
// stream tokenizer in the PWA's `pyne-language.ts` is intentionally NOT vendored.
// The IDE pass has since diverged from the PWA heuristics: switch branches,
// enum members, and multi-line call continuations are guarded, trailing
// comments no longer defeat inference, request.*/str.*/clock builtins are typed
// per the Pine v6 reference, and explicit-generic collections are declared.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Add missing Pine **type1** (qualifier: `series` / `simple` / `const`) and
 * **type2** (`int` / `float` / `bool` / `string` / `color` / …) declarations
 * on untyped `name = expr` bindings.
 *
 * Pure source transform — safe to run after a successful engine pass when
 * plot series names are known (optional {@link DeclareTypesOptions.seriesNames}).
 *
 * Does **not** touch `:=` reassignments, `=>` switch branches, function
 * definitions, enum members / `type` fields, named-argument continuation
 * lines of multi-line calls, or already-typed declarations. Skips lines
 * inside comments / strings.
 *
 * @module editors/pine-declare-types
 */

/** Pine type qualifier (TV type1). */
export type PineType1 = 'series' | 'simple' | 'const';

/**
 * Built-in type names we will insert (TV type2). Collections count as type2
 * when their generic argument is known — from the declaration or from an
 * explicit `array.new<T>(…)` / `map.new<K, V>(…)` / `matrix.new<T>(…)` call.
 * UDTs are left alone (need explicit author types).
 */
export type PineType2 =
  | 'int'
  | 'float'
  | 'bool'
  | 'string'
  | 'color'
  | 'label'
  | 'line'
  | 'box'
  | 'table'
  | 'polyline'
  | 'array'
  | 'matrix'
  | 'map';

const TYPE1 = new Set<string>(['series', 'simple', 'const']);
const TYPE2 = new Set<string>([
  'int',
  'float',
  'bool',
  'string',
  'color',
  'label',
  'line',
  'box',
  'table',
  'polyline',
  'array',
  'matrix',
  'map',
  'chart.point',
  'linefill',
]);

/** Built-in series identifiers (always series-typed). */
const SERIES_IDENTS = new Set([
  'open',
  'high',
  'low',
  'close',
  'volume',
  'time',
  'hl2',
  'hlc3',
  'ohlc4',
  'hlcc4',
  'bar_index',
  'last_bar_index',
  'timenow',
]);

/**
 * Keywords that must never be treated as variable names. Enum names and
 * members are not here — enum blocks are guarded structurally instead.
 */
const RESERVED = new Set([
  'if',
  'else',
  'for',
  'while',
  'switch',
  'type',
  'enum',
  'export',
  'import',
  'method',
  'and',
  'or',
  'not',
  'true',
  'false',
  'na',
  'var',
  'varip',
  ...TYPE1,
  ...TYPE2,
]);

/**
 * Minimal Pine line-scan state: just enough to know whether a line starts
 * inside a comment or string, and whether it ends inside one. This mirrors
 * the two fields `addMissingTypeDeclarations` consumes from the PWA's
 * CodeMirror stream tokenizer (`inBlockComment`, `stringQuote`); the rest of
 * that tokenizer (highlight classes, import aliases, UDT tracking) is not
 * needed here and is intentionally not ported.
 */
export type PineLineScanState = {
  /** Inside a `/* ... *\/` block comment. */
  inBlockComment: boolean;
  /** Unterminated string from a previous line: `"` `'` triple-double or triple-single quotes. */
  stringQuote: '"' | "'" | '"""' | "'''" | null;
};

/** Fresh line-scan state for the start of a buffer. */
export function defaultPineLineState(): PineLineScanState {
  return { inBlockComment: false, stringQuote: null };
}

/** Result of walking one line: the next literal state and its paren delta. */
export type PineLineWalk = {
  next: PineLineScanState;
  /**
   * Net `(` minus `)` balance of the line, counting only code — parens inside
   * strings and comments do not count. Used to detect lines that continue an
   * unclosed multi-line call.
   */
  parenDelta: number;
};

/**
 * Walk one line (no trailing newline) carrying the comment/string state and
 * counting the code-level paren balance. Semantics match the PWA tokenizer's
 * comment/string handling: `//` and `/* ... *​/` comments, `"` `'`
 * single-line strings (with `\` escapes), and triple-quoted strings that may
 * span lines (a triple-quoted string does NOT honor escapes).
 */
export function walkPineLine(line: string, state: PineLineScanState): PineLineWalk {
  const next: PineLineScanState = { ...state };
  let parenDelta = 0;
  let i = 0;
  while (i < line.length) {
    if (next.stringQuote) {
      const q = next.stringQuote;
      if (q.length === 3) {
        if (line.startsWith(q, i)) {
          next.stringQuote = null;
          i += 3;
          continue;
        }
        i += 1;
        continue;
      }
      const ch = line[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === q) {
        next.stringQuote = null;
        i += 1;
        continue;
      }
      i += 1;
      continue;
    }
    if (next.inBlockComment) {
      if (line.startsWith('*/', i)) {
        next.inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (line.startsWith('//', i)) return { next, parenDelta };
    if (line.startsWith('/*', i)) {
      next.inBlockComment = true;
      i += 2;
      continue;
    }
    if (line.startsWith('"""', i)) {
      next.stringQuote = '"""';
      i += 3;
      continue;
    }
    if (line.startsWith("'''", i)) {
      next.stringQuote = "'''";
      i += 3;
      continue;
    }
    const ch = line[i];
    if (ch === '"' || ch === "'") {
      next.stringQuote = ch;
      i += 1;
      continue;
    }
    if (ch === '(') {
      parenDelta += 1;
      i += 1;
      continue;
    }
    if (ch === ')') {
      parenDelta -= 1;
      i += 1;
      continue;
    }
    i += 1;
  }
  return { next, parenDelta };
}

/**
 * Advance the line-scan state across one line (no trailing newline).
 * Semantics match the PWA tokenizer's comment/string handling:
 * `//` and `/* ... *​/` comments, `"` `'` single-line strings (with `\`
 * escapes), and triple-quoted strings that may span lines. A triple-quoted
 * string does NOT honor escapes (same as the PWA scanner).
 */
export function advancePineLineState(
  line: string,
  state: PineLineScanState,
): PineLineScanState {
  return walkPineLine(line, state).next;
}

/**
 * Remove `//` line comments and `/* … *\/` block-comment segments from a
 * single-line RHS so inference sees only the expression. String literals are
 * preserved verbatim (escaped quotes included); an unterminated `/*` cuts the
 * rest of the line. The output is only used for inference — the original RHS
 * text, comments included, is what gets written back.
 */
export function stripRhsComment(rhs: string): string {
  let quote: '"' | "'" | null = null;
  let out = '';
  let i = 0;
  while (i < rhs.length) {
    const ch = rhs[i];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += rhs[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && rhs[i + 1] === '/') break;
    if (ch === '/' && rhs[i + 1] === '*') {
      const end = rhs.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out.trim();
}

const STRIP_STRINGS_RE = /"[^"]*"|'[^']*'/g;
const INNER_PARENS_RE = /\([^()]*\)/g;
const COMPARE_OPS_RE = /(?:==|!=|<=|>=|<|>)/;
const ARITH_OPS_RE = /[+\-*/%]/;

/**
 * True when the operator class occurs outside every `(…)` group and string
 * literal. Peels innermost parens first, so `ta.barssince(a == b)` has no
 * comparison outside while `str.length(s) > 3` does.
 */
function hasOperatorOutsideParens(s: string, ops: RegExp): boolean {
  let t = s.replace(STRIP_STRINGS_RE, '""');
  let prev = '';
  while (prev !== t) {
    prev = t;
    t = t.replace(INNER_PARENS_RE, '');
  }
  return ops.test(t);
}

/** Map a column on an edited line through a before→after rewrite. */
export function mapColumnThroughLineEdit(
  before: string,
  after: string,
  column: number,
): number {
  let start = 0;
  const minLen = Math.min(before.length, after.length);
  while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let suffix = 0;
  while (
    suffix < before.length - start &&
    suffix < after.length - start &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const delta = after.length - before.length;
  if (column <= start) return column;
  if (column >= before.length - suffix) return column + delta;
  // Cursor was inside the rewritten middle — park it at the end of the new middle.
  return after.length - suffix;
}

/** Knobs for {@link addMissingTypeDeclarations}. */
export type DeclareTypesOptions = {
  /** Plot / series names from last run — force `series float` when name matches. */
  seriesNames?: Iterable<string> | null;
  /** Insert type1 qualifier when missing (default true). */
  addType1?: boolean;
  /** Insert type2 when missing (default true). */
  addType2?: boolean;
};

/** One rewritten declaration line (before/after plus the inferred qualifiers). */
export type TypeDeclareEdit = {
  /** 1-based line number */
  line: number;
  name: string;
  before: string;
  after: string;
  type1: PineType1 | null;
  type2: PineType2 | null;
};

/** Rewritten source plus the edits that produced it. */
export type DeclareTypesResult = {
  source: string;
  changed: number;
  edits: TypeDeclareEdit[];
};

/**
 * One top-level (or indented) assignment candidate.
 * `:=` reassignments and `=>` switch branches are excluded by the line matcher.
 */
type AssignHit = {
  indent: string;
  exportKw: boolean;
  mode: 'var' | 'varip' | null;
  type1: PineType1 | null;
  type2: string | null;
  /** Generic args on type2 (`<string>`, `<string,float>`), empty when absent. */
  type2Generic: string;
  name: string;
  rhs: string;
  /** Full original line (no trailing newline) */
  raw: string;
};

/**
 * Match a single-line assignment declaration.
 * Groups: indent, export?, var/varip?, type1?, type2?, type2Generic?, name, rhs
 */
const ASSIGN_RE =
  /^(\s*)(export\s+)?(varip|var)?\s*(?:(series|simple|const)\s+)?(?:(int|float|bool|string|color|label|line|box|table|polyline|array|matrix|map|linefill)(\s*<(?:[^<>]|<[^<>]*>)*>)?\s+)?([A-Za-z_][\w]*)\s*=\s*(.+)$/;

/** Parse one line into an assign hit, or null. */
export function parseAssignLine(line: string): AssignHit | null {
  const m = line.match(ASSIGN_RE);
  if (!m) return null;
  const name = m[7]!;
  if (RESERVED.has(name.toLowerCase())) return null;
  // Skip compound / reassignment that slipped through (shouldn't)
  if (line.includes(':=')) return null;
  // `x => val` is a switch branch (or a function-definition tail), never an
  // assignment — the `=` we matched is the arrow's `=`.
  if (line.includes('=>')) return null;
  const modeRaw = m[3] ? m[3].toLowerCase() : null;
  const type1Raw = m[4] ? (m[4].toLowerCase() as PineType1) : null;
  const type2Raw = m[5] ? m[5].toLowerCase() : null;
  const type2Generic = m[6] ? m[6].replace(/\s+/g, '') : '';
  return {
    indent: m[1] || '',
    exportKw: Boolean(m[2]),
    mode: modeRaw === 'var' || modeRaw === 'varip' ? modeRaw : null,
    type1: type1Raw && TYPE1.has(type1Raw) ? type1Raw : null,
    type2: type2Raw && TYPE2.has(type2Raw) ? type2Raw : null,
    type2Generic,
    name,
    rhs: (m[8] || '').trim(),
    raw: line,
  };
}

/** Inferred collection kind for `array.new<T>()`-style constructors. */
export type PineCollectionType2 = 'array' | 'matrix' | 'map';

/** Collection inference result: the type2 keyword plus the reconstructed generic. */
export type InferredCollection = {
  type2: PineCollectionType2;
  /** Normalized generic argument list, `<…>` included (spaces removed). */
  generic: string;
};

const COLLECTION_NEW_RE = /\b(array|matrix|map)\.new\s*<\s*([^<>]+?)\s*>/i;

/**
 * Infer the collection type of an RHS with an explicit generic constructor:
 * `array.new<float>(…)`, `map.new<string, float>()`. Non-`new` calls
 * (`array.from`), implicit generics, and nested `array<array<int>>` templates
 * return null — the declaration is left alone instead of guessed.
 */
export function inferCollectionType(rhs: string): InferredCollection | null {
  const m = rhs.match(COLLECTION_NEW_RE);
  if (!m) return null;
  const type2 = (m[1] as string).toLowerCase() as PineCollectionType2;
  const generic = `<${(m[2] as string).replace(/\s+/g, '')}>`;
  return { type2, generic };
}

/** Int-valued builtins: clocks, calendar accessors, bar offsets, string length. */
const INT_HEAD_RE =
  /^(?:time|timenow|last_bar_index|bar_index|hour|minute|second|year|month|dayofweek|dayofmonth)\b/i;
const INT_CALL_RE = /\b(?:ta\.)?(?:barssince|highestbars|lowestbars)\s*\(|\bstr\.length\s*\(/i;

/** Infer type2 from a RHS expression (best-effort). */
export function inferType2(rhs: string): PineType2 | null {
  const s = rhs.trim();
  if (!s) return null;
  // String literals must not leak `and`/`or`/comparison tokens into type checks.
  const bare = s.replace(STRIP_STRINGS_RE, '""');

  // string literal
  if (/^["']/.test(s)) return 'string';
  // bool literal
  if (/^(true|false)\b/i.test(s)) return 'bool';
  // Multi-line control-flow expressions (if / switch): the header line cannot
  // carry the branch type — leave the whole declaration alone.
  if (/^(?:if|switch|for|while)\b/i.test(s)) return null;
  // Ternary before comparison: `close > open ? 1 : 0` is int, not bool.
  if (s.includes('?') && s.includes(':')) {
    const parts = s.split('?');
    if (parts.length >= 2) {
      const rest = parts.slice(1).join('?');
      const colon = rest.lastIndexOf(':');
      if (colon >= 0) {
        const a = inferType2(rest.slice(0, colon));
        const b = inferType2(rest.slice(colon + 1));
        if (a && b && a === b) return a;
        if (a === 'float' || b === 'float') return 'float';
        if (a === 'int' || b === 'int') return a === 'int' && b === 'int' ? 'int' : 'float';
        return a || b;
      }
    }
  }
  // bool series helpers / pure comparisons
  if (/^(?:ta\.)?(?:crossover|crossunder|cross|rising|falling)\s*\(/i.test(bare)) {
    return 'bool';
  }
  if (/\bstr\.(?:contains|startswith|endswith|match)\s*\(/i.test(bare)) return 'bool';
  if (
    hasOperatorOutsideParens(bare, COMPARE_OPS_RE) &&
    !hasOperatorOutsideParens(bare, ARITH_OPS_RE)
  ) {
    return 'bool';
  }
  if (/^\s*not\s+/i.test(bare) || /\b(and|or)\b/i.test(bare)) {
    // logical combine — still bool when no arithmetic
    if (!hasOperatorOutsideParens(bare, ARITH_OPS_RE)) return 'bool';
  }

  // color.* / #hex / color.rgb / color.new
  if (
    /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/.test(s) ||
    /\bcolor\.(rgb|new|r|g|b|t|from_gradient)\s*\(/i.test(s) ||
    /\bcolor\.(red|green|blue|black|white|gray|grey|orange|purple|yellow|aqua|fuchsia|lime|maroon|navy|olive|silver|teal)\b/i.test(
      s,
    )
  ) {
    return 'color';
  }

  // drawing constructors
  if (/\b(line|label|box|table|polyline)\.new\s*\(/i.test(s)) {
    const m = s.match(/\b(line|label|box|table|polyline)\.new\s*\(/i);
    return (m?.[1]?.toLowerCase() as PineType2) || null;
  }

  // request.* builtins return requested data — numeric for the whole family
  // (security, currency, financials, …). Must run before the syminfo check:
  // `request.security(syminfo.tickerid, "1D", close)` is a float, not string.
  if (/\brequest\.\w+\s*\(/i.test(s)) return 'float';

  // string helpers — str.length is int, str.tonumber float, the rest string.
  if (/\bstr\.length\s*\(/i.test(s)) return 'int';
  if (/\bstr\.tonumber\s*\(/i.test(s)) return 'float';
  // Numeric syminfo/timeframe fields must not fall into the generic string rule.
  if (/\btimeframe\.multiplier\b/i.test(s)) return 'int';
  if (/\bsyminfo\.(?:mintick|pointvalue)\b/i.test(s)) return 'float';
  if (/\bstr\.\w+\s*\(/i.test(s) || /\bsyminfo\.\w+\b/i.test(s) || /\btimeframe\.\w+\b/i.test(s)) {
    return 'string';
  }

  // input.* typed helpers (input.enum has no inferable built-in type — falls through)
  if (/\binput\.(int|time)\s*\(/i.test(s)) return 'int';
  if (/\binput\.(float|price)\s*\(/i.test(s)) return 'float';
  if (/\binput\.bool\s*\(/i.test(s)) return 'bool';
  if (/\binput\.(string|text_area|timeframe|symbol|session)\s*\(/i.test(s)) return 'string';
  if (/\binput\.(color|source)\s*\(/i.test(s)) {
    return /\binput\.color\s*\(/i.test(s) ? 'color' : 'float';
  }
  if (/\binput\s*\(/i.test(s)) return 'float'; // bare input() → float-ish

  // int literal (no decimal)
  if (/^[+-]?\d+\s*$/.test(s)) return 'int';
  // float literal
  if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(s)) return 'float';
  if (/^[+-]?\d+[eE][+-]?\d+\s*$/.test(s)) return 'float';

  // int-valued builtins — checked before the float default so clocks and
  // bar offsets stay int (time, timenow, bar_index, hour, ta.highestbars…)
  if (INT_HEAD_RE.test(s) || INT_CALL_RE.test(s)) {
    // `bar_index + 0.5` promotes to float.
    if (/[+\-*/%]/.test(bare) && /\d+\.\d/.test(bare)) return 'float';
    return 'int';
  }

  // numeric series / math / ta.*
  if (
    /\bta\.\w+\s*\(/i.test(s) ||
    /\bmath\.\w+\s*\(/i.test(s) ||
    SERIES_IDENTS.has(s.split(/[^\w.]/)[0] || '') ||
    /\b(open|high|low|close|volume|hl2|hlc3|ohlc4)\b/.test(s)
  ) {
    // bool series ops already handled; default float
    if (/\bta\.(crossover|crossunder|cross|rising|falling)\s*\(/i.test(s)) return 'bool';
    return 'float';
  }

  // arithmetic → float if any float-ish operand, else int if all int-looking
  if (/[+\-*/%]/.test(bare) && !/["']/.test(s)) {
    if (/\d+\.\d|\b(open|high|low|close|volume|hl2)\b|\bta\./i.test(bare)) return 'float';
    if (/^\s*[+-]?[\d\s+\-*/%()]+\s*$/.test(bare)) return 'int';
    return 'float';
  }

  return null;
}

/**
 * Builtins whose values are always series: OHLCV sources, clocks, calendar
 * accessors. Reference types (drawings, collections) are series too but are
 * handled by the constructor branch.
 */
const SERIES_SOURCE_RE =
  /\b(open|high|low|close|volume|time|timenow|hl2|hlc3|ohlc4|bar_index|last_bar_index|hour|minute|second|year|month|dayofweek|dayofmonth)\b/;

/** True when the whole RHS is one string literal (including an unterminated
 * multi-line opener such as `"""`). */
function isWholeStringLiteral(s: string): boolean {
  const q = s[0];
  if (q !== '"' && q !== "'") return false;
  const triple = s.startsWith(q.repeat(3));
  if (triple && s.length === 3) return true;
  let i = triple ? 3 : 1;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i += 1;
      continue;
    }
    if (triple) {
      if (s.startsWith(q.repeat(3), i)) return s.slice(i + 3).trim() === '';
    } else if (c === q) {
      return s.slice(i + 1).trim() === '';
    }
  }
  // Unterminated single-line string: Pine continues it on the next line.
  return true;
}

/** Infer type1 qualifier from RHS + type2. */
export function inferType1(rhs: string, type2: PineType2 | null): PineType1 | null {
  const s = rhs.trim();
  if (!s) return null;

  // Compile-time constants — the whole RHS must be the literal, not a prefix.
  if (
    /^(?:true|false|na)\s*$/i.test(s) ||
    isWholeStringLiteral(s) ||
    /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(s) ||
    /^#([0-9a-fA-F]{3,8})\s*$/.test(s) ||
    /^color\.(red|green|blue|black|white|gray|grey|orange|purple|yellow|aqua|fuchsia|lime|maroon|navy|olive|silver|teal)\s*$/i.test(
      s,
    )
  ) {
    return 'const';
  }

  // input.source hands back a series of the chosen source; other inputs are simple
  if (/\binput\.source\s*\(/i.test(s)) return 'series';
  // Inputs are simple (per-bar constant from user)
  if (/\binput(\.|\s*\()/i.test(s)) return 'simple';

  // Series sources / ta / request / clocks & calendar builtins
  if (SERIES_SOURCE_RE.test(s) || /\bta\.\w+\s*\(/i.test(s) || /\brequest\.\w+\s*\(/i.test(s)) {
    return 'series';
  }

  // Drawing / collection constructors → series of that object type
  // (collections carry a <…> generic between `.new` and the argument list)
  if (/\b(line|label|box|table|polyline|array|matrix|map)\.new(?:\s*<[^<>]*>)?\s*\(/i.test(s)) {
    return 'series';
  }

  // Default: simple for pure math on literals, series if unknown float-ish
  if (type2 === 'int' || type2 === 'bool' || type2 === 'string' || type2 === 'color') {
    // If RHS only uses consts / simple names, prefer simple
    if (!/\b(open|high|low|close|volume|ta\.|request\.)/i.test(s)) return 'simple';
  }
  if (type2 === 'float') return 'series';
  return null;
}

/** Build the type prefix string to insert (may be empty). */
export function buildTypePrefix(
  hit: AssignHit,
  inferred1: PineType1 | null,
  inferred2: PineType2 | null,
  opts: DeclareTypesOptions,
  inferredGeneric = '',
): {
  type1: PineType1 | null;
  type2: PineType2 | null;
  type2Generic: string;
  prefix: string;
} | null {
  const want1 = opts.addType1 !== false;
  const want2 = opts.addType2 !== false;

  let type1: PineType1 | null = hit.type1;
  let type2: PineType2 | null = (hit.type2 as PineType2 | null) || null;
  let type2Generic = hit.type2Generic || '';

  if (want2 && !type2 && inferred2) type2 = inferred2;
  if (want2 && !type2Generic && inferredGeneric) type2Generic = inferredGeneric;
  if (want1 && !type1 && inferred1) type1 = inferred1;

  // Nothing new to add
  if (type1 === hit.type1 && type2 === hit.type2 && type2Generic === hit.type2Generic) {
    return null;
  }
  if (!type1 && !type2) return null;
  // Need at least type2 to form a valid typed declaration when adding types
  if (!type2 && !hit.type2) return null;

  const parts: string[] = [];
  if (type1) parts.push(type1);
  if (type2) parts.push(type2 + type2Generic);
  return { type1, type2, type2Generic, prefix: parts.join(' ') };
}

function rebuildLine(
  hit: AssignHit,
  type1: PineType1 | null,
  type2: string | null,
  type2Generic: string,
): string {
  const parts: string[] = [];
  if (hit.exportKw) parts.push('export');
  if (hit.mode) parts.push(hit.mode);
  if (type1) parts.push(type1);
  if (type2) parts.push(type2 + type2Generic);
  parts.push(hit.name);
  return `${hit.indent}${parts.join(' ')} = ${hit.rhs}`;
}

/** Which structural block a line opened: enum members and type fields are never rewritten. */
type BlockKind = 'enum' | 'type' | null;

/**
 * Add missing type1 / type2 declarations across the document.
 * Returns original source when nothing changes.
 *
 * Guards, in order: literal continuations (strings / block comments), open
 * call continuations (unclosed `(`), enum / `type` member blocks, control-flow
 * and function-definition headers, `:=` reassignments, and `=>` branches.
 * Inference runs on the RHS with trailing comments stripped; the written line
 * keeps the original comment text.
 */
export function addMissingTypeDeclarations(
  source: string,
  opts: DeclareTypesOptions = {},
): DeclareTypesResult {
  const raw = String(source ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  if (!raw) return { source: raw, changed: 0, edits: [] };

  const seriesSet = new Set<string>();
  if (opts.seriesNames) {
    for (const n of opts.seriesNames) {
      if (n && typeof n === 'string') seriesSet.add(n);
    }
  }

  const lines = raw.split('\n');
  const out: string[] = [];
  const edits: TypeDeclareEdit[] = [];
  let scan = defaultPineLineState();
  let parenDepth = 0;
  let block: BlockKind = null;
  let blockIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const startedInLiteral = Boolean(scan.stringQuote || scan.inBlockComment);
    const walked = walkPineLine(line, scan);
    scan = walked.next;
    const startedInCall = parenDepth > 0;
    // Clamp at zero: a stray `)` in broken code must not skip the rest of the file.
    parenDepth = Math.max(0, parenDepth + walked.parenDelta);

    // Skip lines inside strings / comments and named-arg continuations of
    // multi-line calls — they are not declarations.
    if (startedInLiteral || startedInCall || scan.inBlockComment) {
      out.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) {
      out.push(line);
      continue;
    }
    const indentWidth = line.length - line.trimStart().length;
    // A dedented code line closes the current enum/type block.
    if (block && indentWidth <= blockIndent) block = null;
    if (block) {
      out.push(line);
      continue;
    }
    // enum / type headers open a member block (blank and comment lines inside
    // it never close the block — they were pushed above).
    const blockHead = trimmed.match(/^(?:export\s+)?(enum|type)\b/);
    if (blockHead) {
      block = blockHead[1] === 'enum' ? 'enum' : 'type';
      blockIndent = indentWidth;
      out.push(line);
      continue;
    }
    // Skip control / declaration keywords that aren't simple assigns
    if (
      /^(if|else|for|while|switch|import|method)\b/.test(trimmed) ||
      /^export\s+method\b/.test(trimmed)
    ) {
      out.push(line);
      continue;
    }
    // Function definitions: name(...) =>
    if (
      /^[A-Za-z_][\w]*\s*\([^)]*\)\s*=>/.test(trimmed) ||
      (/^export\s+/.test(trimmed) && /=>/.test(trimmed))
    ) {
      out.push(line);
      continue;
    }
    // Cheap pre-filter: no `=`, no assignment (skips plot()/hline()/bodies).
    if (!line.includes('=')) {
      out.push(line);
      continue;
    }

    const hit = parseAssignLine(line);
    if (!hit) {
      out.push(line);
      continue;
    }
    // Already fully typed
    if (hit.type1 && hit.type2) {
      out.push(line);
      continue;
    }

    const rhsInfer = stripRhsComment(hit.rhs);
    const collection = inferCollectionType(rhsInfer);
    const collectionApplies =
      collection !== null && (!hit.type2 || hit.type2 === collection.type2);
    let inferred2 = collectionApplies && collection ? collection.type2 : inferType2(rhsInfer);
    let inferred1 = inferType1(rhsInfer, inferred2);

    // Last-run plot series → series float
    if (seriesSet.has(hit.name)) {
      inferred2 = inferred2 || 'float';
      inferred1 = 'series';
    }

    const built = buildTypePrefix(
      hit,
      inferred1,
      inferred2,
      opts,
      collectionApplies && collection ? collection.generic : '',
    );
    if (!built) {
      out.push(line);
      continue;
    }

    const next = rebuildLine(hit, built.type1, built.type2, built.type2Generic);
    out.push(next);
    edits.push({
      line: i + 1,
      name: hit.name,
      before: line,
      after: next,
      type1: built.type1,
      type2: built.type2,
    });
  }

  if (edits.length === 0) {
    // No change: return the caller's exact text (including CRLF line endings).
    return { source: String(source ?? ''), changed: 0, edits: [] };
  }
  // Split keeps a trailing newline as a final empty element, so join
  // reproduces the input's trailing-newline state exactly.
  const result = out.join('\n');
  return { source: result, changed: edits.length, edits };
}

/** True when {@link addMissingTypeDeclarations} would change the document. */
export function wouldAddTypeDeclarations(source: string, opts: DeclareTypesOptions = {}): boolean {
  return addMissingTypeDeclarations(source, opts).changed > 0;
}
