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

import { errorMessage, isPlainObject } from '../shared/guards';
import { logWarn } from '../host/logger';
import type { PineInputDecl } from '../run/pine-inputs';

/** Custom editor viewType — keep in sync with package.json contributes.customEditors. */
export const CHART_VIEW_TYPE = 'axis.chart';

/** Chart workspace document schema id (design §5). */
export const CHART_SCHEMA = 'axis.chart.v1';

/**
 * Minimum historyBars after coerce. Values ≤0 normalize to the schema default
 * (not 0) so empty/negative windows fall through to setting resolution cleanly.
 */
export const HISTORY_BARS_MIN = 1;

export interface AxisChartPaneV1 {
  id: string;
  kind: string;
}

/** Persisted `*.axis.json` shape (bars stay ephemeral). */
export interface AxisChartDocV1 {
  schema: string;
  symbol: string;
  exchange: string;
  market: string;
  interval: string;
  historyBars: number;
  chartType: string;
  theme: string;
  panes: AxisChartPaneV1[];
  scripts: unknown[];
  drawings: unknown[];
  engine: string;
  source: string;
  /** Workspace-relative or absolute `.csv` OHLCV file (Pick Data). Empty = unused. */
  barsPath: string;
  /** Absolute Pine path the chart was created from (tmp-located charts resolve scripts against it). Empty = unset. */
  sourceFile?: string;
  /**
   * Unknown top-level JSON keys, in file order. Not a schema field:
   * `serializeChartDocument` writes each key back and omits this property.
   * A run that `JSON.stringify`s the doc and parses it again is restored
   * from this bag (see `takeUnknownTopLevel`).
   */
  unknownTopLevel?: Array<[string, unknown]>;
}

export type ParseChartOk = { ok: true; doc: AxisChartDocV1 };
export type ParseChartErr = { ok: false; error: string };
export type ParseChartResult = ParseChartOk | ParseChartErr;

/** Empty chart workspace used for blank / minimal JSON objects. */
export function defaultChartDocument(): AxisChartDocV1 {
  return {
    schema: CHART_SCHEMA,
    symbol: '',
    exchange: '',
    market: 'spot',
    interval: '1m',
    historyBars: 1500,
    chartType: 'candles',
    theme: 'void',
    panes: [{ id: 'price', kind: 'price' }],
    scripts: [],
    drawings: [],
    engine: 'server',
    source: '',
    barsPath: '',
    sourceFile: '',
  };
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asHistoryBars(value: unknown, fallback: number): number {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed !== '') {
      const n = Number(trimmed);
      if (Number.isFinite(n)) return asHistoryBars(n, fallback);
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // ≤0 / sub-min → schema default (fallback), never persist an empty/negative window.
    const n = Math.floor(value);
    return n < HISTORY_BARS_MIN ? fallback : n;
  }
  // Missing means "use the default". A present non-numeric value must not
  // become 1500 silently.
  if (value !== undefined) {
    let shown: string = typeof value;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      shown = String(value);
    } else {
      try {
        shown = JSON.stringify(value);
      } catch {
        shown = typeof value;
      }
    }
    logWarn(`chart document: historyBars ${shown} is not a finite number; using ${fallback}`);
  }
  return fallback;
}

function asArray(value: unknown, fallback: unknown[]): unknown[] {
  return Array.isArray(value) ? value : fallback;
}

function normalizePanes(value: unknown, fallback: AxisChartPaneV1[]): AxisChartPaneV1[] {
  if (!Array.isArray(value)) return fallback.map((p) => ({ ...p }));
  const out: AxisChartPaneV1[] = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id : '';
    const kind = typeof entry.kind === 'string' ? entry.kind : '';
    if (!id || !kind) continue;
    out.push({ id, kind });
  }
  return out.length > 0 ? out : fallback.map((p) => ({ ...p }));
}

function normalizeSchema(value: unknown): string {
  const schema = asString(value, CHART_SCHEMA).trim();
  // Unknown / empty schema → canonical v1 (loose reader; bump later with compat table).
  if (!schema || schema !== CHART_SCHEMA) return CHART_SCHEMA;
  return schema;
}

const KNOWN_CHART_KEYS = new Set([
  'schema',
  'symbol',
  'exchange',
  'market',
  'interval',
  'historyBars',
  'chartType',
  'theme',
  'panes',
  'scripts',
  'drawings',
  'engine',
  'source',
  'barsPath',
  'sourceFile',
]);

function isUnknownPair(value: unknown): value is [string, unknown] {
  return Array.isArray(value) && value.length >= 2 && typeof value[0] === 'string';
}

