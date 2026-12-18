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
 * Single bar-source resolver for chart history paint and run context.
 * Priority: barsPath CSV → Sample (`useMockBars !== false`) → native venue
 * from `axis.datafeed.exchange` (`coinbase` or `bybit`).
 * A saved removed source or exchange resolves to Sample and does not fetch.
 * A Coinbase or Bybit HTTP failure or empty candle list is an error.
 * Never throws.
 */

import type { AxisChartDocV1 } from '../editors/chart-document';
import {
  fetchBybitBars,
  type BybitBarsRequest,
  type BybitBarsResult,
} from './bybit-bars';
import { resolveMockBarCount } from './chart-session';
import {
  fetchCoinbaseBars,
  type CoinbaseBarsRequest,
  type CoinbaseBarsResult,
} from './coinbase-bars';
import { loadOhlcvCsvFile, resolveBarsFilePath } from './csv-bars';
import { generateMockBars, type OhlcvBar } from './mock-bars';
import { selectNativeVenue } from './venue-exchange';
import { errorMessage } from '../shared/guards';

export type BarsSource = 'csv' | 'mock' | 'coinbase' | 'bybit';

export type FetchCoinbaseBarsFn = (req: CoinbaseBarsRequest) => Promise<CoinbaseBarsResult>;
export type FetchBybitBarsFn = (req: BybitBarsRequest) => Promise<BybitBarsResult>;

export interface ResolveHistoryBarsRequest {
  doc: Pick<AxisChartDocV1, 'barsPath' | 'exchange' | 'symbol' | 'interval' | 'historyBars'>;
  /** `axis.chart.useMockBars` — product default true. Omitted means Sample. */
  useMockBars?: boolean;
  /**
   * Legacy `axis.datafeed.source`. Empty or `venue` uses the exchange setting.
   * Any other saved value (including the old local-feed value) is Sample.
   */
  datafeedSource?: string;
  /**
   * `axis.datafeed.exchange` when the user has one. Empty means bybit.
   * A removed id does not fetch.
   */
  defaultExchange?: string;
  historyBarsSetting?: number;
  /** Directories used to resolve relative `barsPath` (chart dir, workspace roots). */
  pathRoots?: string[];
  /** PRNG seed for Sample/mock (use `seriesKey` so chart handshake and run match). */
  mockSeed?: string;
  readText?: (path: string) => Promise<string> | string;
  fetchCoinbase?: FetchCoinbaseBarsFn;
  fetchBybit?: FetchBybitBarsFn;
  signal?: AbortSignal;
}

export type ResolveHistoryBarsResult =
  | {
      ok: true;
      source: BarsSource;
      bars: OhlcvBar[];
      /** True when bars came from Sample/mock, including a removed setting. */
      useMockBars: boolean;
    }
  | { ok: false; error: string; reason?: 'aborted' };

function sampleBars(
  doc: ResolveHistoryBarsRequest['doc'],
  historyBarsSetting?: number,
  mockSeed?: string,
): OhlcvBar[] {
  const count = resolveMockBarCount(doc.historyBars, historyBarsSetting);
  return generateMockBars({
    count,
    interval: doc.interval || '1m',
    ...(mockSeed ? { seed: mockSeed } : {}),
  });
}

function sampleResult(
  doc: ResolveHistoryBarsRequest['doc'],
  historyBarsSetting?: number,
  mockSeed?: string,
): ResolveHistoryBarsResult {
  return {
    ok: true,
    source: 'mock',
    bars: sampleBars(doc, historyBarsSetting, mockSeed),
    useMockBars: true,
  };
}

/**
 * Resolve OHLCV bars with the shared chart/run priority rules.
 * Callers map `source` to seq / HostError / POST envelope themselves.
 */
export async function resolveHistoryBars(
  req: ResolveHistoryBarsRequest,
): Promise<ResolveHistoryBarsResult> {
  try {
    const doc = req.doc;
    const barsPath = typeof doc.barsPath === 'string' ? doc.barsPath.trim() : '';
    if (barsPath) {
      if (req.signal?.aborted) {
        return { ok: false, error: 'Aborted', reason: 'aborted' };
      }
      const roots = (req.pathRoots ?? []).filter(
        (r): r is string => typeof r === 'string' && Boolean(r.trim()),
      );
      const resolved = resolveBarsFilePath(barsPath, roots);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      const read =
        req.readText ??
        (async (p: string) => {
          const fs = await import('node:fs/promises');
          return fs.readFile(p, 'utf8');
        });
      // Multi-root workspaces: a relative CSV may live under a later folder.
      const candidates = [resolved.fsPath];
      for (const root of roots) {
        const one = resolveBarsFilePath(barsPath, [root]);
        if (one.ok && !candidates.includes(one.fsPath)) candidates.push(one.fsPath);
      }
      let lastError = '';
      for (const candidate of candidates) {
        const csv = await loadOhlcvCsvFile(candidate, read);
        if (req.signal?.aborted) {
          return { ok: false, error: 'Aborted', reason: 'aborted' };
        }
        if (csv.ok) {
          return { ok: true, source: 'csv', bars: csv.bars, useMockBars: false };
        }
        lastError = csv.error;
      }
      return { ok: false, error: lastError || 'AXIS CSV: no readable bars file' };
    }

    const useMockBars = req.useMockBars !== false;
    if (useMockBars) {
      return sampleResult(doc, req.historyBarsSetting, req.mockSeed);
    }

    const choice = selectNativeVenue({
      settingExchange: req.defaultExchange,
      datafeedSource: req.datafeedSource,
    });
    if (choice.kind === 'sample') {
      return sampleResult(doc, req.historyBarsSetting, req.mockSeed);
    }

    const limit = resolveMockBarCount(doc.historyBars, req.historyBarsSetting);
    const venueReq = {
      symbol: doc.symbol,
      timeframe: doc.interval || '1m',
      limit,
      signal: req.signal,
    };
    const venue =
      choice.id === 'coinbase'
        ? await (req.fetchCoinbase ?? fetchCoinbaseBars)(venueReq)
        : await (req.fetchBybit ?? fetchBybitBars)(venueReq);
    if (!venue.ok) {
      return { ok: false, error: venue.error, reason: venue.reason };
    }
    if (!venue.bars.length) {
      return {
        ok: false,
        error: `AXIS history: ${choice.id} returned no bars.`,
      };
    }
    return { ok: true, source: choice.id, bars: venue.bars, useMockBars: false };
  } catch (e) {
    const message = errorMessage(e);
    return { ok: false, error: `AXIS history: resolve failed: ${message}` };
  }
}
