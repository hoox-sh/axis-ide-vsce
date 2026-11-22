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
 * Multi-engine divergence MVP — pick a compare pair, diff two run results on
 * the same bars, scrub summaries, and attach divergence onto chart.full.
 */

import type { ChartFullPayload } from '../protocol';
import type { OhlcvBar } from '../host/mock-bars';
import type { EngineRunResult, RunMode } from './engine-http';
import type { StrategyTrade } from './run-envelope';
import { scrubSecrets } from './scrub';
import { isPlainObject } from '../shared/guards';

export type CompareEngineId = 'server' | 'local' | 'pyodide';

export const COMPARE_ABS_EPS = 1e-9;
export const COMPARE_REL_EPS = 1e-6;
/** Cap for agent summary + chart markers (counts stay full). */
export const COMPARE_POINT_CAP = 50;

export const COMPARE_NO_PAIR_ERROR =
  'AXIS compare: enable axis.engine.allowPyodide (hosted vs in-editor) or install/configure the local engine (hosted vs local).';

export type ComparePairInput = {
  allowPyodide: boolean;
  /** True when local is provisioned or local.command is customized. */
  localReady: boolean;
};

export type ComparePair =
  | { ok: true; primary: CompareEngineId; secondary: CompareEngineId }
  | { ok: false; error: string };

/**
 * In-editor compare leg. Copies the run window the local and server legs
 * already send (`timeframe`, `fromBar`, `toBar`). Omitted when unset.
 */
export function pyodideCompareRunRequest(input: {
  script: string;
  bars: OhlcvBar[];
  mode: RunMode;
  signal?: AbortSignal;
  inputs?: Record<string, unknown>;
  timeframe?: string;
  fromBar?: number;
  toBar?: number;
}): {
  script: string;
  bars: OhlcvBar[];
  mode: RunMode;
  signal?: AbortSignal;
  inputs?: Record<string, unknown>;
  timeframe?: string;
  fromBar?: number;
  toBar?: number;
} {
  const req: {
    script: string;
    bars: OhlcvBar[];
    mode: RunMode;
    signal?: AbortSignal;
    inputs?: Record<string, unknown>;
    timeframe?: string;
    fromBar?: number;
    toBar?: number;
  } = {
    script: input.script,
    bars: input.bars,
    mode: input.mode,
    signal: input.signal,
    inputs: input.inputs,
  };
  if (typeof input.timeframe === 'string' && input.timeframe.trim()) {
    req.timeframe = input.timeframe;
  }
  if (typeof input.fromBar === 'number' && Number.isFinite(input.fromBar)) {
    req.fromBar = input.fromBar;
  }
  if (typeof input.toBar === 'number' && Number.isFinite(input.toBar)) {
    req.toBar = input.toBar;
  }
  return req;
}

/** Default pair: server vs pyodide, else server vs local. */
export function pickComparePair(input: ComparePairInput): ComparePair {
  if (input.allowPyodide === true) {
    return { ok: true, primary: 'server', secondary: 'pyodide' };
  }
  if (input.localReady === true) {
    return { ok: true, primary: 'server', secondary: 'local' };
  }
  return { ok: false, error: COMPARE_NO_PAIR_ERROR };
}

export type DivergenceKind = 'series' | 'event';

export type DivergencePoint = {
  barIndex: number;
  time?: number;
  kind: DivergenceKind;
  key: string;
  a?: number | null;
  b?: number | null;
  detail?: string;
};

export type ChartDivergencePayload = {
  engines: [CompareEngineId, CompareEngineId];
  count: number;
  truncated: boolean;
  points: DivergencePoint[];
};

export type CompareReport = {
  engines: [CompareEngineId, CompareEngineId];
  barCount: number;
  seriesCompared: number;
  seriesOnlyA: string[];
  seriesOnlyB: string[];
  seriesValueDivergences: number;
  eventDivergences: number;
  /** Full divergence count (series value + event + presence keys). */
  divergenceCount: number;
  points: DivergencePoint[];
  truncated: boolean;
  statusA: 'success' | 'error';
  statusB: 'success' | 'error';
  errorA?: string;
  errorB?: string;
};