/** Unknown top-level keys in insertion order. Our own bag round-trips; known keys do not. */
function takeUnknownTopLevel(raw: Record<string, unknown>): Array<[string, unknown]> | undefined {
  const out: Array<[string, unknown]> = [];
  const seen = new Set<string>();
  const push = (key: string, value: unknown): void => {
    if (KNOWN_CHART_KEYS.has(key) || key === 'unknownTopLevel' || seen.has(key)) return;
    seen.add(key);
    out.push([key, value]);
  };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'unknownTopLevel' && Array.isArray(value)) {
      for (const pair of value) {
        if (isUnknownPair(pair)) push(pair[0], pair[1]);
      }
      continue;
    }
    if (!KNOWN_CHART_KEYS.has(key)) push(key, value);
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Merge a plain JSON object into a full chart doc (loose `axis.chart.v1`).
 * Missing fields take defaults. Unknown top-level keys are kept in order.
 */
export function normalizeChartDocument(raw: Record<string, unknown>): AxisChartDocV1 {
  const base = defaultChartDocument();
  const unknownTopLevel = takeUnknownTopLevel(raw);
  return {
    schema: normalizeSchema(raw.schema),
    symbol: asString(raw.symbol, base.symbol),
    exchange: asString(raw.exchange, base.exchange),
    market: asString(raw.market, base.market),
    interval: asString(raw.interval, base.interval),
    historyBars: asHistoryBars(raw.historyBars, base.historyBars),
    chartType: asString(raw.chartType, base.chartType),
    theme: asString(raw.theme, base.theme),
    panes: normalizePanes(raw.panes, base.panes),
    scripts: asArray(raw.scripts, base.scripts),
    drawings: asArray(raw.drawings, base.drawings),
    engine: asString(raw.engine, base.engine),
    source: asString(raw.source, base.source),
    barsPath: asString(raw.barsPath, base.barsPath).trim(),
    sourceFile: asString(raw.sourceFile, base.sourceFile ?? '').trim(),
    ...(unknownTopLevel ? { unknownTopLevel } : {}),
  };
}

/**
 * Parse file text (or a plain object) into a chart document. Never throws.
 * Empty / whitespace string → default doc.
 * Non-string / non-plain-object roots (arrays, null, numbers, …) → error.
 * Invalid JSON text → error (callers must not Save over a broken file silently).
 */
export function parseChartDocument(raw: unknown): ParseChartResult {
  try {
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      return { ok: true, doc: normalizeChartDocument(raw as Record<string, unknown>) };
    }
    if (typeof raw !== 'string') {
      return {
        ok: false,
        error: 'chart document source must be a string or plain object',
      };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: true, doc: defaultChartDocument() };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed) as unknown;
    } catch (e) {
      const message = errorMessage(e);
      return { ok: false, error: `invalid JSON: ${message}` };
    }
    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'chart document must be a JSON object' };
    }
    return { ok: true, doc: normalizeChartDocument(parsed) };
  } catch (e) {
    const message = errorMessage(e);
    return { ok: false, error: `parse failed: ${message}` };
  }
}

/**
 * Raw `scripts[0].inputs` map (first non-empty plain-object map wins),
 * or `undefined` when there is nothing stored. Keys may be input ids
 * (current writes) or titles (legacy files) — callers decide how to read them.
 */
