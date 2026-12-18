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
 * Map unused Pro / pyne-worker POST /run envelope fields into host + chart.full.
 * Source: pyne-worker README POST /run + Runtime.result packing.
 */

import type { ChartFullPayload } from '../protocol';
import { isPlainObject } from '../shared/guards';
import { normalizeRunLogs } from './run-logs';

/** Host result extras copied from a `/run` envelope (subset used by attach). */
export interface RunEnvelopeFields {
  plots?: unknown;
  series?: unknown;
  drawings?: unknown;
  plotMeta?: unknown;
  inputs?: unknown;
  alerts?: unknown;
  times?: number[];
  window?: RunWindow;
  errorKind?: string;
  scriptType?: string;
  scriptName?: string;
  overlay?: boolean;
  strategy?: StrategyReport;
  /** Raw engine `log.*` buffer (mapped by `mapEngineResponse`); normalized before chart.full. */
  logs?: unknown;
}

export interface StrategyTrade {
  id: string;
  kind: string;
  direction?: string;
  qty?: number;
  time?: number;
  barIndex?: number;
  price?: number;
  comment?: string;
}

export interface StrategyReport {
  trades: StrategyTrade[];
  equity?: (number | null)[];
  stats: {
    trades: number;
    entries: number;
    exits: number;
    netProfit?: number;
  };
}

export interface RunWindow {
  fromBar?: number;
  toBar?: number;
  bars?: number;
  totalBars?: number;
}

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

const TRADE_KINDS = new Set(['entry', 'exit', 'close', 'close_all']);

/**
 * Fill detection. The PYNE compile engine emits BOTH a placement event when a
 * market/limit order is placed and a separate fill event once it executes:
 *
 * - entries: placement is `order`, fill is `entry` — pairing already saw only `entry`.
 * - closes/exits: placement is `close`/`exit` at the signal bar; the fill is
 *   ANOTHER `close` at the execution bar, immediately followed by an `order`
 *   "fill" echo (`_apply_fill` in strategy_broker.py). `close_all` is a bare
 *   marker for the placement-side closes.
 *
 * Treating placements as trades double-counts every exit and pushes the
 * pairing into "ambiguous", which blanks every metric card. So exit-family
 * events are kept only when they are confirmed fills (placement is dropped).
 * When the payload carries no fill echoes at all (other engine builds), the
 * legacy behavior is kept: every exit-family event counts as a fill.
 */
const FILL_ECHO = /^fill\b/i;

function eventKind(event: Record<string, unknown>): string {
  return String(event.kind ?? event.type ?? '')
    .trim()
    .toLowerCase();
}

function isFillEcho(event: Record<string, unknown>): boolean {
  if (eventKind(event) !== 'order') return false;
  const comment = typeof event.comment === 'string' ? event.comment.trim() : '';
  return FILL_ECHO.test(comment);
}

function eventId(event: Record<string, unknown>): string {
  return typeof event.id === 'string' ? event.id.trim() : '';
}

function eventDirection(entry: Record<string, unknown>): string {
  return typeof entry.direction === 'string' ? entry.direction.trim().toLowerCase() : '';
}

function eventBarIndex(entry: Record<string, unknown>): number | undefined {
  const raw = num(entry.bar_index) ?? num(entry.barIndex);
  return raw === null ? undefined : raw;
}

function eventBarTime(entry: Record<string, unknown>): number | undefined {
  const raw = num(entry.bar_time) ?? num(entry.time) ?? num(entry.t);
  return raw === null ? undefined : raw;
}

/** Same bar when indices agree, else timestamps, else unknown (treat as same). */
function sameBar(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ai = eventBarIndex(a);
  const bi = eventBarIndex(b);
  if (ai !== undefined && bi !== undefined) return ai === bi;
  const at = eventBarTime(a);
  const bt = eventBarTime(b);
  if (at !== undefined && bt !== undefined) return at === bt;
  return true;
}

/**
 * This exit's echo: same id (or `id:` prefix) or `fill:` + this comment.
 * A close event carries the old position direction while its fill echo
 * carries the closing order direction (the opposite side); an entry echo
 * with the same id and the same direction is the new entry, not this exit.
 */