export type DiffOptions = {
  absEps?: number;
  relEps?: number;
  pointCap?: number;
  /** Optional bar times (unix sec) aligned to bar index. */
  times?: number[];
  bars?: ReadonlyArray<Pick<OhlcvBar, 'time'>>;
};

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sampleToNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (isPlainObject(raw)) return num(raw.value) ?? num(raw.v) ?? num(raw.close);
  return null;
}

function numericColumn(raw: unknown): (number | null)[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values = raw.map(sampleToNumber);
  if (!values.some((v) => v !== null)) return undefined;
  return values;
}

function skipSeriesKey(key: string): boolean {
  const k = key.trim();
  if (!k) return true;
  // Internal bookkeeping / equity columns — strategy events cover equity trades.
  if (k.startsWith('__')) return true;
  return false;
}

function hasFinite(values: (number | null)[]): boolean {
  return values.some((v) => v !== null);
}

/** Collect comparable numeric columns from plots + series. */
export function extractSeriesColumns(
  result: Pick<EngineRunResult, 'plots' | 'series'>,
): Map<string, (number | null)[]> {
  const out = new Map<string, (number | null)[]>();

  const put = (key: string, values: (number | null)[] | undefined): void => {
    if (!values || skipSeriesKey(key) || !hasFinite(values)) return;
    if (!out.has(key)) out.set(key, values);
  };

  if (isPlainObject(result.series)) {
    for (const [key, raw] of Object.entries(result.series)) {
      put(key, numericColumn(raw));
    }
  }

  const plots = result.plots;
  if (Array.isArray(plots)) {
    for (let i = 0; i < plots.length; i++) {
      const entry = plots[i];
      if (Array.isArray(entry)) {
        put(`plot:${i}`, numericColumn(entry));
        continue;
      }
      if (!isPlainObject(entry)) continue;
      const id =
        (typeof entry.id === 'string' && entry.id.trim()) ||
        (typeof entry.title === 'string' && entry.title.trim()) ||
        (typeof entry.name === 'string' && entry.name.trim()) ||
        `plot:${i}`;
      put(id, numericColumn(entry.values ?? entry.data ?? entry.y));
    }
  } else if (isPlainObject(plots)) {
    for (const [key, raw] of Object.entries(plots)) {
      if (Array.isArray(raw)) {
        put(key, numericColumn(raw));
      } else if (isPlainObject(raw)) {
        put(key, numericColumn(raw.values ?? raw.data ?? raw.y));
      }
    }
  }

  return out;
}

function valuesDiverge(
  a: number | null | undefined,
  b: number | null | undefined,
  absEps: number,
  relEps: number,
): boolean {
  const aOk = a !== null && a !== undefined && Number.isFinite(a);
  const bOk = b !== null && b !== undefined && Number.isFinite(b);
  if (!aOk && !bOk) return false;
  if (aOk !== bOk) return true;
  const av = a as number;
  const bv = b as number;
  const tol = Math.max(absEps, relEps * Math.max(Math.abs(av), Math.abs(bv), 1));
  return Math.abs(av - bv) > tol;
}

function timeAt(
  barIndex: number,
  opts: DiffOptions,
): number | undefined {
  if (opts.times && typeof opts.times[barIndex] === 'number' && Number.isFinite(opts.times[barIndex]!)) {
    const t = opts.times[barIndex]!;
    return t > 1e11 ? Math.round(t / 1000) : t;
  }
  const bar = opts.bars?.[barIndex];
  if (bar && typeof bar.time === 'number' && Number.isFinite(bar.time)) {
    return bar.time > 1e11 ? Math.round(bar.time / 1000) : bar.time;
  }
  return undefined;
}

type EventSig = { key: string; barIndex: number; time?: number };

function tradeSignature(t: StrategyTrade): EventSig {
  const barIndex =
    typeof t.barIndex === 'number' && Number.isFinite(t.barIndex) ? Math.trunc(t.barIndex) : -1;
  const time = typeof t.time === 'number' && Number.isFinite(t.time) ? t.time : undefined;
  const dir = t.direction ? String(t.direction) : '';
  return {
    key: `${t.kind}|${barIndex}|${time ?? ''}|${dir}`,
    barIndex: barIndex >= 0 ? barIndex : 0,
    ...(time !== undefined ? { time } : {}),
  };
}

