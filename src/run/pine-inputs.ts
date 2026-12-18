// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only
//
/**
 * Input-declaration parser for the lightweight inspection path.
 * Finds `input.*(...)` declarations so the chart Inputs pane can render and
 * the host can pass overrides back through — without executing the script.
 *
 * P0-A: all 14 official Pine v6 input functions, named args in any order,
 * per-function positional order, and the presentation fields the modal needs.
 * `active` is not evaluated; it needs a resolved engine boolean.
 */

export type PineInputDecl = {
  /** Stable declaration id: index plus variable name when one exists. */
  id: string;
  /** Assignment target; empty for a bare `input.*()` call. */
  varName: string;
  title: string;
  /** True when `title` was supplied, including an explicit `""`. */
  titleProvided: boolean;
  type: string;
  value: unknown;
  defval: unknown;
  options?: string[];
  /**
   * Display titles for enum options (member title, defaulting to the member
   * name). Present only when every option resolved against a parsed `enum`
   * declaration; otherwise the webview must show raw identifiers and mark the
   * row "enum titles unavailable".
   */
  optionTitles?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  inline?: string;
  tooltip?: string;
  /** `display.*` suffix: all, status_line, data_window, none, pane, price_scale, pine_screener. */
  display?: string;
  confirm?: boolean;
  /** Not parsed; needs a resolved engine boolean. */
  active?: boolean;
};

type Scalar = number | boolean | string;

type InputFunction =
  | 'input'
  | 'int'
  | 'float'
  | 'bool'
  | 'string'
  | 'text_area'
  | 'timeframe'
  | 'symbol'
  | 'session'
  | 'source'
  | 'time'
  | 'price'
  | 'color'
  | 'enum';

const INPUT_FUNCTIONS: ReadonlySet<InputFunction> = new Set([
  'input',
  'int',
  'float',
  'bool',
  'string',
  'text_area',
  'timeframe',
  'symbol',
  'session',
  'source',
  'time',
  'price',
  'color',
  'enum',
]);

const DISPLAY_VALUES: ReadonlySet<string> = new Set([
  'all',
  'status_line',
  'data_window',
  'none',
  'pane',
  'price_scale',
  'pine_screener',
]);

/** Positional parameter order per function. `input.source` puts `confirm` last. */
const POSITIONAL: Record<InputFunction, readonly string[]> = {
  input: ['defval', 'title', 'tooltip', 'inline', 'group', 'display', 'active'],
  int: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  float: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  bool: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  string: ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  text_area: ['defval', 'title', 'tooltip', 'group', 'confirm', 'display', 'active'],
  timeframe: ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  symbol: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  session: ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  source: ['defval', 'title', 'tooltip', 'inline', 'group', 'display', 'active', 'confirm'],
  time: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  price: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  color: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
  enum: ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm', 'display', 'active'],
};

/** `input.int` / `input.float` swap `options` for `minval,maxval,step` positionally. */
const OPTIONS_POSITIONAL: readonly string[] = [
  'defval',
  'title',
  'options',
  'tooltip',
  'inline',
  'group',
  'confirm',
  'display',
  'active',
];

/**
 * Strip Pine comments without touching string literals. Keeps newlines so
 * line-oriented declaration parsing stays aligned. Handles escaped quotes and
 * escaped backslashes correctly (e.g. `"C:\\"` ends at the closing quote).
 */
function stripNoise(script: string): string {
  const src = String(script ?? '').replace(/\r\n/g, '\n');
  let out = '';
  let quote: string | null = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === undefined) break;
    const next = src[i + 1];
    if (lineComment) {
      if (c === '\n') {
        lineComment = false;
        out += '\n';
      }
      continue;
    }
    if (blockComment) {
      if (c === '*' && next === '/') {
        blockComment = false;
        i += 1;
        continue;
      }
      if (c === '\n') out += '\n';
      continue;
    }
    if (quote) {
      out += c;
      if (c === '\\') {
        if (next !== undefined) {
          out += next;
          i += 1;
        }
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      out += c;
      continue;
    }
    if (c === '/' && next === '/') {
      lineComment = true;
      i += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      blockComment = true;
      i += 1;
      continue;
    }
    out += c;
  }
  return out;
}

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
  let escaped = false;
  for (let i = openIndex; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === '\\') {
        escaped = true;
        continue;
      }
      if (c === quote) quote = null;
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
  let escaped = false;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === '\\') {
        escaped = true;
        continue;
      }
      if (c === quote) quote = null;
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

