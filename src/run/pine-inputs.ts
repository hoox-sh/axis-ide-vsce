// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// SPDX-License-Identifier: AGPL-3.0-only
//
/**
 * Input-declaration parser for the lightweight inspection path.
 * Finds `input.*(...)` declarations so the chart Inputs pane can render and
 * the host can pass overrides back through — without executing the script.
 */

export type PineInputDecl = {
  title: string;
  type: string;
  value: unknown;
  defval: unknown;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
};


type Scalar = number | boolean | string;

type InputBinding = PineInputDecl & {
  binding?: string;
  sourceToken?: string;
};

function stripNoise(script: string): string {
  return String(script ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\/\/@version\s*=\s*\d+/g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

const PINE_COLORS: Record<string, string> = {
  aqua: '#6ee7f5',
  blue: '#8b9cff',
  green: '#3ddc97',
  red: '#f07178',
  orange: '#e8b84a',
  yellow: '#e8b84a',
  purple: '#c4b5fd',
  white: '#e8eaee',
  black: '#111111',
  gray: '#9aa3b2',
  grey: '#9aa3b2',
};

function unquote(raw: string): string {
  const text = raw.trim();
  const m = /^(['"])([\s\S]*)\1$/.exec(text);
  return m ? m[2] : text;
}

function isQuoted(raw: string): boolean {
  return /^(['"])[\s\S]*\1$/.test(raw.trim());
}

function matchingParen(src: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitArgs(inner: string): string[] {
  const args: string[] = [];
  let cur = '';
  let depth = 0;
  let bracket = 0;
  let quote: string | null = null;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (c === quote && inner[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === '(') {
      depth += 1;
      cur += c;
      continue;
    }
    if (c === ')') {
      depth = Math.max(0, depth - 1);
      cur += c;
      continue;
    }
    if (c === '[') {
      bracket += 1;
      cur += c;
      continue;
    }
    if (c === ']') {
      bracket = Math.max(0, bracket - 1);
      cur += c;
      continue;
    }
    if (c === ',' && depth === 0 && bracket === 0) {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}
function parseLiteral(kind: string, raw: string): Scalar {
  const text = raw.trim();
  if (kind === 'bool' || kind === 'boolean') return text === 'true';
  if (kind === 'int') {
    const n = Number(text);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  if (kind === 'float') {
    const n = Number(text);
    return Number.isFinite(n) ? n : 0;
  }
  if (kind === 'color' || kind === 'colour') {
    if (/^#[0-9a-fA-F]{3,8}$/.test(text)) return text;
    const named = /^color\.([A-Za-z_]\w*)$/.exec(text);
    if (named?.[1] && PINE_COLORS[named[1].toLowerCase()]) return PINE_COLORS[named[1].toLowerCase()];
    return unquote(text);
  }
  if (kind === 'source') return unquote(text);
  return unquote(text);
}

function parseNumberBound(raw: string): number | undefined {
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : undefined;
}

/** `options=["SMA", "EMA"]` or `options=[sma, ema]`. */
function parseOptionsList(raw: string): string[] | undefined {
  const list = /^\[([\s\S]*)\]$/.exec(raw.trim());
  if (!list) return undefined;
  const out: string[] = [];
  for (const part of splitArgs(list[1] ?? '')) {
    const text = unquote(part.trim());
    if (text) out.push(text);
  }
  return out.length > 0 ? out : undefined;
}

function parseInputCall(text: string): { input: InputBinding; end: number } | null {
  const head = /^input\.(int|float|bool|boolean|string|source|enum|color|colour)\s*\(/.exec(text);
  if (!head) return null;
  const open = head[0].length - 1;
  const close = matchingParen(text, open);
  if (close < 0) return null;
  const kind = head[1] === 'boolean' ? 'bool' : head[1] === 'colour' ? 'color' : head[1];
  const args = splitArgs(text.slice(open + 1, close));
  let title: string | undefined;
  let defval: Scalar | undefined;
  let sourceToken: string | undefined;
  let options: string[] | undefined;
  let min: number | undefined;
  let max: number | undefined;
  let step: number | undefined;
  for (const arg of args) {
    const named = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(arg);
    if (named) {
      const key = named[1];
      const val = named[2].trim();
      if (key === 'title') title = unquote(val);
      else if (key === 'defval' || key === 'value') defval = parseLiteral(kind, val);
      else if (key === 'options') options = parseOptionsList(val);
      else if (key === 'minval' || key === 'min') min = parseNumberBound(val);
      else if (key === 'maxval' || key === 'max') max = parseNumberBound(val);
      else if (key === 'step') step = parseNumberBound(val);
      continue;
    }
    if (kind === 'source' && !sourceToken && /^[A-Za-z_]\w*$/.test(arg)) {
      sourceToken = arg;
      continue;
    }
    // Pine positional order is defval, then title. A quoted defval must not be taken as the title.
    if (defval === undefined && kind !== 'source') {
      defval = parseLiteral(kind, arg);
      continue;
    }
    if (!title && isQuoted(arg)) title = unquote(arg);
  }
  if (kind === 'source' && !sourceToken) sourceToken = 'close';
  if (defval === undefined) {
    if (kind === 'int' || kind === 'float') defval = 0;
    else if (kind === 'bool') defval = false;
    else if (kind === 'source') defval = sourceToken ?? 'close';
    else if (options && options.length > 0) defval = options[0];
    else defval = '';
  }
  const input: InputBinding = {
    title: title?.trim() || 'input',
    type: kind,
    value: kind === 'source' ? (sourceToken ?? 'close') : defval,
    defval: kind === 'source' ? (sourceToken ?? 'close') : defval,
    sourceToken,
  };
  if (options && options.length > 0) input.options = options;
  if (min !== undefined) input.min = min;
  if (max !== undefined) input.max = max;
  if (step !== undefined && step > 0) input.step = step;
  return { input, end: close + 1 };
}

type CollectedInputs = InputBinding[];

/** Collect `input.*` declarations, in source order. Never throws. */
function collectInputs(body: string): CollectedInputs {
  const inputs: InputBinding[] = [];
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const assign = /^([A-Za-z_]\w*)\s*(?::=|=)\s*(.+)$/.exec(line);
    if (assign?.[2]) {
      const inline = parseInputCall(assign[2].trim());
      if (inline && inline.end === assign[2].trim().length) {
        inputs.push(inline.input);
        continue;
      }
    }
    const bare = parseInputCall(line);
    if (bare && bare.end === line.length) inputs.push(bare.input);
  }
  return inputs;
}

function coerceOverride(decl: InputBinding, value: unknown): Scalar | undefined {
  if (decl.options && decl.options.length > 0) {
    const text =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : undefined;
    if (text === undefined || !decl.options.includes(text)) return undefined;
    if (decl.type === 'int') {
      const n = Number(text);
      return Number.isFinite(n) ? Math.trunc(n) : undefined;
    }
    if (decl.type === 'float') {
      const n = Number(text);
      return Number.isFinite(n) ? n : undefined;
    }
    return text;
  }
  if (decl.type === 'bool') {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 'false') return value === 'true';
    return undefined;
  }
  if (decl.type === 'int' || decl.type === 'float') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return decl.type === 'int' ? Math.trunc(value) : value;
    }
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      const n = Number(value);
      return decl.type === 'int' ? Math.trunc(n) : n;
    }
    return undefined;
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return undefined;
}

function applyOverrides(decls: InputBinding[], overrides?: Record<string, unknown>): void {
  if (!overrides) return;
  for (const decl of decls) {
    if (!(decl.title in overrides)) continue;
    const next = coerceOverride(decl, overrides[decl.title]);
    if (next === undefined) continue;
    decl.value = next;
  }
}

function toPublicInputs(inputs: InputBinding[]): PineInputDecl[] {
  return inputs.map((input) => {
    const pub: PineInputDecl = {
      title: input.title,
      type: input.type,
      value: input.value,
      defval: input.defval,
    };
    if (input.options && input.options.length > 0) pub.options = input.options;
    if (typeof input.min === 'number') pub.min = input.min;
    if (typeof input.max === 'number') pub.max = input.max;
    if (typeof input.step === 'number') pub.step = input.step;
    return pub;
  });
}

/** Input declarations for the chart form. Empty when the script has none. */
export function declarePineInputs(script: string, overrides?: Record<string, unknown>): PineInputDecl[] {
  try {
    const decls = collectInputs(stripNoise(script));
    applyOverrides(decls, overrides);
    return toPublicInputs(decls);
  } catch {
    return [];
  }
}
