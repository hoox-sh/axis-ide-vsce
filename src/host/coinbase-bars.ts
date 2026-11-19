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
 */

import { combineAbortSignals } from '../run/engine-http';
import { MOCK_BARS_CAP, type OhlcvBar } from './mock-bars';
import { pairFormSymbol } from './series-key';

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

export type CandleFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface CoinbaseBarsRequest {
  symbol: string;
  timeframe: string;
  limit?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Injected clock (ms) so tests can assert start/end without a live clock. */
  nowMs?: number;
  fetchImpl?: CandleFetchLike;
}

export type CoinbaseBarsResult =
  | { ok: true; bars: OhlcvBar[]; endpoint: string }
  | { ok: false; error: string; reason?: 'aborted' };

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

function clampCount(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return COINBASE_MAX_CANDLES;
  }
  return Math.min(Math.floor(limit), COINBASE_MAX_CANDLES, MOCK_BARS_CAP);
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

function finite(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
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

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function defaultFetch(
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
): Promise<{ ok: boolean; status: number; text(): Promise<string> }> {
  const res = await globalThis.fetch(input, init);
  return { ok: res.ok, status: res.status, text: () => res.text() };
}

/**
 * One public candle request. Never throws. Empty lists and HTTP failures
 * are errors — callers must not substitute Sample candles.
 */
export async function fetchCoinbaseBars(req: CoinbaseBarsRequest): Promise<CoinbaseBarsResult> {
  try {
    const productId = coinbaseProductId(req.symbol);
    if (!productId) {
      return {
        ok: false,
        error: 'AXIS coinbase: symbol must be pair form such as BTC/USD.',
      };
    }
    const granularity = coinbaseGranularity(req.timeframe);
    if (granularity === '4h') {
      return {
        ok: false,
        error:
          'AXIS coinbase: interval 4h is not offered by Coinbase Exchange public candles (60, 300, 900, 3600, 21600, 86400).',
      };
    }
    if (granularity === null) {
      const label = String(req.timeframe ?? '').trim() || '(empty)';
      return { ok: false, error: `AXIS coinbase: interval ${label} is not supported.` };
    }
    if (req.signal?.aborted) {
      return { ok: false, error: 'AXIS coinbase: fetch aborted.', reason: 'aborted' };
    }

    const count = clampCount(req.limit);
    const nowMs =
      typeof req.nowMs === 'number' && Number.isFinite(req.nowMs) ? req.nowMs : Date.now();
    const window = coinbaseWindow(granularity, count, nowMs);
    const url = coinbaseCandlesUrl(productId, granularity, window.start, window.end);
    const timeoutMs =
      typeof req.timeoutMs === 'number' && Number.isFinite(req.timeoutMs) && req.timeoutMs > 0
        ? req.timeoutMs
        : COINBASE_TIMEOUT_MS;
    const signal = combineAbortSignals(req.signal, AbortSignal.timeout(timeoutMs));
    const fetchImpl = req.fetchImpl ?? defaultFetch;
    let res: { ok: boolean; status: number; text(): Promise<string> };
    try {
      res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'AXIS-IDE' },
        signal,
      });
    } catch (e) {
      if (req.signal?.aborted) {
        return { ok: false, error: 'AXIS coinbase: fetch aborted.', reason: 'aborted' };
      }
      return { ok: false, error: `AXIS coinbase: request failed (${errorMessage(e)}).` };
    }

    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      return { ok: false, error: `AXIS coinbase: response read failed (${errorMessage(e)}).` };
    }
    if (!res.ok) {
      let detail = text.slice(0, 200);
      try {
        const parsed = JSON.parse(text) as { message?: unknown };
        if (typeof parsed?.message === 'string' && parsed.message.trim()) {
          detail = parsed.message.trim();
        }
      } catch {
        // keep the raw slice
      }
      return {
        ok: false,
        error: `AXIS coinbase: HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
      };
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: 'AXIS coinbase: non-JSON body.' };
    }
    if (json !== null && typeof json === 'object' && !Array.isArray(json)) {
      const message = (json as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim()) {
        return { ok: false, error: `AXIS coinbase: ${message.trim()}` };
      }
      return { ok: false, error: 'AXIS coinbase: unexpected body.' };
    }
    const bars = mapCoinbaseCandles(json).slice(-count);
    if (!bars.length) return { ok: false, error: 'AXIS coinbase: no candles.' };
    return { ok: true, bars, endpoint: url };
  } catch (e) {
    return { ok: false, error: `AXIS coinbase: unexpected failure: ${errorMessage(e)}` };
  }
}