/**
 * Parse `enum Name` blocks (top level or nested — indentation marks body).
 * Members: `member` or `member = "Title"`. A member with no title defaults to
 * the member name, matching the Pine rule. Comment-stripped source in;
 * unparsable lines are ignored.
 */
function parseEnumDeclarations(body: string): Map<string, Map<string, string>> {
  const enums = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  let currentIndent = -1;
  for (const rawLine of body.split('\n')) {
    if (!rawLine.trim()) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const line = rawLine.trim();
    const enumMatch = /^(?:export\s+)?enum\s+([A-Za-z_]\w*)\s*$/.exec(line);
    if (enumMatch?.[1]) {
      current = new Map();
      currentIndent = indent;
      enums.set(enumMatch[1], current);
      continue;
    }
    if (!current) continue;
    if (indent <= currentIndent) {
      // Enum body ended (dedent). This line is not a member.
      current = null;
      continue;
    }
    const member = /^([A-Za-z_]\w*)\s*(?:=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))?\s*$/.exec(
      line,
    );
    if (member?.[1]) {
      const name = member[1];
      current.set(name, member[2] ? unquote(member[2]) : name);
    }
  }
  return enums;
}

/**
 * Resolve one enum option to its field title. `Enum.member` looks up the
 * named enum (then the member, defaulting to the member name); a bare member
 * resolves only when exactly one parsed enum declares it. Returns undefined
 * when unresolvable — callers omit `optionTitles` entirely rather than mix.
 */