function eventSignatures(result: EngineRunResult): EventSig[] {
  const strategy = result.strategy;
  if (strategy && Array.isArray(strategy.trades) && strategy.trades.length > 0) {
    return strategy.trades.map(tradeSignature);
  }
  const out: EventSig[] = [];
  const events = Array.isArray(result.events) ? result.events : [];
  for (const entry of events) {
    if (!isPlainObject(entry)) continue;
    const kind = String(entry.kind ?? entry.type ?? '')
      .trim()
      .toLowerCase();
    if (!kind) continue;
    if (!['entry', 'exit', 'close', 'close_all', 'order'].includes(kind)) continue;
    const barIndex = num(entry.bar_index) ?? num(entry.barIndex);
    const rawTime = num(entry.bar_time) ?? num(entry.time) ?? num(entry.t);
    const time =
      rawTime === null ? undefined : rawTime > 1e11 ? Math.round(rawTime / 1000) : rawTime;
    const direction = typeof entry.direction === 'string' ? entry.direction.trim() : '';
    const idx = barIndex !== null ? Math.trunc(barIndex) : -1;
    out.push({
      key: `${kind}|${idx}|${time ?? ''}|${direction}`,
      barIndex: idx >= 0 ? idx : 0,
      ...(time !== undefined ? { time } : {}),
    });
  }
  return out;
}

function multisetDiff(a: EventSig[], b: EventSig[]): EventSig[] {
  const bag = new Map<string, { count: number; sample: EventSig }>();
  for (const s of a) {
    const cur = bag.get(s.key);
    if (cur) cur.count += 1;
    else bag.set(s.key, { count: 1, sample: s });
  }
  for (const s of b) {
    const cur = bag.get(s.key);
    if (!cur) {
      bag.set(s.key, { count: -1, sample: s });
      continue;
    }
    cur.count -= 1;
  }
  const out: EventSig[] = [];
  for (const { count, sample } of bag.values()) {
    const n = Math.abs(count);
    for (let i = 0; i < n; i++) out.push(sample);
  }
  return out;
}

/**
 * Diff two engine results assumed to share the same bars.
 * Never throws.
 */
export function diffEngineResults(
  engineA: CompareEngineId,
  resultA: EngineRunResult,
  engineB: CompareEngineId,
  resultB: EngineRunResult,
  opts: DiffOptions = {},
): CompareReport {
  const absEps = opts.absEps ?? COMPARE_ABS_EPS;
  const relEps = opts.relEps ?? COMPARE_REL_EPS;
  const pointCap = opts.pointCap ?? COMPARE_POINT_CAP;

  const colsA = extractSeriesColumns(resultA);
  const colsB = extractSeriesColumns(resultB);
  const keysA = [...colsA.keys()].sort();
  const keysB = [...colsB.keys()].sort();
  const setA = new Set(keysA);
  const setB = new Set(keysB);
  const seriesOnlyA = keysA.filter((k) => !setB.has(k));
  const seriesOnlyB = keysB.filter((k) => !setA.has(k));
  const shared = keysA.filter((k) => setB.has(k));

  let barCount = 0;
  if (opts.bars) barCount = opts.bars.length;
  else if (opts.times) barCount = opts.times.length;

  const points: DivergencePoint[] = [];
  let seriesValueDivergences = 0;
  let truncated = false;

  const pushPoint = (p: DivergencePoint): void => {
    if (points.length >= pointCap) {
      truncated = true;
      return;
    }
    points.push(p);
  };

  for (const key of shared) {
    const aVals = colsA.get(key) ?? [];
    const bVals = colsB.get(key) ?? [];
    const n = Math.max(aVals.length, bVals.length, barCount);
    if (n > barCount) barCount = n;
    for (let i = 0; i < n; i++) {
      const av = i < aVals.length ? aVals[i]! : null;
      const bv = i < bVals.length ? bVals[i]! : null;
      if (!valuesDiverge(av, bv, absEps, relEps)) continue;
      seriesValueDivergences += 1;
      const t = timeAt(i, opts);
      pushPoint({
        barIndex: i,
        ...(t !== undefined ? { time: t } : {}),
        kind: 'series',
        key,
        a: av,
        b: bv,
      });
    }
  }

  const eventDiffs = multisetDiff(eventSignatures(resultA), eventSignatures(resultB));
  const eventDivergences = eventDiffs.length;
  for (const ev of eventDiffs) {
    const t = ev.time ?? timeAt(ev.barIndex, opts);
    pushPoint({
      barIndex: ev.barIndex,
      ...(t !== undefined ? { time: t } : {}),
      kind: 'event',
      key: ev.key,
      detail: 'event mismatch',
    });
  }

  const divergenceCount =
    seriesValueDivergences + eventDivergences + seriesOnlyA.length + seriesOnlyB.length;

  const report: CompareReport = {
    engines: [engineA, engineB],
    barCount,
    seriesCompared: shared.length,
    seriesOnlyA,
    seriesOnlyB,
    seriesValueDivergences,
    eventDivergences,
    divergenceCount,
    points,
    truncated,
    statusA: resultA.status === 'error' ? 'error' : 'success',
    statusB: resultB.status === 'error' ? 'error' : 'success',
  };
  if (resultA.error) report.errorA = scrubSecrets(resultA.error);
  if (resultB.error) report.errorB = scrubSecrets(resultB.error);
  return report;
}

