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
 * Resolve bars + seriesKey for a run from an optional sibling chart doc (PR-06b).
 * Bars come from {@link resolveHistoryBars} — same priority as chart history paint
 * (CSV → Sample → Coinbase or Bybit). A removed setting resolves to Sample.
 * Venue HTTP failures return `{ ok:false }` so the run path does not POST empty data.
 */

import {
  defaultChartDocument,
  parseChartDocument,
  scriptInputsFromDoc,
  type AxisChartDocV1,
} from '../editors/chart-document';
import { declarePineInputs } from './pine-inputs';
import {
  CHART_HANDSHAKE_SEQ,
  CHART_HISTORY_SEQ,
  buildChartSession,
  buildSeriesKey,
} from '../host/chart-session';
import type { OhlcvBar } from '../host/mock-bars';
import {
  resolveHistoryBars,
  type BarsSource,
  type FetchBybitBarsFn,
  type FetchCoinbaseBarsFn,
} from '../host/resolve-bars';
import { DEFAULT_ENGINE_ENDPOINT, mapToWorkerTimeframe } from './engine-http';
import type { RunMode } from './orchestrator';
import { errorMessage } from '../shared/guards';

type ViewportSlot = { from: number; to: number; barCount?: number };

/**
 * Visible range per series key. A process-global slot leaked one chart's
 * zoom onto every later run (RL-1). Missing key is not stored.
 */
const viewports = new Map<string, ViewportSlot>();

/**
 * Record visible range for one series. `seriesKey` is required to store;
 * a call without it is ignored so an unkeyed report cannot stick globally.
 * `barCount` is the length the range was measured against; a later resolve
 * with a different length drops the slot. Never throws.
 */
export function recordChartViewport(
  from: number,
  to: number,
  seriesKey?: string,
  barCount?: number,
): void {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return;
  const key = typeof seriesKey === 'string' ? seriesKey.trim() : '';
  if (!key) return;
  const slot: ViewportSlot = { from, to };
  if (typeof barCount === 'number' && Number.isFinite(barCount) && barCount > 0) {
    slot.barCount = Math.floor(barCount);
  }
  viewports.set(key, slot);
}

/** Copy of the viewport stored for `seriesKey`, if any. Unknown key → none. */
export function lastChartViewport(seriesKey?: string): { from: number; to: number } | undefined {
  const key = typeof seriesKey === 'string' ? seriesKey.trim() : '';
  if (!key) return undefined;
  const slot = viewports.get(key);
  return slot ? { from: slot.from, to: slot.to } : undefined;
}

/** Test-only: drop cached viewports. */
export function resetChartViewportForTests(): void {
  viewports.clear();
}

/**
 * Viewport for this series, or undefined (caller uses the full window).
 * Drops the slot when the recorded bar count differs, or when the range
 * lies outside the current length (the count changed and was not recorded).
 */
function viewportForSeries(
  seriesKey: string,
  barCount: number,
): { from: number; to: number } | undefined {
  const slot = viewports.get(seriesKey);
  if (!slot) return undefined;
  if (slot.barCount !== undefined && slot.barCount !== barCount) {
    viewports.delete(seriesKey);
    return undefined;
  }
  const lo = Math.floor(Math.min(slot.from, slot.to));
  const hi = Math.floor(Math.max(slot.from, slot.to));
  if (lo >= barCount || hi >= barCount) {
    viewports.delete(seriesKey);
    return undefined;
  }
  return { from: slot.from, to: slot.to };
}

/**
 * Inclusive `from_bar`/`to_bar` for POST /run.
 * Visible range when reported; otherwise the full bar window. Omitted when
 * there are no bars.
 */
export function barWindowFromVisibleRange(
  barCount: number,
  range?: { from: number; to: number },
): { fromBar: number; toBar: number } | undefined {
  const n = Math.floor(barCount);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (
    !range ||
    !Number.isFinite(range.from) ||
    !Number.isFinite(range.to)
  ) {
    return { fromBar: 0, toBar: n - 1 };
  }
  let from = Math.floor(range.from);
  let to = Math.floor(range.to);
  if (from > to) {
    const tmp = from;
    from = to;
    to = tmp;
  }
  from = Math.min(Math.max(from, 0), n - 1);
  to = Math.min(Math.max(to, 0), n - 1);
  return { fromBar: from, toBar: to };
}

export interface RunContextSettings {
  historyBarsSetting?: number;
  engineId?: string;
  /** Active plugin engine id when `engineId` is omitted/empty. Default `'server'`. */
  activeEngineId?: string;
  endpoint?: string;
  /** `axis.chart.useMockBars` — product default true; omitted here keeps Sample/mock for callers without settings. */
  useMockBars?: boolean;
  /** Legacy `axis.datafeed.source`. A removed value resolves to Sample. */
  datafeedSource?: string;
  /** `axis.datafeed.exchange`. Empty means bybit. A removed id resolves to Sample. */
  defaultExchange?: string;
  /** Test seam for Coinbase public candles. */
  fetchCoinbase?: FetchCoinbaseBarsFn;
  /** Test seam for Bybit public klines. */
  fetchBybit?: FetchBybitBarsFn;
  signal?: AbortSignal;
  /** Directory of the sibling `*.axis.json` (relative `barsPath`). */
  chartDir?: string;
  /** First workspace folder (relative `barsPath`). */
  workspaceRoot?: string;
  /** All workspace folders (multi-root relative `barsPath`). */
  workspaceRoots?: string[];
  /** Injected file reader for CSV bars (tests). */
  readText?: (path: string) => Promise<string> | string;
  /**
   * Pine source for the script being run. When given, persisted inputs are
   * translated against the parsed declarations (id→title); otherwise the
   * stored map passes through untouched (legacy behaviour).
   */
  scriptSource?: string;
}