export function storedInputsMap(doc: AxisChartDocV1): Record<string, unknown> | undefined {
  try {
    const scripts = Array.isArray(doc.scripts) ? doc.scripts : [];
    for (const entry of scripts) {
      if (!isPlainObject(entry) || !isPlainObject(entry.inputs)) continue;
      if (Object.keys(entry.inputs).length === 0) continue;
      return { ...entry.inputs };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Keys written by the id-keyed format: `input-<index>` or `input-<index>-<varName>`. */
const ID_KEY_RE = /^input-\d+(-[A-Za-z_][A-Za-z0-9_]*)?$/;

/** Assign an own property without triggering `__proto__` prototype mutation. */
function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  } else {
    obj[key] = value;
  }
}

export function isIdKeyedInputKey(key: string): boolean {
  return ID_KEY_RE.test(key);
}

/**
 * Translate a stored map (id-keyed or legacy title-keyed) into the engine's
 * title→value shape. `decls` must be the declarations for the current script
 * (see `declarePineInputs`); when omitted the map passes through untouched
 * (lossless — the engine ignores keys it does not know).
 *
 * Rules:
 * - A stored id matching a declaration contributes that declaration's title.
 *   First declaration wins when several declarations share a title (logged).
 * - An id-like key that matches no declaration is dropped with a warning —
 *   the script changed and the override cannot be attributed.
 * - Any other key is treated as a legacy title key and passed through,
 *   unless a translated title already claimed it (id-keyed wins).
 */
export function translateStoredInputs(
  stored: Record<string, unknown>,
  decls?: PineInputDecl[],
  warn: (message: string) => void = logWarn,
): Record<string, unknown> {
  if (!decls) return { ...stored };
  const out: Record<string, unknown> = {};
  const titleOwner = new Map<string, string>();
  const consumed = new Set<string>();
  for (const decl of decls) {
    if (!Object.hasOwn(stored, decl.id)) continue;
    consumed.add(decl.id);
    const existing = titleOwner.get(decl.title);
    if (existing !== undefined) {
      warn(
        `chart inputs: duplicate title "${decl.title}" on inputs ${existing} and ${decl.id}; using the first`,
      );
      continue;
    }
    titleOwner.set(decl.title, decl.id);
    setOwn(out, decl.title, stored[decl.id]);
  }
  for (const [key, value] of Object.entries(stored)) {
    if (consumed.has(key)) continue;
    if (isIdKeyedInputKey(key)) {
      warn(`chart inputs: dropping stored value for unknown input id "${key}"`);
      continue;
    }
    if (!Object.hasOwn(out, key)) setOwn(out, key, value);
  }
  return out;
}

/**
 * Legacy-aware read of the persisted overrides as a title→value map for the
 * engine. Returns `undefined` when nothing is stored.
 */
export function readStoredInputs(
  doc: AxisChartDocV1,
  decls?: PineInputDecl[],
): Record<string, unknown> | undefined {
  const stored = storedInputsMap(doc);
  if (!stored) return undefined;
  const translated = translateStoredInputs(stored, decls);
  return Object.keys(translated).length > 0 ? translated : undefined;
}

/**
 * Rewrite a stored map to the id-keyed shape (migration on apply-write).
 * - Submission (`submitted`) wins over stored values.
 * - Stored id-keyed entries whose declaration still exists are kept as-is.
 * - Stored legacy title-keyed entries are moved to the matching declaration id.
 * - Unknown keys (no matching declaration, not an id key) are carried over verbatim.
 */
export function migrateStoredInputs(
  stored: Record<string, unknown> | undefined,
  decls: PineInputDecl[],
  submitted?: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const consumed = new Set<string>();
  const source = stored ?? {};
  for (const decl of decls) {
    if (submitted && Object.hasOwn(submitted, decl.id)) {
      setOwn(out, decl.id, submitted[decl.id]);
      consumed.add(decl.id);
      continue;
    }
    if (Object.hasOwn(source, decl.id)) {
      setOwn(out, decl.id, source[decl.id]);
      consumed.add(decl.id);
      continue;
    }
    if (
      decl.title !== '' &&
      Object.hasOwn(source, decl.title) &&
      !consumed.has(decl.title)
    ) {
      setOwn(out, decl.id, source[decl.title]);
      consumed.add(decl.title);
    }
  }
  for (const [key, value] of Object.entries(source)) {
    if (consumed.has(key)) continue;
    if (Object.hasOwn(out, key)) continue;
    // Stale id-keyed entry (declaration no longer exists): drop it rather
    // than carry dead keys forward on every apply.
    if (isIdKeyedInputKey(key)) continue;
    setOwn(out, key, value);
  }
  return out;
}

/**
 * Title→value overrides from the first script, for the engine. Legacy
 * title-keyed and current id-keyed maps are both understood; `decls` (the
 * declarations for the script) enables id resolution.
 */
export function scriptInputsFromDoc(
  doc: AxisChartDocV1,
  decls?: PineInputDecl[],
): Record<string, unknown> | undefined {
  return readStoredInputs(doc, decls);
}

/** Replace `scripts[0].inputs` with `inputs` verbatim (creates the script entry if missing). */
export function writeScriptInputs(
  doc: AxisChartDocV1,
  inputs: Record<string, unknown>,
): AxisChartDocV1 {
  const prev = Array.isArray(doc.scripts) ? doc.scripts : [];
  const scripts = [...prev];
  const first: Record<string, unknown> = isPlainObject(scripts[0])
    ? { ...scripts[0] }
    : { id: 'script', uri: '' };
  first.inputs = { ...inputs };
  if (scripts.length === 0) scripts.push(first);
  else scripts[0] = first;
  return { ...doc, scripts };
}

/** Serialize a chart document (stable key order, trailing newline). Unknown keys follow, in order. */
export function serializeChartDocument(doc: AxisChartDocV1): string {
  const payload: Record<string, unknown> = {
    schema: doc.schema,
    symbol: doc.symbol,
    exchange: doc.exchange,
    market: doc.market,
    interval: doc.interval,
    historyBars: doc.historyBars,
    chartType: doc.chartType,
    theme: doc.theme,
    panes: doc.panes,
    scripts: doc.scripts,
    drawings: doc.drawings,
    engine: doc.engine,
    source: doc.source,
    barsPath: doc.barsPath,
    sourceFile: doc.sourceFile ?? '',
  };
  for (const [key, value] of doc.unknownTopLevel ?? []) {
    if (KNOWN_CHART_KEYS.has(key) || key === 'unknownTopLevel' || Object.hasOwn(payload, key)) continue;
    setOwn(payload, key, value);
  }
  return `${JSON.stringify(payload, null, 2)}\n`;
}