function echoBelongsToExit(
  echo: Record<string, unknown>,
  exit: Record<string, unknown>,
): boolean {
  if (!isFillEcho(echo)) return false;
  const exitDir = eventDirection(exit);
  const echoDir = eventDirection(echo);
  if (exitDir && echoDir && exitDir === echoDir) return false;
  const exitId = eventId(exit);
  const echoId = eventId(echo);
  if (
    exitId &&
    echoId &&
    (echoId === exitId || echoId.startsWith(`${exitId}:`) || exitId.startsWith(`${echoId}:`))
  ) {
    return true;
  }
  // Anonymous market close (close_all placement/fill): engine uses close:close.
  if (!exitId && echoId === 'close:close') return true;
  const exitComment = typeof exit.comment === 'string' ? exit.comment.trim() : '';
  const echoComment = typeof echo.comment === 'string' ? echo.comment.trim() : '';
  return Boolean(
    exitComment && echoComment.toLowerCase() === `fill:${exitComment}`.toLowerCase(),
  );
}

/** First fill echo on the same bar after a fill event (its execution echo). */
function sameBarFillEcho(
  events: Record<string, unknown>[],
  index: number,
  event: Record<string, unknown>,
): Record<string, unknown> | undefined {
  for (let j = index + 1; j < events.length; j++) {
    const later = events[j];
    if (!later) continue;
    if (!sameBar(later, event)) {
      // Events are chronological; a later bar means no same-bar echo follows.
      const li = eventBarIndex(later);
      const ei = eventBarIndex(event);
      if (li !== undefined && ei !== undefined && li > ei) return undefined;
      continue;
    }
    if (isFillEcho(later)) return later;
  }
  return undefined;
}

/**
 * Indices that are fills, not placements.
 * Echo mode is per exit (its own following echo or same id), not list-wide.
 * An exit with no echo of its own stays a fill even when some other order echoed.
 *
 * The engine emits placements on bar N and fills on a later bar (or intrabar
 * for brackets); every fill carries an `order` echo with comment `fill*` on
 * the fill bar. A placement owns the same echo on a later bar, so a matching
 * echo on the event's own bar marks a fill. `close_all` is a placement-side
 * marker; the executed close arrives as a separate `close` fill event.
 */
function idPrefixes(id: string): string[] {
  if (!id) return [];
  const parts = id.split(':');
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join(':'));
  return out;
}

function markFillIndices(events: Record<string, unknown>[], lastBar?: number): Set<number> {
  const fills = new Set<number>();
  const echoes: Array<{ index: number; event: Record<string, unknown> }> = [];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event && isFillEcho(event)) echoes.push({ index: i, event });
  }
  if (echoes.length === 0) {
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (!event) continue;
      const kind = eventKind(event);
      if (kind === 'entry' || kind === 'exit' || kind === 'close' || kind === 'close_all') {
        fills.add(i);
      }
    }
    return fills;
  }
  // Index fill echoes once so matching an exit does not rescan every later event.
  const byExactId = new Map<string, Array<{ index: number; event: Record<string, unknown> }>>();
  const byIdPrefix = new Map<string, Array<{ index: number; event: Record<string, unknown> }>>();
  const byFillComment = new Map<
    string,
    Array<{ index: number; event: Record<string, unknown> }>
  >();
  for (const echo of echoes) {
    const id = eventId(echo.event);
    if (id) {
      const exact = byExactId.get(id);
      if (exact) exact.push(echo);
      else byExactId.set(id, [echo]);
      for (const prefix of idPrefixes(id)) {
        const list = byIdPrefix.get(prefix);
        if (list) list.push(echo);
        else byIdPrefix.set(prefix, [echo]);
      }
    }
    const comment = typeof echo.event.comment === 'string' ? echo.event.comment.trim().toLowerCase() : '';
    if (comment) {
      const list = byFillComment.get(comment);
      if (list) list.push(echo);
      else byFillComment.set(comment, [echo]);
    }
  }
  const candidatesFor = (exit: Record<string, unknown>): Array<{ index: number; event: Record<string, unknown> }> => {
    const out: Array<{ index: number; event: Record<string, unknown> }> = [];
    const seen = new Set<number>();
    const add = (list: Array<{ index: number; event: Record<string, unknown> }> | undefined): void => {
      if (!list) return;
      for (const entry of list) {
        if (seen.has(entry.index)) continue;
        seen.add(entry.index);
        out.push(entry);
      }
    };
    const exitId = eventId(exit);
    if (exitId) {
      add(byExactId.get(exitId));
      add(byIdPrefix.get(exitId));
      for (const prefix of idPrefixes(exitId)) add(byExactId.get(prefix));
    } else {
      add(byExactId.get('close:close'));
    }
    const exitComment = typeof exit.comment === 'string' ? exit.comment.trim() : '';
    if (exitComment) add(byFillComment.get(`fill:${exitComment}`.toLowerCase()));
    return out;
  };
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (!event) continue;
    const kind = eventKind(event);
    if (kind === 'entry') {
      fills.add(i);
      continue;
    }
    if (kind === 'close_all') continue;
    if (kind !== 'exit' && kind !== 'close') continue;
    let owns = false;
    let onOwnBar = false;
    for (const candidate of candidatesFor(event)) {
      if (candidate.index <= i) continue;
      if (!echoBelongsToExit(candidate.event, event)) continue;
      owns = true;
      if (sameBar(candidate.event, event)) {
        onOwnBar = true;
        break;
      }
    }
    if (!owns) {
      // A signal on the final bar has no next bar to fill on: the placement
      // event stays unfilled and must not become a phantom trade.
      const bar = eventBarIndex(event);
      if (lastBar !== undefined && bar !== undefined && bar >= lastBar) continue;
      fills.add(i);
      continue;
    }
    if (onOwnBar) fills.add(i);
  }
  return fills;
}