export interface ResolvedRunContext {
  doc: AxisChartDocV1;
  bars: OhlcvBar[];
  seriesKey: string;
  engineId: string;
  endpoint: string;
  mode: RunMode;
  /**
   * Last `chart.full` seq for this path (handshake=1 mock; history paint=2).
   * Run must paint seq > this.
   */
  seq: number;
  useMockBars: boolean;
  /** Persisted `scripts[].inputs` overrides, when present. */
  inputs?: Record<string, unknown>;
  /** Worker-style timeframe from `doc.interval`. Omitted when unknown. */
  timeframe?: string;
  /** Inclusive envelope start (visible range or full window). */
  fromBar?: number;
  /** Inclusive envelope end (visible range or full window). */
  toBar?: number;
  /** Shared resolver source label (tests / diagnostics). */
  barsSource?: BarsSource;
}

export type ResolveRunContextResult =
  | { ok: true; ctx: ResolvedRunContext }
  | { ok: false; error: string; reason?: 'aborted' };

function withDocInputs(
  ctx: ResolvedRunContext,
  scriptSource?: string,
): ResolvedRunContext {
  const decls = scriptSource !== undefined ? declarePineInputs(scriptSource) : undefined;
  const inputs = scriptInputsFromDoc(ctx.doc, decls);
  if (!inputs) return ctx;
  return { ...ctx, inputs };
}

/** Timeframe + envelope fields for a run. Omits keys when unset. */
export function runWindowFields(
  interval: string,
  barCount: number,
  range?: { from: number; to: number },
): { timeframe?: string; fromBar?: number; toBar?: number } {
  const timeframe = mapToWorkerTimeframe(interval);
  const win = barWindowFromVisibleRange(barCount, range);
  return {
    ...(timeframe ? { timeframe } : {}),
    ...(win ? { fromBar: win.fromBar, toBar: win.toBar } : {}),
  };
}

function finishRunContext(ctx: ResolvedRunContext, scriptSource?: string): ResolvedRunContext {
  return {
    ...withDocInputs(ctx, scriptSource),
    ...runWindowFields(
      ctx.doc.interval,
      ctx.bars.length,
      viewportForSeries(ctx.seriesKey, ctx.bars.length),
    ),
  };
}

function seqForSource(source: BarsSource): number {
  return source === 'mock' ? CHART_HANDSHAKE_SEQ : CHART_HISTORY_SEQ;
}

function fallbackMockContext(scriptSource?: string): ResolvedRunContext {
  const doc = defaultChartDocument();
  const session = buildChartSession({ doc, useMockBars: true, scriptSource });
  return finishRunContext({
    doc,
    bars: session.bars,
    seriesKey: session.seriesKey,
    engineId: 'server',
    endpoint: DEFAULT_ENGINE_ENDPOINT,
    mode: 'auto',
    seq: session.full.seq,
    useMockBars: true,
    barsSource: 'mock',
  }, scriptSource);
}

/**
 * Build run context from chart JSON text (sibling) or defaults.
 * Never throws. When mock is off and history fails, returns `{ ok: false }`.
 */
export async function resolveRunContext(
  chartJsonText: string | null | undefined,
  settings?: RunContextSettings,
): Promise<ResolveRunContextResult> {
  try {
    let doc: AxisChartDocV1 = defaultChartDocument();
    if (typeof chartJsonText === 'string' && chartJsonText.trim()) {
      const parsed = parseChartDocument(chartJsonText);
      if (!parsed.ok) {
        return { ok: false, error: `AXIS chart document is invalid: ${parsed.error}` };
      }
      doc = parsed.doc;
    }

    const engineId =
      (settings?.engineId?.trim()) ||
      (settings?.activeEngineId?.trim()) ||
      (doc.engine?.trim()) ||
      'server';
    const endpoint =
      (settings?.endpoint?.trim()) || DEFAULT_ENGINE_ENDPOINT;

    const seriesKey = buildSeriesKey(doc);
    const pathRoots = [
      settings?.chartDir,
      settings?.workspaceRoot,
      ...(settings?.workspaceRoots ?? []),
    ].filter((r): r is string => typeof r === 'string' && Boolean(r.trim()));

    const resolved = await resolveHistoryBars({
      doc,
      useMockBars: settings?.useMockBars,
      datafeedSource: settings?.datafeedSource,
      defaultExchange: settings?.defaultExchange,
      historyBarsSetting: settings?.historyBarsSetting,
      pathRoots,
      mockSeed: seriesKey,
      readText: settings?.readText,
      fetchCoinbase: settings?.fetchCoinbase,
      fetchBybit: settings?.fetchBybit,
      signal: settings?.signal,
    });

    if (!resolved.ok) {
      return { ok: false, error: resolved.error, reason: resolved.reason };
    }

    return {
      ok: true,
      ctx: finishRunContext({
        doc,
        bars: resolved.bars,
        seriesKey,
        engineId,
        endpoint,
        mode: 'auto',
        seq: seqForSource(resolved.source),
        useMockBars: resolved.useMockBars,
        barsSource: resolved.source,
      }, settings?.scriptSource),
    };
  } catch (e) {
    // Hostile settings / unexpected — only mock fallback when mock was requested.
    if (settings?.useMockBars === false) {
      const message = errorMessage(e);
      return { ok: false, error: `AXIS run context failed: ${message}` };
    }
    return { ok: true, ctx: fallbackMockContext(settings?.scriptSource) };
  }
}
