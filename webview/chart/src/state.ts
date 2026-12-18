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
 * Pure chart webview reducer — apply chart.init / chart.full / chart.delta.
 * Bar wire shape matches host mock: `{ time, open, high, low, close, volume? }`
 * (also accepts short keys t/o/h/l/c/v).
 *
 * Seq gap on `chart.delta` → `requestReload: true` (post `chart.requestReload`).
 */

import {
  normalizeStrategy,
  type StrategyTradeView,
  type StrategyView,
} from '../../../src/shared/strategy-view';

export { normalizeStrategy };
export type { StrategyTradeView, StrategyView };

export interface ChartBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type UserDrawingTool = 'trendline' | 'ray' | 'arrow' | 'rect' | 'ellipse' | 'hline' | 'vline' | 'text';
export const USER_DRAWING_TOOLS: readonly UserDrawingTool[] = ['trendline', 'ray', 'arrow', 'rect', 'ellipse', 'hline', 'vline', 'text'];
/** Points per tool (hline/vline/text commit a single anchor point). */
export const USER_DRAWING_ARITY: Record<UserDrawingTool, number> = {
  trendline: 2,
  ray: 2,
  arrow: 2,
  rect: 2,
  ellipse: 2,
  hline: 1,
  vline: 1,
  text: 1,
};

/** User-committed drawing (mirrors host CommittedDrawing). */
export interface UserDrawing {
  id: string;
  tool: UserDrawingTool;
  points: Array<{ time: number; price: number }>;
  /** Text drawings only: the label to paint. */
  text?: string;
  /** Optional hex stroke/fill color (`#rgb`, `#rrggbb`, or `#rrggbbaa`). */
  color?: string;
  /** Optional stroke width, clamped to 1–4. */
  width?: number;
}

const USER_DRAWING_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function normalizeUserDrawingColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return USER_DRAWING_COLOR_RE.test(value) ? value.toLowerCase() : undefined;
}

function normalizeUserDrawingWidth(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.min(4, Math.max(1, Math.round(raw * 2) / 2));
}

export interface ChartPlugins {
  source?: string;
  stream?: string;
  engine?: string;
  storage?: string;
}

/** Paint kind — Pine plot() style + engine visual kinds. */
export type PlotPaintKind =
  | 'line'
  | 'histogram'
  | 'step'
  | 'area'
  | 'hline'
  | 'bgcolor'
  | 'barcolor'
  | 'shape'
  | 'fill'
  | 'plotbar'
  | 'plotcandle';

/**
 * Subpane target for a plot (chart v1).
 * `plot_meta.pane` / `paneHint` may set this explicitly (`price`|`volume`|`oscillator`).
 */
export type ChartPaneTarget = 'price' | 'volume' | 'oscillator';

/** One overlay aligned to candle times (Pine `plot` / named `series`). */
export type ChartPlotLine = {
  id: string;
  values: (number | null)[];
  kind: PlotPaintKind;
  color?: string;
  linewidth?: number;
  histbase?: number;
  location?: string;
  text?: string;
  char?: string;
  /** Per-bar color (line-like plots, bgcolor, barcolor, shape, OHLC). */
  colors?: (string | null)[];
  /** Pine `style_linebr` / `style_areabr`: an internal `na` breaks the stroke. */
  breakNa?: boolean;
  /** Pine `plot.linestyle_*` / `hline.style_*` (solid / dashed / dotted). */
  linestyle?: string;
  /** Pine `plot(..., offset=)` — bars to shift (positive = future). */
  offset?: number;
  /** Pine `plot(..., show_last=)` — keep only the last N bars. */
  showLast?: number;
  /** `fill(plot1, plot2)` edge titles. */
  plot1?: string;
  plot2?: string;
  /** Lower fill edge (upper is `values`). */
  fillLower?: (number | null)[];
  /** `plotbar` / `plotcandle` OHLC siblings (close is `values`). */
  open?: (number | null)[];
  high?: (number | null)[];
  low?: (number | null)[];
  wickcolor?: string;
  bordercolor?: string;
  /** Explicit pane from `plot_meta.pane` / `paneHint` (optional). */
  pane?: ChartPaneTarget;
  /** Engine plot title (`plot_meta.title`). Series id is often a generic `plot`. */
  title?: string;
};

/** Engine `line` / `label` / `box` / `table` (not user trendlines). */
export interface EngineDrawing {
  type: string;
  t1?: number;
  p1?: number;
  t2?: number;
  p2?: number;
  t3?: number;
  p3?: number;
  t4?: number;
  p4?: number;
  color?: string;
  bgcolor?: string;
  width?: number;
  text?: string;
  textcolor?: string;
  style?: string;
  points?: Array<{ time: number; price: number }>;
  position?: string;
  rows?: number;
  columns?: number;
  cells?: Array<Record<string, unknown>>;
}

export interface ChartInputDef {
  /** Stable declaration id: index plus variable name when one exists. */
  id: string;
  /** Assignment target; empty for a bare `input.*()` call. */
  varName: string;
  title: string;
  /** True when `title` was supplied, including an explicit `""`. */
  titleProvided: boolean;
  type: string;
  value: unknown;
  defval?: unknown;
  /** Allowed values for `input.enum`, `input.string(..., options=)`, and source. */
  options?: string[];
  /**
   * Enum member titles keyed by option value. Present only when every option
   * resolved (parser output or `{value,title}` pairs); otherwise absent and
   * the row must show raw identifiers plus an "enum titles unavailable" note.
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
}

export type InputWidget =
  | { kind: 'check' }
  | { kind: 'number'; step: string; min?: number; max?: number }
  | { kind: 'select'; options: string[] }
  | { kind: 'color' }
  | { kind: 'text' };

const SOURCE_OPTIONS = ['open', 'high', 'low', 'close', 'volume'] as const;

interface OptionList {
  values: string[];
  /** Present only when every option carried a title (all-or-nothing). */
  titles?: Record<string, string>;
}

function optionList(raw: unknown): OptionList | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values: string[] = [];
  const titles: Record<string, string> = {};
  let titleCount = 0;
  for (const item of raw) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      const text = String(item).trim();
      if (text) values.push(text);
      continue;
    }
    if (!isPlainObject(item)) continue;
    const v = item.value;
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    const text = String(v).trim();
    if (!text) continue;
    values.push(text);
    if (typeof item.title === 'string' && item.title.trim()) {
      titles[text] = item.title;
      titleCount += 1;
    }
  }
  // An explicit empty array means "the engine supplied no options" (e.g.
  // input.source unavailable), not "no options field". Preserve that signal.
  if (values.length === 0) return raw.length === 0 ? { values: [] } : undefined;
  // All-or-nothing: partial titles would silently pass raw identifiers off as titles.
  if (titleCount === values.length) return { values, titles };
  return { values };
}

const TIMEFRAME_TOKEN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

/** The chart timeframe token from `chart.init` (e.g. `1h`). Undefined when absent/invalid. */
export function normalizeTimeframe(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim();
  return TIMEFRAME_TOKEN.test(t) ? t : undefined;
}

/**
 * Dropdown values for `input.timeframe` rows without declared options.
 * Returns undefined when the host sent nothing usable (callers fall back to a
 * free-text field); otherwise trims, drops invalid tokens, dedupes preserving order.
 */