function orderSide(
  entry: Record<string, unknown>,
  echo: Record<string, unknown> | undefined,
): 'long' | 'short' | null {
  const raw = echo?.direction ?? entry.direction;
  const side = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (side === 'long' || side === 'strategy.long') return 'long';
  if (side === 'short' || side === 'strategy.short') return 'short';
  return null;
}

/**
 * Pending stop/limit fills execute at the trigger price, clamped by the bar
 * open on a gap — same rule as the engine broker's pending-order fill:
 * buy stop max(stop, open), sell stop min(stop, open),
 * buy limit min(limit, open), sell limit max(limit, open).
 */
function triggerFillPrice(
  entry: Record<string, unknown>,
  echo: Record<string, unknown> | undefined,
): number | undefined {
  if (!echo) return undefined;
  const ohlc = entry.ohlc;
  if (!Array.isArray(ohlc) || ohlc.length < 1) return undefined;
  const open = num(ohlc[0]);
  if (open === null) return undefined;
  const stop = num(echo.stop);
  const limit = num(echo.limit);
  const level = stop ?? limit;
  if (level === null) return undefined;
  const side = orderSide(entry, echo);
  if (side === null) return undefined;
  if (stop !== null) return side === 'long' ? Math.max(stop, open) : Math.min(stop, open);
  return side === 'long' ? Math.min(level, open) : Math.max(level, open);
}

function priceFromEvent(
  entry: Record<string, unknown>,
  echo?: Record<string, unknown>,
): number | undefined {
  const triggered = triggerFillPrice(entry, echo);
  if (triggered !== undefined) return triggered;
  const ohlc = entry.ohlc;
  // Market fills land on the open of the fill bar (ohlc[0]).
  if (Array.isArray(ohlc) && ohlc.length >= 1) {
    const open = num(ohlc[0]);
    if (open !== null) return open;
  }
  const direct = num(entry.price) ?? num(entry.limit) ?? num(entry.stop);
  if (direct !== null) return direct;
  if (Array.isArray(ohlc) && ohlc.length >= 4) {
    const close = num(ohlc[3]);
    if (close !== null) return close;
  }
  return undefined;
}

function timeFromEvent(entry: Record<string, unknown>): number | undefined {
  const raw = num(entry.bar_time) ?? num(entry.time) ?? num(entry.t);
  if (raw === null) return undefined;
  return raw > 1e11 ? Math.round(raw / 1000) : raw;
}

