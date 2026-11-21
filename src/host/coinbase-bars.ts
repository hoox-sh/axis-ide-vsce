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
 * Coinbase Exchange public candles. No API key. No orders.
 *
 * Docs: https://docs.cdp.coinbase.com/exchange/reference/exchangerestapi_getproductcandles
 * GET https://api.exchange.coinbase.com/products/{product_id}/candles
 *
 * Each bucket is `[time, low, high, open, close, volume]` (unix seconds).
 * `granularity` is one of 60, 300, 900, 3600, 21600, 86400. There is no 4h
 * bucket; that interval is an error, not a second request.
 * One request returns at most 300 candles. Start/end are aligned so the
 * window is not rejected for being wider than 300 buckets.
 *
 * Symbol boundary: chart pair form `BASE/QUOTE` (and catalog load-form such
 * as `BTCUSDT` → `BTC/USDT`) becomes the product id `BASE-QUOTE`.
 * `BTC/USD` → `BTC-USD`. Callers never need to type the hyphen id.
 *
 * The request pipeline lives in `./bars/vendor-bars`; this module is the
 * Coinbase venue config plus the Coinbase-specific row parser.
 */

import type { OhlcvBar } from './mock-bars';
import { pairFormSymbol } from './series-key';
import { isPlainObject } from '../shared/guards';
import {
  type CandleFetchLike,
  type IntervalMapResult,
  type SpotKlineResult,
  type SpotKlineTimedRequest,
  type SpotVenueConfig,
  fetchSpotKlines,
  finite,
  intervalNotSupported,
} from './bars/vendor-bars';

export type { CandleFetchLike };

export const COINBASE_CANDLES_ORIGIN = 'https://api.exchange.coinbase.com';

/** Official max buckets for one Get Product Candles call. */
export const COINBASE_MAX_CANDLES = 300;

/** Same round-trip budget the old history client used. */
export const COINBASE_TIMEOUT_MS = 30_000;

/** Product intervals Coinbase Exchange actually buckets. `4h` is absent. */
const COINBASE_GRANULARITY: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
};

export type CoinbaseBarsRequest = SpotKlineTimedRequest;

export type CoinbaseBarsResult = SpotKlineResult;

/** `BTC/USD` → `BTC-USD`. Empty when the symbol cannot become a product id. */
export function coinbaseProductId(symbol: string): string {
  const pair = pairFormSymbol(symbol);
  if (!pair) return '';
  const id = pair.includes('/') ? pair.replace(/\//g, '-') : pair;
  return /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(id) ? id : '';
}

/** Seconds, `'4h'` when the product interval has no Coinbase bucket, or null. */
export function coinbaseGranularity(interval: string): number | '4h' | null {
  const key = String(interval ?? '')
    .trim()
    .toLowerCase();
  if (key === '4h') return '4h';
  return COINBASE_GRANULARITY[key] ?? null;
}

function mapCoinbaseInterval(interval: string): IntervalMapResult<number> {
  const granularity = coinbaseGranularity(interval);
  if (granularity === '4h') {
    return {
      ok: false,
      error:
        'AXIS coinbase: interval 4h is not offered by Coinbase Exchange public candles (60, 300, 900, 3600, 21600, 86400).',
    };
  }
  if (granularity === null) {
    return intervalNotSupported('coinbase', interval);
  }
  return { ok: true, value: granularity };
}

/** Inclusive window of `count` buckets ending on a granularity boundary. */
export function coinbaseWindow(
  granularity: number,
  count: number,
  nowMs: number,
): { start: number; end: number } {
  const endSec = Math.floor(nowMs / 1000);
  const end = endSec - (endSec % granularity);
  const start = end - granularity * (count - 1);
  return { start, end };
}

export function coinbaseCandlesUrl(
  productId: string,
  granularity: number,
  start: number,
  end: number,
): string {
  const params = new URLSearchParams({
    granularity: String(granularity),
    start: String(start),
    end: String(end),
  });
  return `${COINBASE_CANDLES_ORIGIN}/products/${encodeURIComponent(productId)}/candles?${params.toString()}`;
}

/**
 * Map a Coinbase candle list to OHLCV (unix seconds, oldest first).
 * Rows that are not `[time, low, high, open, close, volume?]` are dropped.
 */
export function mapCoinbaseCandles(raw: unknown): OhlcvBar[] {
  if (!Array.isArray(raw)) return [];
  const bars: OhlcvBar[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = finite(row[0]);
    const low = finite(row[1]);
    const high = finite(row[2]);
    const open = finite(row[3]);
    const close = finite(row[4]);
    const volume = row.length >= 6 ? finite(row[5]) : 0;
    if (time === null || low === null || high === null || open === null || close === null) {
      continue;
    }
    if (volume === null) continue;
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

/** Prefer the venue's `{message}` over the raw body slice for HTTP errors. */
function coinbaseHttpErrorDetail(text: string): string {
  const fallback = text.slice(0, 200);
  try {
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed?.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // keep the raw slice
  }
  return fallback;
}

function parseCoinbaseBody(json: unknown): { bars: OhlcvBar[] } | { error: string } {
  if (isPlainObject(json)) {
    const message = (json as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return { error: `AXIS coinbase: ${message.trim()}` };
    }
    return { error: 'AXIS coinbase: unexpected body.' };
  }
  return { bars: mapCoinbaseCandles(json) };
}

const COINBASE_VENUE: SpotVenueConfig<number> = {
  tag: 'coinbase',
  maxBars: COINBASE_MAX_CANDLES,
  timeoutMs: COINBASE_TIMEOUT_MS,
  mapInterval: mapCoinbaseInterval,
  symbolToId: coinbaseProductId,
  symbolError: 'AXIS coinbase: symbol must be pair form such as BTC/USD.',
  buildUrl: (id, granularity, count, nowMs) => {
    const { start, end } = coinbaseWindow(granularity, count, nowMs);
    return coinbaseCandlesUrl(id, granularity, start, end);
  },
  parseBody: parseCoinbaseBody,
  httpErrorDetail: coinbaseHttpErrorDetail,
};

/**
 * One public candle request. Never throws. Empty lists and HTTP failures
 * are errors — callers must not substitute Sample candles.
 */
export function fetchCoinbaseBars(req: CoinbaseBarsRequest): Promise<CoinbaseBarsResult> {
  return fetchSpotKlines(COINBASE_VENUE, req);
}