export function normalizeTimeframeOptions(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (!TIMEFRAME_TOKEN.test(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Sidecar `{ optionValue: title }` map from a host/engine payload. */
function optionTitlesMap(raw: unknown): Record<string, string> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim() && key.trim()) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Labels for an enum dropdown. `titled` is true only when every option has a
 * resolved title; otherwise callers render raw values and must say so.
 */
export function enumOptionLabels(
  options: readonly string[],
  titles?: Record<string, string>,
): { labels: string[]; titled: boolean } {
  const titled =
    options.length > 0 &&
    titles !== undefined &&
    options.every((option) => typeof titles[option] === 'string' && titles[option]!.length > 0);
  if (!titled || titles === undefined) return { labels: [...options], titled: false };
  return { labels: options.map((option) => titles[option]!), titled: true };
}

function finiteBound(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return undefined;
}

/**
 * Declared options pass through verbatim. An out-of-list `defval` is never
 * silently appended — the declaration is invalid and renders the
 * invalid-declaration row (see `isInvalidDeclaration`).
 */

/** `#rgb` / `#rrggbb` / `#rrggbbaa` for the color control. Anything else is not a color widget. */
export function inputColorValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(text);
  if (short?.[1]) {
    const [r, g, b] = short[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const full = /^#([0-9a-fA-F]{6})$/.exec(text);
  if (full?.[1]) return `#${full[1].toLowerCase()}`;
  const alpha = /^#([0-9a-fA-F]{8})$/.exec(text);
  if (alpha?.[1]) return `#${alpha[1].toLowerCase()}`;
  return undefined;
}

/** Which control the input pane should paint for one declaration. */
export function inputWidget(
  def: Pick<ChartInputDef, 'type' | 'value' | 'options' | 'min' | 'max' | 'step'>,
): InputWidget {
  const type = def.type.toLowerCase();
  const options = def.options ?? [];
  if (type === 'bool' || type === 'boolean') return { kind: 'check' };
  if (type === 'source') {
    return { kind: 'select', options: [...(options.length > 0 ? options : SOURCE_OPTIONS)] };
  }
  if ((type === 'enum' || type === 'options' || options.length > 0) && options.length > 0) {
    return { kind: 'select', options: [...options] };
  }
  if (type === 'color' || type === 'colour') {
    return inputColorValue(def.value) ? { kind: 'color' } : { kind: 'text' };
  }
  if (type === 'int' || type === 'integer' || type === 'float' || type === 'number' || type === 'double') {
    const step =
      def.step !== undefined && def.step > 0
        ? String(def.step)
        : type === 'int' || type === 'integer'
          ? '1'
          : 'any';
    return {
      kind: 'number',
      step,
      ...(def.min !== undefined ? { min: def.min } : {}),
      ...(def.max !== undefined ? { max: def.max } : {}),
    };
  }
  return { kind: 'text' };
}

/* ------------------------------------------------------------------------
 * Inputs modal: grouping, inline rows, color helpers, validation (P0-B).
 * Pure functions — no DOM. Used by the webview renderer and unit tests.
 * ---------------------------------------------------------------------- */

function metaScalar(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) {
    return value.map(metaScalar).filter((part) => part !== '').join(', ');
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Extra per-input info for the dialog's details overlay (TradingView shows
 * none of this): declaration type, default, range/step, option count, group,
 * inline key, display mode, and the confirm flag. Joined with ` · `.
 */
export function inputMetaLine(def: ChartInputDef): string {
  const parts: string[] = [];
  const type = String(def.type ?? '').trim();
  if (type) parts.push(type);
  const defval = metaScalar(def.defval ?? def.value);
  if (defval !== '') parts.push(`default ${defval}`);
  const min = typeof def.min === 'number' && Number.isFinite(def.min) ? def.min : undefined;
  const max = typeof def.max === 'number' && Number.isFinite(def.max) ? def.max : undefined;
  if (min !== undefined && max !== undefined) parts.push(`range ${min}–${max}`);
  else if (min !== undefined) parts.push(`min ${min}`);
  else if (max !== undefined) parts.push(`max ${max}`);
  if (typeof def.step === 'number' && Number.isFinite(def.step) && def.step > 0) {
    parts.push(`step ${def.step}`);
  }
  const optionCount = Array.isArray(def.options) ? def.options.length : 0;
  if (optionCount > 0) parts.push(`${optionCount} option${optionCount === 1 ? '' : 's'}`);
  const group = typeof def.group === 'string' ? def.group.trim() : '';
  if (group) parts.push(`group ${group}`);
  const inline = typeof def.inline === 'string' ? def.inline.trim() : '';
  if (inline) parts.push(`inline ${inline}`);
  const display = typeof def.display === 'string' ? def.display.trim() : '';
  if (display && display !== 'all') parts.push(`display ${display}`);
  if (def.confirm === true) parts.push('confirm');
  return parts.join(' · ');
}

export interface InputSection {
  /** Group heading text; `''` for the ungrouped leading section. */
  group: string;
  defs: ChartInputDef[];
}

/**
 * Group declarations into render sections.
 *
 * One section per distinct non-empty `group` string (case-sensitive), in order
 * of first appearance; inputs inside a section keep declaration order.
 * Ungrouped inputs (missing/empty/whitespace-only `group`) form a leading
 * unheaded section, also in declaration order. When no definition carries a
 * group, the result is a single section with `group: ''` — callers may render
 * it as flat rows (current visual).
 */
export function groupInputs(defs: readonly ChartInputDef[]): InputSection[] {
  const ungrouped: ChartInputDef[] = [];
  const byGroup = new Map<string, ChartInputDef[]>();
  for (const def of defs) {
    const raw = typeof def.group === 'string' ? def.group : '';
    const key = raw.trim() === '' ? '' : raw;
    if (key === '') {
      ungrouped.push(def);
      continue;
    }
    const bucket = byGroup.get(key);
    if (bucket) bucket.push(def);
    else byGroup.set(key, [def]);
  }
  const sections: InputSection[] = [];
  if (ungrouped.length > 0) sections.push({ group: '', defs: ungrouped });
  for (const [group, groupDefs] of byGroup) sections.push({ group, defs: groupDefs });
  return sections;
}

/**
 * Indices of declarations whose non-empty `title` collides with another
 * declaration's. The engine-facing title→value map keeps the first
 * declaration for a duplicated title, so every declaration in a colliding set
 * is flagged so the UI can mark the rows. Empty titles are excluded — they
 * are not engine-addressable and never collide.
 */
export function duplicateTitleIndices(defs: readonly ChartInputDef[]): Set<number> {
  const byTitle = new Map<string, number[]>();
  defs.forEach((def, index) => {
    const title = typeof def.title === 'string' ? def.title : '';
    if (title === '') return;
    const bucket = byTitle.get(title);
    if (bucket) bucket.push(index);
    else byTitle.set(title, [index]);
  });
  const out = new Set<number>();
  for (const indices of byTitle.values()) {
    if (indices.length < 2) continue;
    for (const index of indices) out.add(index);
  }
  return out;
}

/**
 * Split one section's definitions into display rows. A non-empty `inline`
 * string merges declarations onto one row (case-sensitive). The row's
 * position is fixed by the first declaration carrying the key; declarations
 * keep declaration order inside the row. `inline` of `''`/undefined never
 * groups. A row of one renders as a normal row.
 */
export function inlineRows(defs: readonly ChartInputDef[]): ChartInputDef[][] {
  const rows: ChartInputDef[][] = [];
  const rowByInline = new Map<string, number>();
  for (const def of defs) {
    const key = typeof def.inline === 'string' && def.inline !== '' ? def.inline : undefined;
    if (key === undefined) {
      rows.push([def]);
      continue;
    }
    const existing = rowByInline.get(key);
    if (existing !== undefined) {
      rows[existing]?.push(def);
    } else {
      rowByInline.set(key, rows.length);
      rows.push([def]);
    }
  }
  return rows;
}

/** Split a 3/6/8-digit hex color into its 6-digit body and alpha byte (default `ff`). */
export function splitHexColor(value: string): { hex: string; alpha: string } | null {
  const normalized = inputColorValue(value);
  if (!normalized) return null;
  if (normalized.length === 7) return { hex: normalized, alpha: 'ff' };
  return { hex: normalized.slice(0, 7), alpha: normalized.slice(7) };
}

/** Pine-style transparency (0 = opaque, 100 = fully transparent) for an alpha byte. */
export function alphaHexToTransparency(alpha: string): number {
  const byte = Number.parseInt(alpha, 16);
  if (!Number.isFinite(byte)) return 0;
  return Math.round(((255 - byte) / 255) * 100);
}

/** Alpha hex byte for a 0–100 transparency percentage (clamped; NaN → opaque). */
export function transparencyToAlphaHex(transparency: number): string {
  const t = Number.isFinite(transparency) ? Math.min(100, Math.max(0, transparency)) : 0;
  return Math.round(((100 - t) * 255) / 100)
    .toString(16)
    .padStart(2, '0');
}

/** Compose the stored `#rrggbbaa` value from a 6-digit hex and a transparency percentage. */
export function composeColorValue(hex: string, transparency: number): string | null {
  const base = inputColorValue(hex);
  if (!base) return null;
  return `${base.slice(0, 7)}${transparencyToAlphaHex(transparency)}`;
}

export type InputValidationCode =
  | 'invalid-declaration'
  | 'number'
  | 'integer'
  | 'min'
  | 'max'
  | 'step'
  | 'options'
  | 'session'
  | 'length'
  | 'time';

export interface InputValidationError {
  code: InputValidationCode;
  message: string;
}

const MAX_STRING_LENGTH = 40_960;
const SESSION_RE = /^([01]\d|2[0-3])[0-5]\d-([01]\d|2[0-3])[0-5]\d$/;

/** True when the declaration itself is broken: a `defval` outside its own `options`. */
export function isInvalidDeclaration(def: Pick<ChartInputDef, 'options' | 'defval'>): boolean {
  const options = Array.isArray(def.options) && def.options.length > 0 ? def.options : undefined;
  return options !== undefined && def.defval !== undefined && !optionMatches(options, def.defval);
}

function optionMatches(options: readonly string[], value: unknown): boolean {
  const text = value === null || value === undefined ? '' : String(value);
  return options.some((option) => String(option) === text);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function rangeChecked(
  def: Pick<ChartInputDef, 'min' | 'max' | 'step'>,
  n: number,
  err: (code: InputValidationCode, message: string) => InputValidationError,
): InputValidationError | null {
  if (def.min !== undefined && n < def.min) return err('min', `Minimum is ${def.min}.`);
  if (def.max !== undefined && n > def.max) return err('max', `Maximum is ${def.max}.`);
  if (def.step !== undefined && def.step > 0) {
    const base = def.min ?? 0;
    const ratio = (n - base) / def.step;
    if (Math.abs(ratio - Math.round(ratio)) > 1e-9) return err('step', `Use steps of ${def.step}.`);
  }
  return null;
}

/**
 * Validate one draft value against its declaration. Returns an error code and
 * the exact user-facing message, or null when valid. Never coerces or clamps.
 *
 * Rules (spec §6.6): a declaration whose `defval` is not among its `options`
 * is invalid regardless of the draft (read-only row). `options` are a closed
 * list and take precedence over min/max/step (Pine forbids combining them).
 */
export function validateInput(def: ChartInputDef, value: unknown): InputValidationError | null {
  const err = (code: InputValidationCode, message: string): InputValidationError => ({
    code,
    message,
  });
  const type = def.type.toLowerCase();
  const options = Array.isArray(def.options) && def.options.length > 0 ? def.options : undefined;
  if (isInvalidDeclaration(def)) {
    return err('invalid-declaration', "This input's default is not valid for its options.");
  }
  if (options && type !== 'bool' && type !== 'boolean') {
    return optionMatches(options, value)
      ? null
      : err('options', 'Choose one of the listed values.');
  }
  switch (type) {
    case 'int':
    case 'integer': {
      const n = toFiniteNumber(value);
      if (n === null) return err('number', 'Enter a number.');
      if (!Number.isInteger(n)) return err('integer', 'Use a whole number.');
      return rangeChecked(def, n, err);
    }
    case 'float':
    case 'double':
    case 'number':
    case 'price': {
      const n = toFiniteNumber(value);
      if (n === null) return err('number', 'Enter a number.');
      return rangeChecked(def, n, err);
    }
    case 'string':
    case 'text_area': {
      const text = typeof value === 'string' ? value : value == null ? '' : String(value);
      if (text.length > MAX_STRING_LENGTH) return err('length', 'Limit is 40,960 characters.');
      return null;
    }
    case 'session': {
      const text = typeof value === 'string' ? value.trim() : '';
      return SESSION_RE.test(text)
        ? null
        : err('session', 'Use hhmm-hhmm, for example 0600-1700.');
    }
    case 'time': {
      if (toFiniteNumber(value) === null) return err('time', 'Enter a valid date and time.');
      return null;
    }
    default:
      return null;
  }
}

export interface ChartViewState {
  seriesKey: string;
  theme: string;
  panes: unknown;
  bars: ChartBar[];
  /** User drawings from chart.init / user-shaped chart.full batches. */
  drawings: UserDrawing[];
  /** Engine drawings (line/label/box/table) — never wipe user trendlines. */
  engineDrawings: EngineDrawing[];
  /** Script plots from `chart.full` (painted as LWC overlays by kind). */
  plots: ChartPlotLine[];
  seq: number;
  ready: boolean;
  /** Active plugin ids (HUD chips); omitted until chart.init / host.run.status. */
  plugins?: ChartPlugins;
  inputs: ChartInputDef[];
  /** Strategy report from the last run paint (trades/equity/stats). Undefined until one arrives. */
  strategy?: StrategyView;
  times?: number[];
  window?: { fromBar?: number; toBar?: number; bars?: number; totalBars?: number };
  alertsCount: number;
  /** Bar debugger cursor (overlay). `null` = hidden. */
  debugBarIndex: number | null;
  /** Static lookahead grep from chart.full (P8). */
  lookahead?: {
    static: true;
    tainted: boolean;
    hits: Array<{ kind: string; line: number; col: number; text: string }>;
    note?: string;
  };
  /**
   * Last host-reported error (e.g. `HISTORY_FETCH` when venue bars fail).
   * Cleared by `chart.init` / `chart.full` — i.e. any successful (re)paint.
   */
  hostError?: { code: string; message: string };
  /**
   * Script-level `overlay` from `chart.full`.
   * Undefined when this paint did not carry the flag (bars-only keeps the previous study).
   */
  overlay?: boolean;
  /** Engine script name from `chart.full` (`script_name`). One study per chart. */
  scriptName?: string;
  /** Chart timeframe (`chart.init.timeframe`), e.g. `1h`. Undefined until first init. */
  timeframe?: string;
  /** Host-provided `input.timeframe` dropdown values (`chart.init.timeframeOptions`). */
  timeframeOptions?: string[];
  /** Last applied message family — lets the painter avoid refitting on live deltas. */
  lastUpdate?: 'init' | 'full' | 'delta';
}

/** Outcome of one host message — gap sets `requestReload`. */
export type ChartReduceOutcome = {
  state: ChartViewState;
  /** Webview should post `chart.requestReload` (seq gap / unsafe delta). */
  requestReload: boolean;
};

export function initialChartState(): ChartViewState {
  return {
    seriesKey: '',
    theme: '',
    panes: null,
    bars: [],
    drawings: [],
    engineDrawings: [],
    plots: [],
    seq: 0,
    ready: false,
    inputs: [],
    alertsCount: 0,
    debugBarIndex: null,
    lookahead: undefined,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sampleToNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (isPlainObject(raw)) {
    return num(raw.value) ?? num(raw.v) ?? num(raw.close);
  }
  return null;
}

function numericColumn(raw: unknown): (number | null)[] | null {
  if (!Array.isArray(raw)) return null;
  const values = raw.map(sampleToNumber);
  if (!values.some((v) => v !== null)) return null;
  return values;
}

function colorSample(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (isPlainObject(raw)) {
    const c = raw.color ?? raw.c;
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

function colorColumn(raw: unknown): (string | null)[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values = raw.map(colorSample);
  if (!values.some((v) => v !== null)) return undefined;
  return values;
}

function metaMap(plotMeta: unknown): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  if (isPlainObject(plotMeta)) {
    for (const [key, value] of Object.entries(plotMeta)) {
      if (isPlainObject(value)) out[key] = value;
    }
  } else if (Array.isArray(plotMeta)) {
    plotMeta.forEach((entry, i) => {
      if (!isPlainObject(entry)) return;
      const id =
        typeof entry.title === 'string'
          ? entry.title
          : typeof entry.id === 'string'
            ? entry.id
            : `plot${i}`;
      out[id] = entry;
    });
  }
  return out;
}

/** Map engine `kind` + Pine `style` onto an LWC paint kind. */
export function resolvePlotPaintKind(meta?: Record<string, unknown>): PlotPaintKind {
  const kind = String(meta?.kind ?? meta?.type ?? 'plot').toLowerCase();
  if (kind === 'hline') return 'hline';
  if (kind === 'bgcolor') return 'bgcolor';
  if (kind === 'barcolor') return 'barcolor';
  if (kind === 'fill') return 'fill';
  if (kind === 'plotbar') return 'plotbar';
  if (kind === 'plotcandle') return 'plotcandle';
  if (kind === 'plotshape' || kind === 'plotchar' || kind === 'plotarrow' || kind === 'shape') {
    return 'shape';
  }
  const style = String(meta?.style ?? '')
    .toLowerCase()
    .replace(/^plot\.style_/, '')
    .replace(/^style_/, '');
  if (style === 'histogram' || style === 'columns' || style === 'histogram_unscaled') {
    return 'histogram';
  }
  if (style === 'stepline' || style === 'step' || style === 'stepline_diamond') return 'step';
  if (style === 'area' || style === 'areabr' || style === 'linebr') {
    return style === 'area' || style === 'areabr' ? 'area' : 'line';
  }
  if (style === 'bars') return 'plotbar';
  if (style === 'candles') return 'plotcandle';
  return 'line';
}

function metaString(meta: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = meta?.[key];
  return typeof v === 'string' && v.trim() ? v : undefined;
}

/**
 * True when Pine `plot_meta.display` keeps a plot off the chart pane.
 * Numeric values are Pine bitfields (pane=1, data_window=2, price_scale=4,
 * status_line=8, all=15); strings are `display.*` tokens or `a + b` combos.
 */
export function plotDisplayHidesChart(display: unknown): boolean {
  if (typeof display === 'number' && Number.isFinite(display)) {
    if (display <= 0) return true;
    return (display & 1) === 0 && (display & 4) === 0;
  }
  if (typeof display === 'string') {
    const raw = display.trim().toLowerCase();
    if (!raw) return false;
    const tokens = raw
      .split(/[+|,\s]+/)
      .map((token) => token.replace(/^display\./, '').trim())
      .filter(Boolean);
    if (tokens.length === 0) return false;
    if (tokens.includes('none')) return true;
    if (tokens.includes('all')) return false;
    if (tokens.includes('pane') || tokens.includes('price_scale')) return false;
    if (tokens.every((token) => token === 'data_window' || token === 'status_line')) return true;
  }
  return false;
}

/** Normalize `plot_meta.pane` / `paneHint` onto a ChartPaneTarget. */
export function parsePlotPaneHint(raw: unknown): ChartPaneTarget | undefined {
  const s = String(raw ?? '')
    .toLowerCase()
    .trim();
  if (!s) return undefined;
  if (s === 'price' || s === 'main' || s === 'overlay') return 'price';
  if (s === 'volume' || s === 'vol') return 'volume';
  if (s === 'oscillator' || s === 'osc' || s === 'pane' || s === 'separate') return 'oscillator';
  return undefined;
}

function finishPlot(
  id: string,
  values: (number | null)[],
  meta: Record<string, unknown> | undefined,
  colors?: (string | null)[],
): ChartPlotLine {
  const plot: ChartPlotLine = { id, values, kind: resolvePlotPaintKind(meta) };
  if (meta) {
    const color = typeof meta.color === 'string' ? meta.color : undefined;
    if (color) plot.color = color;
    const lw = num(meta.linewidth);
    if (lw !== null) plot.linewidth = lw;
    const hb = num(meta.histbase);
    if (hb !== null) plot.histbase = hb;
    if (typeof meta.location === 'string') plot.location = meta.location;
    if (typeof meta.text === 'string') plot.text = meta.text;
    if (typeof meta.char === 'string') plot.char = meta.char;
    const ls = metaString(meta, 'linestyle') ?? metaString(meta, 'lineStyle');
    if (ls) plot.linestyle = ls;
    const off = num(meta.offset);
    if (off !== null) plot.offset = Math.trunc(off);
    const sl = num(meta.show_last) ?? num(meta.showLast);
    if (sl !== null) plot.showLast = Math.trunc(sl);
    const p1 = metaString(meta, 'plot1');
    const p2 = metaString(meta, 'plot2');
    if (p1) plot.plot1 = p1;
    if (p2) plot.plot2 = p2;
    const wick = metaString(meta, 'wickcolor') ?? metaString(meta, 'wickColor');
    const border = metaString(meta, 'bordercolor') ?? metaString(meta, 'borderColor');
    if (wick) plot.wickcolor = wick;
    if (border) plot.bordercolor = border;
    const title = metaString(meta, 'title')?.trim();
    if (title) plot.title = title;
    const styleRaw = String(meta.style ?? '').toLowerCase();
    if (styleRaw.includes('linebr') || styleRaw.includes('areabr')) plot.breakNa = true;
    const pane =
      parsePlotPaneHint(meta.pane) ??
      parsePlotPaneHint(meta.paneHint) ??
      parsePlotPaneHint(meta.pane_hint);
    if (pane) plot.pane = pane;
  }
  if (colors) plot.colors = colors;
  return plot;
}

function ohlcLinkedKeys(meta: Record<string, Record<string, unknown>>): Set<string> {
  const skip = new Set<string>();
  for (const [id, m] of Object.entries(meta)) {
    const kind = resolvePlotPaintKind(m);
    if (kind !== 'plotbar' && kind !== 'plotcandle') continue;
    for (const key of ['open', 'high', 'low'] as const) {
      const ref = metaString(m, key);
      if (ref && ref !== id) skip.add(ref);
    }
    skip.add(`${id}.open`);
    skip.add(`${id}.high`);
    skip.add(`${id}.low`);
  }
  return skip;
}

function seriesLookup(
  series: Record<string, unknown> | undefined,
  plots: ChartPlotLine[],
  ref?: string,
): (number | null)[] | undefined {
  if (!ref) return undefined;
  const fromPlot = plots.find((p) => p.id === ref);
  if (fromPlot?.values.some((v) => v !== null)) return fromPlot.values;
  if (!series) return undefined;
  return numericColumn(series[ref]) ?? undefined;
}

/**
 * Pine `offset` (positive = future) then `show_last` (keep last N slots).
 * Length is preserved so index zip with bars/`times` stays stable.
 */
export function applyPlotWindow<T>(
  values: readonly T[],
  offset?: number,
  showLast?: number,
): (T | null)[] {
  const n = values.length;
  const off = typeof offset === 'number' && Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const shifted: (T | null)[] = new Array(n).fill(null);
  if (off === 0) {
    for (let i = 0; i < n; i++) shifted[i] = values[i] as T;
  } else {
    for (let i = 0; i < n; i++) {
      const j = i + off;
      if (j < 0 || j >= n) continue;
      shifted[j] = values[i] as T;
    }
  }
  if (typeof showLast !== 'number' || !Number.isFinite(showLast) || showLast <= 0) {
    return shifted;
  }
  const start = Math.max(0, n - Math.trunc(showLast));
  for (let i = 0; i < start; i++) shifted[i] = null;
  return shifted;
}

/**
 * Flatten engine `plots` / `series` / `plot_meta` into overlay specs (never throws).
 * Accepts a number[], list of columns, or `{ name: number[] }` maps.
 */
export function normalizePlotLines(
  plots: unknown,
  series?: unknown,
  plotMeta?: unknown,
): ChartPlotLine[] {
  try {
    const meta = metaMap(plotMeta);
    const seriesMap = isPlainObject(series) ? series : undefined;
    const skip = ohlcLinkedKeys(meta);
    const out: ChartPlotLine[] = [];
    const seen = new Set<string>();
    const push = (id: string, raw: unknown, forceKind?: PlotPaintKind, entryTitle?: string): void => {
      const key = id.trim() || `plot${out.length}`;
      if (seen.has(key) || key.startsWith('_') || skip.has(key)) return;
      const m = meta[key];
      if (plotDisplayHidesChart(m?.display)) return;
      const kind = forceKind ?? resolvePlotPaintKind(m);
      const colors = colorColumn(raw);
      const values =
        numericColumn(raw) ??
        ((kind === 'bgcolor' || kind === 'barcolor' || kind === 'shape') && colors
          ? colors.map(() => 1)
          : null);
      const stampTitle = (plot: ChartPlotLine): void => {
        if (plot.title || !entryTitle?.trim()) return;
        plot.title = entryTitle.trim();
      };
      if (kind === 'fill') {
        seen.add(key);
        const plot = finishPlot(key, values ?? [], m, colors);
        stampTitle(plot);
        out.push(plot);
        return;
      }
      if (!values && !colors) return;
      seen.add(key);
      const paintColors =
        kind === 'bgcolor' ||
        kind === 'barcolor' ||
        kind === 'shape' ||
        kind === 'plotbar' ||
        kind === 'plotcandle' ||
        kind === 'line' ||
        kind === 'step' ||
        kind === 'histogram' ||
        kind === 'area'
          ? colors
          : undefined;
      const plot = finishPlot(key, values ?? [], m, paintColors);
      stampTitle(plot);
      out.push(plot);
    };
    if (Array.isArray(plots)) {
      const asColumn = numericColumn(plots);
      const looksNested = plots.some((p) => Array.isArray(p) || isPlainObject(p));
      if (asColumn && !looksNested) {
        push('plot', plots);
      } else {
        plots.forEach((entry, i) => {
          if (Array.isArray(entry)) {
            push(`plot${i}`, entry);
            return;
          }
          if (isPlainObject(entry)) {
            const id =
              typeof entry.id === 'string'
                ? entry.id
                : typeof entry.title === 'string'
                  ? entry.title
                  : `plot${i}`;
            const entryTitle = typeof entry.title === 'string' ? entry.title : undefined;
            push(id, entry.values ?? entry.data ?? entry.y ?? entry, undefined, entryTitle);
          }
        });
      }
    } else if (isPlainObject(plots)) {
      for (const [key, value] of Object.entries(plots)) push(key, value);
    }
    if (seriesMap) {
      for (const [key, value] of Object.entries(seriesMap)) push(key, value);
    }
    for (const [key, m] of Object.entries(meta)) {
      if (seen.has(key) || skip.has(key) || key.startsWith('_')) continue;
      if (resolvePlotPaintKind(m) === 'fill') push(key, seriesMap?.[key], 'fill');
    }
    for (const plot of out) {
      const m = meta[plot.id];
      if (plot.kind === 'plotbar' || plot.kind === 'plotcandle') {
        const open = seriesLookup(seriesMap, out, metaString(m, 'open') ?? `${plot.id}.open`);
        const high = seriesLookup(seriesMap, out, metaString(m, 'high') ?? `${plot.id}.high`);
        const low = seriesLookup(seriesMap, out, metaString(m, 'low') ?? `${plot.id}.low`);
        if (open) plot.open = open;
        if (high) plot.high = high;
        if (low) plot.low = low;
      }
      if (plot.kind === 'fill') {
        const p1 = plot.plot1 ?? metaString(m, 'plot1');
        const p2 = plot.plot2 ?? metaString(m, 'plot2');
        const edge1 =
          seriesLookup(seriesMap, out, p1) ??
          seriesLookup(seriesMap, out, `${plot.id}.plot1`) ??
          seriesLookup(seriesMap, out, `${plot.id}.upper`);
        const edge2 =
          seriesLookup(seriesMap, out, p2) ??
          seriesLookup(seriesMap, out, `${plot.id}.plot2`) ??
          seriesLookup(seriesMap, out, `${plot.id}.lower`);
        if (edge1) plot.values = edge1;
        if (edge2) plot.fillLower = edge2;
        if (p1) plot.plot1 = p1;
        if (p2) plot.plot2 = p2;
      }
    }
    return out.filter((p) => {
      if (p.kind === 'fill') {
        return p.values.some((v) => v !== null) && (p.fillLower?.some((v) => v !== null) ?? false);
      }
      return true;
    });
  } catch {
    return [];
  }
}

export function normalizeEngineDrawings(raw: unknown): EngineDrawing[] {
  try {
    if (!Array.isArray(raw)) return [];
    const out: EngineDrawing[] = [];
    for (const entry of raw) {
      if (!isPlainObject(entry)) continue;
      if (typeof entry.tool === 'string') continue;
      const type = String(entry.type ?? entry.kind ?? '').trim().toLowerCase();
      if (!type) continue;
      const d: EngineDrawing = { type };
      for (const k of ['t1', 'p1', 't2', 'p2', 't3', 'p3', 't4', 'p4', 'width'] as const) {
        const n = num(entry[k]);
        if (n !== null) (d as unknown as Record<string, unknown>)[k] = n;
      }
      if (typeof entry.color === 'string') d.color = entry.color;
      if (typeof entry.bgcolor === 'string') d.bgcolor = entry.bgcolor;
      if (typeof entry.text === 'string') d.text = entry.text;
      if (typeof entry.textcolor === 'string') d.textcolor = entry.textcolor;
      if (typeof entry.style === 'string') d.style = entry.style;
      if (typeof entry.position === 'string') d.position = entry.position;
      const rows = num(entry.rows);
      if (rows !== null) d.rows = rows;
      const cols = num(entry.columns);
      if (cols !== null) d.columns = cols;
      if (Array.isArray(entry.points)) {
        const pts: Array<{ time: number; price: number }> = [];
        for (const p of entry.points) {
          if (!isPlainObject(p)) continue;
          const time = num(p.time) ?? num(p.t);
          const price = num(p.price) ?? num(p.p);
          if (time === null || price === null) continue;
          pts.push({ time, price });
        }
        if (pts.length) d.points = pts;
      }
      if (Array.isArray(entry.cells)) {
        d.cells = entry.cells.filter((c) => isPlainObject(c)) as Array<Record<string, unknown>>;
      }
      out.push(d);
    }
    return out;
  } catch {
    return [];
  }
}

function inputDisplay(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim();
  if (!text) return undefined;
  return text.startsWith('display.') ? text.slice('display.'.length) : text;
}

function inputId(index: number, varName: string): string {
  return varName ? `input-${index}-${varName}` : `input-${index}`;
}

export function normalizeInputs(raw: unknown): ChartInputDef[] {
  try {
    const out: ChartInputDef[] = [];
    if (Array.isArray(raw)) {
      raw.forEach((entry, index) => {
        if (!isPlainObject(entry)) return;
        const varName = String(entry.varName ?? entry.var_name ?? '').trim();
        const hasTitle = typeof entry.title === 'string';
        const title =
          typeof entry.title === 'string'
            ? entry.title
            : varName || String(entry.id ?? '');
        const titleProvided =
          typeof entry.titleProvided === 'boolean'
            ? entry.titleProvided
            : typeof entry.title_provided === 'boolean'
              ? entry.title_provided
              : hasTitle;
        const rawId = typeof entry.id === 'string' ? entry.id.trim() : '';
        const def: ChartInputDef = {
          id: rawId || inputId(index, varName),
          varName,
          title,
          titleProvided,
          type: String(entry.type ?? 'any'),
          value: entry.value ?? entry.defval ?? entry.default,
          defval: entry.defval ?? entry.default,
        };
        const parsed = optionList(entry.options ?? entry.enum ?? entry.choices ?? entry.values);
        if (parsed) {
          def.options = parsed.values;
          // Engine/host may send titles inline ({value,title} entries) or as a sidecar map.
          const sidecar = optionTitlesMap(entry.optionTitles);
          const titles = parsed.titles ?? sidecar;
          if (titles && parsed.values.every((v) => typeof titles[v] === 'string')) {
            def.optionTitles = { ...titles };
          }
        }
        const min = finiteBound(entry.min ?? entry.minval);
        const max = finiteBound(entry.max ?? entry.maxval);
        const step = finiteBound(entry.step);
        if (min !== undefined) def.min = min;
        if (max !== undefined) def.max = max;
        if (step !== undefined && step > 0) def.step = step;
        if (typeof entry.group === 'string') def.group = entry.group;
        if (typeof entry.inline === 'string') def.inline = entry.inline;
        if (typeof entry.tooltip === 'string') def.tooltip = entry.tooltip;
        const display = inputDisplay(entry.display);
        if (display) def.display = display;
        if (typeof entry.confirm === 'boolean') def.confirm = entry.confirm;
        if (typeof entry.active === 'boolean') def.active = entry.active;
        out.push(def);
      });
      return out;
    }
    if (isPlainObject(raw)) {
      let index = 0;
      for (const [title, value] of Object.entries(raw)) {
        const type =
          value === null || value === undefined
            ? 'any'
            : typeof value === 'number' && Number.isInteger(value)
              ? 'int'
              : typeof value;
        out.push({
          id: inputId(index, ''),
          varName: '',
          title,
          titleProvided: true,
          type,
          value,
          defval: value,
        });
        index += 1;
      }
    }
    return out;
  } catch {
    return [];
  }
}


export function normalizeWindow(
  raw: unknown,
): { fromBar?: number; toBar?: number; bars?: number; totalBars?: number } | undefined {
  if (!isPlainObject(raw)) return undefined;
  const fromBar = num(raw.fromBar) ?? num(raw.from_bar);
  const toBar = num(raw.toBar) ?? num(raw.to_bar);
  const bars = num(raw.bars);
  const totalBars = num(raw.totalBars) ?? num(raw.total_bars);
  if (fromBar === null && toBar === null && bars === null && totalBars === null) return undefined;
  const out: { fromBar?: number; toBar?: number; bars?: number; totalBars?: number } = {};
  if (fromBar !== null) out.fromBar = fromBar;
  if (toBar !== null) out.toBar = toBar;
  if (bars !== null) out.bars = bars;
  if (totalBars !== null) out.totalBars = totalBars;
  return out;
}

const barTimeSets = new WeakMap<readonly ChartBar[], Set<number>>();

/** One linear scan per bars array. `plotTimeAt` must not call `some` per point. */
function barTimeSet(bars: readonly ChartBar[]): Set<number> {
  let set = barTimeSets.get(bars);
  if (set) return set;
  set = new Set<number>();
  bars.some((bar) => {
    set!.add(bar.time);
    return false;
  });
  barTimeSets.set(bars, set);
  return set;
}

/** Bar unix-seconds for overlay index `i` (engine `times` may be ms). */
export function plotTimeAt(i: number, bars: ChartBar[], times?: number[]): number | null {
  if (times && times.length > 0) {
    if (i < 0 || i >= times.length) return null;
    let t = times[i] ?? 0;
    if (t > 1e11) t = Math.round(t / 1000);
    if (barTimeSet(bars).has(t)) return t;
    const bar = bars[i];
    return bar ? bar.time : null;
  }
  const bar = bars[i];
  return bar ? bar.time : null;
}

/** Align a plot column to bar unix-seconds (engine `times` may be ms). */
export function plotPoints(
  bars: ChartBar[],
  values: (number | null)[],
  times?: number[],
): Array<{ time: number; value: number }> {
  const out: Array<{ time: number; value: number }> = [];
  const n = times && times.length > 0 ? Math.min(times.length, values.length) : Math.min(bars.length, values.length);
  for (let i = 0; i < n; i++) {
    const value = values[i];
    if (value === null || !Number.isFinite(value)) continue;
    const time = plotTimeAt(i, bars, times);
    if (time === null || !Number.isFinite(time)) continue;
    out.push({ time, value });
  }
  return out;
}

function normalizeDrawingPoint(raw: unknown): { time: number; price: number } | null {
  if (!isPlainObject(raw)) return null;
  const time = num(raw.time) ?? num(raw.t);
  const price = num(raw.price) ?? num(raw.p);
  if (time === null || price === null) return null;
  return { time, price };
}

/**
 * True when a drawings batch is user-tool shaped (empty or every entry has `tool`).
 * Script/engine batches omit `tool` and must not wipe user drawings.
 */
export function isUserDrawingBatch(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  if (raw.length === 0) return true;
  for (const entry of raw) {
    if (!isPlainObject(entry) || typeof entry.tool !== 'string') return false;
  }
  return true;
}

/** Keep only valid user drawings (known tool + matching point count). */
export function normalizeUserDrawings(raw: unknown): UserDrawing[] {
  try {
    if (!Array.isArray(raw)) return [];
    const out: UserDrawing[] = [];
    for (const entry of raw) {
      if (!isPlainObject(entry)) continue;
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      const tool = typeof entry.tool === 'string' ? entry.tool.trim() : '';
      if (!id || !(USER_DRAWING_TOOLS as readonly string[]).includes(tool)) continue;
      const t = tool as UserDrawingTool;
      const arity = USER_DRAWING_ARITY[t];
      if (!Array.isArray(entry.points) || entry.points.length < arity) continue;
      const points: Array<{ time: number; price: number }> = [];
      for (let i = 0; i < arity; i++) {
        const p = normalizeDrawingPoint(entry.points[i]);
        if (!p) {
          points.length = 0;
          break;
        }
        points.push(p);
      }
      if (points.length !== arity) continue;
      const drawing: UserDrawing = { id, tool: t, points };
      if (t === 'text') {
        const text = typeof entry.text === 'string' ? entry.text.trim() : '';
        if (!text) continue;
        drawing.text = text.slice(0, 512);
      }
      const color = normalizeUserDrawingColor(entry.color);
      if (color) drawing.color = color;
      const width = normalizeUserDrawingWidth(entry.width);
      if (width !== undefined) drawing.width = width;
      out.push(drawing);
    }
    return out;
  } catch {
    return [];
  }
}

export function normalizeLookahead(
  raw: unknown,
): ChartViewState['lookahead'] | undefined {
  if (!isPlainObject(raw)) return undefined;
  const hitsRaw = Array.isArray(raw.hits) ? raw.hits : [];
  const hits: Array<{ kind: string; line: number; col: number; text: string }> = [];
  for (const h of hitsRaw) {
    if (!isPlainObject(h)) continue;
    const line = num(h.line);
    const col = num(h.col);
    if (line === null || col === null) continue;
    hits.push({
      kind: typeof h.kind === 'string' ? h.kind : 'security',
      line,
      col,
      text: typeof h.text === 'string' ? h.text : '',
    });
  }
  const tainted = raw.tainted === true || hits.length > 0;
  return {
    static: true,
    tainted,
    hits,
    note: typeof raw.note === 'string' ? raw.note : undefined,
  };
}

/** Normalize one bar; returns null when OHLC/time are unusable. */
export function normalizeBar(raw: unknown): ChartBar | null {
  try {
    if (!isPlainObject(raw)) return null;
    const timeRaw = num(raw.time) ?? num(raw.t);
    const time = timeRaw === null ? null : timeRaw > 1e11 ? Math.round(timeRaw / 1000) : timeRaw;
    const open = num(raw.open) ?? num(raw.o);
    const high = num(raw.high) ?? num(raw.h);
    const low = num(raw.low) ?? num(raw.l);
    const close = num(raw.close) ?? num(raw.c);
    if (
      time === null ||
      open === null ||
      high === null ||
      low === null ||
      close === null
    ) {
      return null;
    }
    const volume = num(raw.volume) ?? num(raw.v) ?? undefined;
    const bar: ChartBar = { time, open, high, low, close };
    if (volume !== undefined) bar.volume = volume;
    return bar;
  } catch {
    return null;
  }
}

/** Replace-series normalize for chart.full.bars (skips invalid entries). */
export function normalizeBars(raw: unknown): ChartBar[] {
  try {
    if (!Array.isArray(raw)) return [];
    const out: ChartBar[] = [];
    for (const entry of raw) {
      const bar = normalizeBar(entry);
      if (bar) out.push(bar);
    }
    out.sort((a, b) => a.time - b.time);
    const deduped: ChartBar[] = [];
    for (const bar of out) {
      const prev = deduped[deduped.length - 1];
      if (prev && prev.time === bar.time) deduped[deduped.length - 1] = bar;
      else deduped.push(bar);
    }
    return deduped;
  } catch {
    return [];
  }
}

/**
 * Merge `tail` onto `bars` at `baseIndex` (slice head + concat tail).
 * Returns null when baseIndex is out of range.
 */
export function mergeBarTail(
  bars: ChartBar[],
  baseIndex: number,
  tail: ChartBar[],
): ChartBar[] | null {
  if (!Number.isFinite(baseIndex) || baseIndex < 0 || baseIndex > bars.length) {
    return null;
  }
  if (baseIndex === 0) return tail.slice();
  return bars.slice(0, baseIndex).concat(tail);
}

/**
 * Classify delta seq vs last applied seq.
 * - continuous: seq === lastSeq + 1
 * - duplicate: seq === lastSeq
 * - gap: anything else (including delta before first full)
 */
export function classifyDeltaSeq(
  lastSeq: number,
  seq: number,
): 'continuous' | 'duplicate' | 'gap' {
  if (!(typeof lastSeq === 'number' && Number.isFinite(lastSeq))) return 'gap';
  if (!(typeof seq === 'number' && Number.isFinite(seq))) return 'gap';
  if (lastSeq <= 0) return 'gap';
  if (seq === lastSeq + 1) return 'continuous';
  if (seq === lastSeq) return 'duplicate';
  return 'gap';
}

const PLUGIN_CHIP_ORDER = [
  ['source', 'src'],
  ['stream', 'stm'],
  ['engine', 'eng'],
  ['storage', 'sto'],
] as const;

/** Normalize plugin ids; unknown keys ignored. Arrays / non-objects → undefined. */
export function pickChartPlugins(raw: unknown): ChartPlugins | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: ChartPlugins = {};
  for (const [key] of PLUGIN_CHIP_ORDER) {
    const v = raw[key];
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (trimmed) out[key] = trimmed;
  }
  return out;
}

/** Chip specs stub — plugins removed in lightweight core. */
export function pluginChipSpecs(
  _plugins: ChartPlugins | undefined,
): Array<{
  kind: (typeof PLUGIN_CHIP_ORDER)[number][0];
  prefix: (typeof PLUGIN_CHIP_ORDER)[number][1];
  id: string;
}> {
  return [];
}

function applyDelta(
  state: ChartViewState,
  payload: Record<string, unknown>,
): ChartReduceOutcome {
  const seq = num(payload.seq);
  const baseIndex = num(payload.baseIndex) ?? num(payload.base_index);
  if (seq === null || baseIndex === null || !('tail' in payload)) {
    // Malformed — ignore without thrashing reload.
    return { state, requestReload: false };
  }

  const kind = classifyDeltaSeq(state.seq, seq);
  if (kind === 'duplicate') {
    return { state, requestReload: false };
  }
  if (kind === 'gap') {
    return { state, requestReload: true };
  }

  const tail = normalizeBars(payload.tail);
  const merged = mergeBarTail(state.bars, baseIndex, tail);
  if (merged === null) {
    return { state, requestReload: true };
  }
  return {
    state: { ...state, bars: merged, seq, lastUpdate: 'delta' },
    requestReload: false,
  };
}

/**
 * Apply one decoded host message. Unknown types leave state unchanged.
 * `chart.full` replaces `bars` + `seq`.
 * `chart.delta` merges `tail` at `baseIndex`; seq gap → `requestReload`.
 */
export function applyChartHostMessage(
  state: ChartViewState,
  type: string,
  payload: Record<string, unknown>,
): ChartReduceOutcome {
  try {
    if (type === 'chart.init') {
      const drawings =
        'drawings' in payload ? normalizeUserDrawings(payload.drawings) : [];
      const next: ChartViewState = {
        ...state,
        ready: true,
        // Clear prior series on re-init; chart.full (possibly empty) follows.
        bars: [],
        plots: [],
        engineDrawings: [],
        strategy: undefined,
        times: undefined,
        window: undefined,
        alertsCount: 0,
        seq: 0,
        debugBarIndex: null,
        lookahead: undefined,
        overlay: undefined,
        scriptName: undefined,
        hostError: undefined,
        drawings,
        inputs: 'inputs' in payload ? normalizeInputs(payload.inputs) : [],
        theme: typeof payload.theme === 'string' ? payload.theme : state.theme,
        seriesKey:
          typeof payload.seriesKey === 'string' ? payload.seriesKey : state.seriesKey,
        panes: 'panes' in payload ? payload.panes : state.panes,
        lastUpdate: 'init',
      };
      if ('timeframe' in payload) next.timeframe = normalizeTimeframe(payload.timeframe);
      if ('timeframeOptions' in payload) {
        next.timeframeOptions = normalizeTimeframeOptions(payload.timeframeOptions);
      }
      if ('plugins' in payload) {
        const plugins = pickChartPlugins(payload.plugins);
        if (plugins) next.plugins = plugins;
      }
      return {
        state: next,
        requestReload: false,
      };
    }
    if (type === 'chart.full') {
      const seq = num(payload.seq);
      const plotMeta = payload.plotMeta ?? payload.plot_meta;
      const hasPlotPayload =
        'plots' in payload ||
        'series' in payload ||
        'plotMeta' in payload ||
        'plot_meta' in payload;
      // A run paint carries plots, series, or strategy. Bars-only history omits them.
      const runPaint = 'plots' in payload || 'series' in payload || 'strategy' in payload;
      const next: ChartViewState = {
        ...state,
        bars: normalizeBars(payload.bars),
        plots: hasPlotPayload
          ? normalizePlotLines(payload.plots, payload.series, plotMeta)
          : state.plots,
        seq: seq === null ? state.seq : seq,
        // A paint (bars or run) means the venue/history path recovered.
        hostError: undefined,
        lastUpdate: 'full',
      };
      // Only replace user drawings when the batch is user-tool shaped.
      // A run that omits drawings, or an explicit [], drops the previous script drawings.
      if ('drawings' in payload && isUserDrawingBatch(payload.drawings)) {
        next.drawings = normalizeUserDrawings(payload.drawings);
        if (Array.isArray(payload.drawings) && payload.drawings.length === 0) {
          next.engineDrawings = [];
        }
      } else if ('drawings' in payload) {
        next.engineDrawings = normalizeEngineDrawings(payload.drawings);
      } else if (runPaint) {
        next.engineDrawings = [];
      }
      if ('inputs' in payload) next.inputs = normalizeInputs(payload.inputs);
      // A run paint (plots/series/strategy) replaces the strategy report.
      // Bars-only history paints omit those keys and must not clear it.
      if (runPaint) {
        next.strategy = 'strategy' in payload ? normalizeStrategy(payload.strategy) : undefined;
      }
      if ('times' in payload && Array.isArray(payload.times)) {
        next.times = payload.times
          .map((t) => num(t))
          .filter((t): t is number => t !== null);
      } else if ('bars' in payload) {
        // Replacing bars without times must not keep the previous run's timestamps.
        next.times = undefined;
      }
      if ('window' in payload) next.window = normalizeWindow(payload.window);
      else if (runPaint) next.window = undefined;
      if ('alerts' in payload) {
        next.alertsCount = Array.isArray(payload.alerts) ? payload.alerts.length : 0;
      } else if (runPaint) {
        next.alertsCount = 0;
      }
      if ('lookahead' in payload) {
        next.lookahead = normalizeLookahead(payload.lookahead);
      }
      // Run paints replace the study. Bars-only history omits the keys and keeps them.
      if ('overlay' in payload || runPaint) {
        next.overlay = typeof payload.overlay === 'boolean' ? payload.overlay : undefined;
      }
      if ('scriptName' in payload || 'script_name' in payload || runPaint) {
        const raw = payload.scriptName ?? payload.script_name;
        next.scriptName = typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
      }
      return { state: next, requestReload: false };
    }
    if (type === 'host.error') {
      const code = typeof payload.code === 'string' ? payload.code.trim() : '';
      const message = typeof payload.message === 'string' ? payload.message.trim() : '';
      if (!code || !message) {
        // Malformed — keep prior state; never paint a blank/garbage error.
        return { state, requestReload: false };
      }
      return { state: { ...state, hostError: { code, message } }, requestReload: false };
    }
    if (type === 'chart.delta') {
      return applyDelta(state, payload);
    }
    if (type === 'chart.drawing.apply') {
      const batch = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as { drawings?: unknown }).drawings)
          ? (payload as { drawings: unknown[] }).drawings
          : [payload];
      return {
        state: { ...state, engineDrawings: normalizeEngineDrawings(batch) },
        requestReload: false,
      };
    }
    if (type === 'host.run.status') {
      if (!('plugins' in payload)) {
        return { state, requestReload: false };
      }
      const plugins = pickChartPlugins(payload.plugins);
      if (!plugins) {
        return { state, requestReload: false };
      }
      return { state: { ...state, plugins }, requestReload: false };
    }
    if (type === 'chart.debugCursor') {
      const idx = num(payload.barIndex);
      return {
        state: { ...state, debugBarIndex: idx },
        requestReload: false,
      };
    }
    return { state, requestReload: false };
  } catch {
    return { state, requestReload: false };
  }
}

/**
 * Apply one decoded host message (state only). Prefer {@link applyChartHostMessage}
 * when the caller must honour seq-gap → `chart.requestReload`.
 */
export function reduceChartMessage(
  state: ChartViewState,
  type: string,
  payload: Record<string, unknown>,
): ChartViewState {
  return applyChartHostMessage(state, type, payload).state;
}