/** Top-level (snake_case or camelCase) or `meta.*` string (engine puts script_type/script_name under meta). */
function rawMetaString(raw: Record<string, unknown>, snakeKey: string, camelKey: string): string | undefined {
  for (const key of [snakeKey, camelKey]) {
    const direct = raw[key];
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
  }
  const meta = isPlainObject(raw.meta) ? raw.meta : undefined;
  for (const key of [snakeKey, camelKey]) {
    const nested = meta?.[key];
    if (typeof nested === 'string' && nested.trim()) return nested.trim();
  }
  return undefined;
}

/** Pair strategy.* events into a trades table of FILLS (never throws). */
export function extractStrategy(raw: Record<string, unknown>): StrategyReport | undefined {
  try {
    const events: Record<string, unknown>[] = [];
    if (Array.isArray(raw.events)) {
      for (const item of raw.events) {
        if (isPlainObject(item)) events.push(item);
      }
    }
    const rawCount = num(raw.count);
    const lastBar = rawCount !== null && rawCount > 0 ? Math.floor(rawCount) - 1 : undefined;
    const fillIndices = markFillIndices(events, lastBar);
    const hasFillEcho = events.some((event) => event != null && isFillEcho(event));
    const trades: StrategyTrade[] = [];
    for (let i = 0; i < events.length; i++) {
      if (!fillIndices.has(i)) continue;
      const entry = events[i];
      if (!entry) continue;
      const kind = String(entry.kind ?? entry.type ?? '').trim().toLowerCase();
      if (!TRADE_KINDS.has(kind)) continue;
      const qtyRaw = num(entry.qty);
      if (qtyRaw !== null && qtyRaw <= 0) continue; // no-op event, never a fill
      const id =
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `t${trades.length}`;
      const trade: StrategyTrade = { id, kind };
      const direction = typeof entry.direction === 'string' ? entry.direction.trim() : '';
      if (direction) trade.direction = direction;
      const qty = num(entry.qty);
      if (qty !== null) trade.qty = qty;
      const time = timeFromEvent(entry);
      if (time !== undefined) trade.time = time;
      const barIndex = num(entry.bar_index) ?? num(entry.barIndex);
      if (barIndex !== null) trade.barIndex = barIndex;
      const echo = hasFillEcho ? sameBarFillEcho(events, i, entry) : undefined;
      const price = priceFromEvent(entry, echo);
      if (price !== undefined) trade.price = price;
      const comment = typeof entry.comment === 'string' ? entry.comment : '';
      if (comment) trade.comment = comment;
      trades.push(trade);
    }

    const series = isPlainObject(raw.series) ? raw.series : {};
    const equity =
      numericColumn(series.__equity) ??
      numericColumn(series.equity) ??
      numericColumn(series.__netprofit);

    const scriptType = (rawMetaString(raw, 'script_type', 'scriptType') ?? '').toLowerCase();
    if (trades.length === 0 && !equity && scriptType !== 'strategy') {
      return undefined;
    }

    const entries = trades.filter((t) => t.kind === 'entry').length;
    const exits = trades.filter((t) => t.kind === 'exit' || t.kind === 'close' || t.kind === 'close_all')
      .length;
    const stats: StrategyReport['stats'] = {
      trades: trades.length,
      entries,
      exits,
    };
    if (equity) {
      const last = [...equity].reverse().find((v) => v !== null);
      const first = equity.find((v) => v !== null);
      if (last !== undefined && last !== null && first !== undefined && first !== null) {
        stats.netProfit = last - first;
      }
    }
    const report: StrategyReport = { trades, stats };
    if (equity) report.equity = equity;
    return report;
  } catch {
    return undefined;
  }
}

function coerceTimes(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: number[] = [];
  for (const item of raw) {
    const n = num(item);
    if (n === null) continue;
    out.push(n > 1e11 ? Math.round(n / 1000) : n);
  }
  return out.length > 0 ? out : undefined;
}