function resolveEnumOptionTitle(
  option: string,
  enums: Map<string, Map<string, string>>,
): string | undefined {
  const qualified = /^([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/.exec(option);
  if (qualified) {
    return enums.get(qualified[1]!)?.get(qualified[2]!);
  }
  let found: string | undefined;
  let matches = 0;
  for (const block of enums.values()) {
    const title = block.get(option);
    if (title !== undefined) {
      found = title;
      matches += 1;
    }
  }
  return matches === 1 ? found : undefined;
}

/** Titles for every enum option, or undefined when any option is unresolvable. */
function enumOptionTitles(
  options: readonly string[],
  enums: Map<string, Map<string, string>>,
): Record<string, string> | undefined {
  const titles: Record<string, string> = {};
  for (const option of options) {
    const title = resolveEnumOptionTitle(option, enums);
    if (title === undefined) return undefined;
    titles[option] = title;
  }
  return titles;
}

function parseInputFunction(name: string | undefined): InputFunction | null {
  if (!name) return 'input';
  const normalized = name === 'boolean' ? 'bool' : name === 'colour' ? 'color' : name;
  return INPUT_FUNCTIONS.has(normalized as InputFunction)
    ? (normalized as InputFunction)
    : null;
}

function parseBoolLiteral(raw: string): boolean | undefined {
  const text = raw.trim();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return undefined;
}

function parseNumberLiteral(raw: string): number | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** Hex colors stay literal. Named Pine colors stay unresolved (honest text fallback). */
function parseColorLiteral(raw: string): string {
  const text = raw.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(text)) return text;
  if (/^color\.[A-Za-z_]\w*$/.test(text)) return text;
  if (/^color\.new\s*\(/.test(text)) return text;
  return unquote(text);
}

function parseDefval(fn: Exclude<InputFunction, 'input'>, raw: string): Scalar {
  const text = raw.trim();
  switch (fn) {
    case 'int':
    case 'time': {
      const n = parseNumberLiteral(text);
      return n === undefined ? 0 : Math.trunc(n);
    }
    case 'float':
    case 'price': {
      const n = parseNumberLiteral(text);
      return n === undefined ? 0 : n;
    }
    case 'bool':
      return text === 'true';
    case 'color':
      return parseColorLiteral(text);
    case 'source':
      return unquote(text);
    default:
      return unquote(text);
  }
}

/** `input()` has six overloads; infer the return type from the default literal. */
function parseGenericDefval(raw: string): { type: string; value: Scalar } {
  const text = raw.trim();
  if (!text) return { type: 'string', value: '' };
  if (isQuoted(text)) return { type: 'string', value: unquote(text) };
  if (text === 'true' || text === 'false') return { type: 'bool', value: text === 'true' };
  if (
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(text) ||
    /^color\./.test(text)
  ) {
    return { type: 'color', value: parseColorLiteral(text) };
  }
  if (/^[+-]?\d+$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n)
      ? { type: 'int', value: Math.trunc(n) }
      : { type: 'string', value: text };
  }
  if (/^[+-]?(?:(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? { type: 'float', value: n } : { type: 'string', value: text };
  }
  // A const string would be quoted; an unquoted expression is a series float source.
  return { type: 'source', value: unquote(text) };
}

function defaultDefval(fn: InputFunction, options: string[] | undefined): Scalar {
  if (options && options.length > 0) {
    const first = options[0]!;
    if (fn === 'int') {
      const n = Number(first);
      return Number.isFinite(n) ? Math.trunc(n) : first;
    }
    if (fn === 'float') {
      const n = Number(first);
      return Number.isFinite(n) ? n : first;
    }
    return first;
  }
  if (fn === 'int' || fn === 'float' || fn === 'time' || fn === 'price') return 0;
  if (fn === 'bool') return false;
  if (fn === 'source') return 'close';
  return '';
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
    const trimmed = part.trim();
    const text = unquote(trimmed);
    // Preserve an explicit empty-string option (options=["", "a"]).
    if (text || isQuoted(trimmed)) out.push(text);
  }
  return out.length > 0 ? out : undefined;
}

function parseDisplay(raw: string): string | undefined {
  const text = raw.trim();
  const constant = /^display\.([A-Za-z_]\w*)$/.exec(text);
  const candidate = constant?.[1] ?? unquote(text);
  return DISPLAY_VALUES.has(candidate) ? candidate : undefined;
}

function positionalNames(fn: InputFunction, positionals: readonly string[]): readonly string[] {
  if (
    (fn === 'int' || fn === 'float') &&
    (positionals[2] ?? '').trim().startsWith('[')
  ) {
    return OPTIONS_POSITIONAL;
  }
  return POSITIONAL[fn];
}

function declarationId(index: number, varName: string): string {
  return varName ? `input-${index}-${varName}` : `input-${index}`;
}

function parseInputCall(
  text: string,
  varName: string,
  enums?: Map<string, Map<string, string>>,
): { input: PineInputDecl; end: number } | null {
  const head = /^input(?:\.([A-Za-z_]\w*))?\s*\(/.exec(text);
  if (!head) return null;
  const fn = parseInputFunction(head[1]);
  if (!fn) return null;
  const open = head[0].length - 1;
  const close = matchingParen(text, open);
  if (close < 0) return null;
  const rawArgs = splitArgs(text.slice(open + 1, close));
  const entries = rawArgs.map((arg) => {
    // `==` is a comparison expression, not a named argument.
    const named = /^([A-Za-z_]\w*)\s*=(?!=)\s*(.+)$/.exec(arg);
    return named ? { key: named[1]!, raw: named[2]!.trim() } : { key: null, raw: arg };
  });
  const positionals = entries.filter((entry) => entry.key === null).map((entry) => entry.raw);
  const names = positionalNames(fn, positionals);

  let defvalRaw: string | undefined;
  let title: string | undefined;
  let titleProvided = false;
  let options: string[] | undefined;
  let min: number | undefined;
  let max: number | undefined;
  let step: number | undefined;
  let group: string | undefined;
  let inline: string | undefined;
  let tooltip: string | undefined;
  let display: string | undefined;
  let confirm: boolean | undefined;

  const assign = (name: string, raw: string): void => {
    switch (name) {
      case 'defval':
      case 'value':
        defvalRaw = raw;
        break;
      case 'title':
        title = unquote(raw);
        titleProvided = true;
        break;
      case 'options':
        options = parseOptionsList(raw);
        break;
      case 'minval':
      case 'min':
        min = parseNumberBound(raw);
        break;
      case 'maxval':
      case 'max':
        max = parseNumberBound(raw);
        break;
      case 'step':
        step = parseNumberBound(raw);
        break;
      case 'group':
        group = unquote(raw);
        break;
      case 'inline':
        // input.text_area has no inline parameter.
        if (fn !== 'text_area') inline = unquote(raw);
        break;
      case 'tooltip':
        tooltip = unquote(raw);
        break;
      case 'display':
        display = parseDisplay(raw);
        break;
      case 'confirm':
        // input() has no confirm parameter.
        if (fn !== 'input') confirm = parseBoolLiteral(raw);
        break;
      case 'active':
        // Not carried: active needs a resolved engine boolean.
        break;
    }
  };

  let positionalIndex = 0;
  for (const entry of entries) {
    if (entry.key) {
      assign(entry.key, entry.raw);
      continue;
    }
    const name = names[positionalIndex];
    positionalIndex += 1;
    if (name) assign(name, entry.raw);
  }

  const resolved =
    fn === 'input'
      ? parseGenericDefval(defvalRaw ?? '')
      : { type: fn, value: parseDefval(fn, defvalRaw ?? '') };
  const value = defvalRaw === undefined ? defaultDefval(fn, options) : resolved.value;
  if (!titleProvided) title = varName;

  const input: PineInputDecl = {
    id: '',
    varName,
    title: title ?? '',
    titleProvided,
    type: resolved.type,
    value,
    defval: value,
  };
  if (options && options.length > 0) {
    input.options = options;
    if (fn === 'enum' && enums) {
      const titles = enumOptionTitles(options, enums);
      if (titles) input.optionTitles = titles;
    }
  }
  if (min !== undefined) input.min = min;
  if (max !== undefined) input.max = max;
  if (step !== undefined && step > 0) input.step = step;
  if (group !== undefined) input.group = group;
  if (inline !== undefined) input.inline = inline;
  if (tooltip !== undefined) input.tooltip = tooltip;
  if (display !== undefined) input.display = display;
  if (confirm !== undefined) input.confirm = confirm;
  return { input, end: close + 1 };
}

/** Collect `input.*` declarations, in source order. Never throws. */
function collectInputs(body: string): PineInputDecl[] {
  const inputs: PineInputDecl[] = [];
  const enums = parseEnumDeclarations(body);
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const assign = /^([A-Za-z_]\w*)\s*(?::=|=)\s*(.+)$/.exec(line);
    if (assign?.[2]) {
      const inline = parseInputCall(assign[2].trim(), assign[1]!, enums);
      if (inline && inline.end === assign[2].trim().length) {
        inputs.push(inline.input);
        continue;
      }
    }
    const bare = parseInputCall(line, '', enums);
    if (bare && bare.end === line.length) inputs.push(bare.input);
  }
  inputs.forEach((input, index) => {
    input.id = declarationId(index, input.varName);
  });
  return inputs;
}

function coerceOverride(decl: PineInputDecl, value: unknown): Scalar | undefined {
  if (decl.options && decl.options.length > 0) {
    const text =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : undefined;
    if (text === undefined || !decl.options.includes(text)) return undefined;
    if (decl.type === 'int' || decl.type === 'time') {
      const n = Number(text);
      return Number.isFinite(n) ? Math.trunc(n) : undefined;
    }
    if (decl.type === 'float' || decl.type === 'price') {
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
  if (decl.type === 'int' || decl.type === 'time') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.trunc(value);
    }
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      return Math.trunc(Number(value));
    }
    return undefined;
  }
  if (decl.type === 'float' || decl.type === 'price') {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return undefined;
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return undefined;
}

function applyOverrides(decls: PineInputDecl[], overrides?: Record<string, unknown>): void {
  if (!overrides) return;
  for (const decl of decls) {
    if (!Object.hasOwn(overrides, decl.title)) continue;
    const next = coerceOverride(decl, overrides[decl.title]);
    if (next === undefined) continue;
    decl.value = next;
  }
}

function toPublicInputs(inputs: PineInputDecl[]): PineInputDecl[] {
  return inputs.map((input) => {
    const pub: PineInputDecl = {
      id: input.id,
      varName: input.varName,
      title: input.title,
      titleProvided: input.titleProvided,
      type: input.type,
      value: input.value,
      defval: input.defval,
    };
    if (input.options && input.options.length > 0) pub.options = input.options;
    if (input.optionTitles && Object.keys(input.optionTitles).length > 0) {
      pub.optionTitles = input.optionTitles;
    }
    if (typeof input.min === 'number') pub.min = input.min;
    if (typeof input.max === 'number') pub.max = input.max;
    if (typeof input.step === 'number') pub.step = input.step;
    if (input.group !== undefined) pub.group = input.group;
    if (input.inline !== undefined) pub.inline = input.inline;
    if (input.tooltip !== undefined) pub.tooltip = input.tooltip;
    if (input.display !== undefined) pub.display = input.display;
    if (input.confirm !== undefined) pub.confirm = input.confirm;
    if (input.active !== undefined) pub.active = input.active;
    return pub;
  });
}

/** Input declarations for the chart form. Empty when the script has none. */
export function declarePineInputs(
  script: string,
  overrides?: Record<string, unknown>,
): PineInputDecl[] {
  try {
    const decls = collectInputs(stripNoise(script));
    applyOverrides(decls, overrides);
    return toPublicInputs(decls);
  } catch {
    return [];
  }
}
