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
 * Bybit v5 public kline. No API key. No orders.
 *
 * Docs: https://bybit-exchange.github.io/docs/v5/market/kline
 * GET https://api.bybit.com/v5/market/kline
 *
 * `category=spot` is required. The docs say an omitted category defaults to
 * `linear`, which is the wrong market for pair-form spot symbols.
 * `symbol` is uppercase with no separator (`BTCUSDT`). Chart pair form
 * `BASE/QUOTE` maps to that id at this boundary: `BTC/USDT` → `BTCUSDT`.
 *
 * `interval` is `1`, `5`, `15`, `60`, `240`, or `D` for the product intervals
 * `1m`, `5m`, `15m`, `1h`, `4h`, `1d`.
 * Each list row is `[startTime ms, open, high, low, close, volume, turnover]`,
 * newest first. One request, `limit` at most 1000.
 *
 * The request pipeline lives in `./bars/vendor-bars`; this module is the
 * Bybit venue config plus the Bybit-specific row parser.
 */

import type { OhlcvBar } from './mock-bars';
import { pairFormSymbol } from './series-key';
import { isPlainObject } from '../shared/guards';
import {
  type CandleFetchLike,
  type IntervalMapResult,
  type SpotKlineRequest,
  type SpotKlineResult,
  type SpotVenueConfig,
  fetchSpotKlines,
  finite,
  intervalNotSupported,
} from './bars/vendor-bars';

export type { CandleFetchLike };

export const BYBIT_KLINE_ORIGIN = 'https://api.bybit.com';

/** Spot, not linear. Omitting category would default to linear. */
export const BYBIT_KLINE_CATEGORY = 'spot';

/** Official max rows for one `/v5/market/kline` call. */
export const BYBIT_MAX_KLINES = 1000;

/** Same round-trip budget the old history client used. */
export const BYBIT_TIMEOUT_MS = 30_000;

const BYBIT_INTERVAL: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

export type BybitBarsRequest = SpotKlineRequest;

export type BybitBarsResult = SpotKlineResult;

/** `BTC/USDT` → `BTCUSDT`. Empty when the symbol cannot become a v5 symbol. */
export function bybitSpotSymbol(symbol: string): string {
  const pair = pairFormSymbol(symbol);
  if (!pair) return '';
  const id = pair.includes('/') ? pair.replace(/\//g, '') : pair.replace(/-/g, '');
  return /^[A-Z0-9]{2,}$/.test(id) ? id : '';
}

/** v5 interval token, or null when the product does not offer that bar size. */
export function bybitInterval(interval: string): string | null {
  const key = String(interval ?? '')
    .trim()
    .toLowerCase();
  return BYBIT_INTERVAL[key] ?? null;
}

function mapBybitInterval(interval: string): IntervalMapResult<string> {
  const mapped = bybitInterval(interval);
  if (mapped) return { ok: true, value: mapped };
  return intervalNotSupported('bybit', interval);
}

export function bybitKlineUrl(symbol: string, interval: string, limit: number): string {
  const params = new URLSearchParams({
    category: BYBIT_KLINE_CATEGORY,
    symbol,
    interval,
    limit: String(limit),
  });
  return `${BYBIT_KLINE_ORIGIN}/v5/market/kline?${params.toString()}`;
}

/**
 * Map a Bybit `result.list` (newest first) to OHLCV (unix seconds, oldest first).
 * Row shape: `[startTime, open, high, low, close, volume, turnover?]`.
 */
export function mapBybitKlines(raw: unknown): OhlcvBar[] {
  if (!Array.isArray(raw)) return [];
  const bars: OhlcvBar[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = finite(row[0]);
    const open = finite(row[1]);
    const high = finite(row[2]);
    const low = finite(row[3]);
    const close = finite(row[4]);
    const volume = finite(row[5]);
    if (
      time === null ||
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      volume === null
    ) {
      continue;
    }
    const sec = time > 1e11 ? Math.floor(time / 1000) : Math.floor(time);
    if (sec <= 0) continue;
    bars.push({
      time: sec,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: Math.max(0, volume),
    });
  }
  bars.sort((a, b) => a.time - b.time);
  return bars;
}

function parseBybitBody(json: unknown): { bars: OhlcvBar[] } | { error: string } {
  if (!isPlainObject(json)) {
    return { error: 'AXIS bybit: unexpected body.' };
  }
  const body = json as { retCode?: unknown; retMsg?: unknown; result?: { list?: unknown } };
  const retCode = Number(body.retCode);
  if (!Number.isFinite(retCode) || retCode !== 0) {
    const msg =
      typeof body.retMsg === 'string' && body.retMsg.trim() ? body.retMsg.trim() : 'rejected';
    return { error: `AXIS bybit: ${msg}` };
  }
  if (!Array.isArray(body.result?.list)) {
    return { error: 'AXIS bybit: unexpected body.' };
  }
  return { bars: mapBybitKlines(body.result.list) };
}

const BYBIT_VENUE: SpotVenueConfig<string> = {
  tag: 'bybit',
  maxBars: BYBIT_MAX_KLINES,
  timeoutMs: BYBIT_TIMEOUT_MS,
  mapInterval: mapBybitInterval,
  symbolToId: bybitSpotSymbol,
  symbolError: 'AXIS bybit: symbol must be pair form such as BTC/USDT.',
  buildUrl: (id, interval, count) => bybitKlineUrl(id, interval, count),
  parseBody: parseBybitBody,
};

/**
 * One public kline request. Never throws. Empty lists and HTTP failures
 * are errors — callers must not substitute Sample candles.
 */
export function fetchBybitBars(req: BybitBarsRequest): Promise<BybitBarsResult> {
  return fetchSpotKlines(BYBIT_VENUE, req);
}