/** Counts-only / capped points — safe for Copilot tool results. */
export function summarizeCompareReport(report: CompareReport): Record<string, unknown> {
  return {
    ok: report.statusA === 'success' || report.statusB === 'success',
    engines: report.engines,
    barCount: report.barCount,
    seriesCompared: report.seriesCompared,
    seriesOnlyA: report.seriesOnlyA.slice(0, COMPARE_POINT_CAP),
    seriesOnlyB: report.seriesOnlyB.slice(0, COMPARE_POINT_CAP),
    seriesValueDivergences: report.seriesValueDivergences,
    eventDivergences: report.eventDivergences,
    divergenceCount: report.divergenceCount,
    truncated: report.truncated,
    statusA: report.statusA,
    statusB: report.statusB,
    ...(report.errorA ? { errorA: scrubSecrets(report.errorA) } : {}),
    ...(report.errorB ? { errorB: scrubSecrets(report.errorB) } : {}),
    points: report.points.slice(0, COMPARE_POINT_CAP).map((p) => ({
      barIndex: p.barIndex,
      ...(p.time !== undefined ? { time: p.time } : {}),
      kind: p.kind,
      key: scrubSecrets(p.key),
      ...(p.a !== undefined ? { a: p.a } : {}),
      ...(p.b !== undefined ? { b: p.b } : {}),
      ...(p.detail ? { detail: scrubSecrets(p.detail) } : {}),
    })),
    painted: true,
  };
}

/** Wire shape for chart.full.divergence (markers use capped points). */
export function toChartDivergence(report: CompareReport): ChartDivergencePayload {
  return {
    engines: report.engines,
    count: report.divergenceCount,
    truncated: report.truncated,
    points: report.points.slice(0, COMPARE_POINT_CAP),
  };
}

/** Attach divergence onto a chart.full payload. */
export function withDivergence(
  full: ChartFullPayload,
  report: CompareReport | ChartDivergencePayload | undefined,
): ChartFullPayload {
  if (!report) return full;
  const payload = 'divergenceCount' in report ? toChartDivergence(report) : report;
  return { ...full, divergence: payload };
}

/** Prefer primary success, else secondary, else primary (for error paint). */
export function pickPaintResult(
  primary: EngineRunResult,
  secondary: EngineRunResult,
): { result: EngineRunResult; from: 'primary' | 'secondary' } {
  if (primary.status === 'success') return { result: primary, from: 'primary' };
  if (secondary.status === 'success') return { result: secondary, from: 'secondary' };
  return { result: primary, from: 'primary' };
}