function coerceWindow(raw: unknown): RunWindow | undefined {
  if (!isPlainObject(raw)) return undefined;
  const fromBar = num(raw.from_bar) ?? num(raw.fromBar);
  const toBar = num(raw.to_bar) ?? num(raw.toBar);
  const bars = num(raw.bars);
  const totalBars = num(raw.total_bars) ?? num(raw.totalBars);
  if (fromBar === null && toBar === null && bars === null && totalBars === null) {
    return undefined;
  }
  const out: RunWindow = {};
  if (fromBar !== null) out.fromBar = fromBar;
  if (toBar !== null) out.toBar = toBar;
  if (bars !== null) out.bars = bars;
  if (totalBars !== null) out.totalBars = totalBars;
  return out;
}

function coercePlotMeta(raw: unknown): unknown {
  if (isPlainObject(raw) || Array.isArray(raw)) return raw;
  return undefined;
}

function coerceInputs(raw: unknown): unknown {
  if (Array.isArray(raw) || isPlainObject(raw)) return raw;
  return undefined;
}

/**
 * Copy unused `/run` fields onto the host result (never throws).
 * `plots` / `series` / `drawings` / `events` / `logs` stay on the HTTP mapper.
 */
export function attachRunEnvelope<T extends RunEnvelopeFields>(
  result: T,
  raw: Record<string, unknown>,
): T {
  try {
    const plotMeta = coercePlotMeta(raw.plot_meta ?? raw.plotMeta);
    if (plotMeta !== undefined) result.plotMeta = plotMeta;
    const inputs = coerceInputs(raw.inputs);
    if (inputs !== undefined) result.inputs = inputs;
    if (Array.isArray(raw.alerts)) result.alerts = raw.alerts;
    const times = coerceTimes(raw.times);
    if (times) result.times = times;
    const window = coerceWindow(raw.window);
    if (window) result.window = window;
    const errorKind = typeof raw.error_kind === 'string' ? raw.error_kind.trim() : '';
    if (errorKind) result.errorKind = errorKind;
    const scriptType = rawMetaString(raw, 'script_type', 'scriptType');
    if (scriptType) result.scriptType = scriptType;
    const scriptName = rawMetaString(raw, 'script_name', 'scriptName');
    if (scriptName) result.scriptName = scriptName;
    if (typeof raw.overlay === 'boolean') result.overlay = raw.overlay;
    const strategy = extractStrategy(raw);
    if (strategy) result.strategy = strategy;
  } catch {
    // never fail a run over extras
  }
  return result;
}

/** Chart.full extras from a mapped engine result (omits empty). */
export function chartFullFromRunResult(
  result: RunEnvelopeFields,
  bars: unknown,
  seq: number,
): ChartFullPayload {
  const full: ChartFullPayload = {
    bars,
    plots: result.plots,
    series: result.series,
    seq,
  };
  const logs = normalizeRunLogs(result.logs);
  if (logs !== undefined) full.logs = logs;
  if (result.drawings !== undefined) full.drawings = result.drawings;
  if (result.plotMeta !== undefined) full.plotMeta = result.plotMeta;
  if (result.inputs !== undefined) full.inputs = result.inputs;
  if (result.alerts !== undefined) full.alerts = result.alerts;
  if (result.times !== undefined) full.times = result.times;
  if (result.window !== undefined) full.window = result.window;
  if (result.strategy !== undefined) full.strategy = result.strategy;
  if (result.scriptType !== undefined) full.scriptType = result.scriptType;
  if (typeof result.overlay === 'boolean') full.overlay = result.overlay;
  if (result.scriptName) full.scriptName = result.scriptName;
  return full;
}

/** Attach a static lookahead report onto a chart.full payload. */
export function withLookahead(
  full: ChartFullPayload,
  lookahead: unknown,
): ChartFullPayload {
  if (lookahead === undefined || lookahead === null) return full;
  return { ...full, lookahead };
}

/** CSV for the strategy trades table (header always). */
export function strategyTradesCsv(trades: StrategyTrade[]): string {
  const header = 'id,kind,direction,qty,time,price,comment';
  const rows = trades.map((t) =>
    [t.id, t.kind, t.direction ?? '', t.qty ?? '', t.time ?? '', t.price ?? '', t.comment ?? '']
      .map((cell) => {
        const s = String(cell);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(','),
  );
  return [header, ...rows].join('\n');
}
