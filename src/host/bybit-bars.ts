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
 */

import { combineAbortSignals } from '../run/engine-http';
import { MOCK_BARS_CAP, type OhlcvBar } from './mock-bars';
import { pairFormSymbol } from './series-key';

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

export interface BybitBarsRequest {
  symbol: string;
  timeframe: string;
  limit?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: CandleFetchLike;
}

export type BybitBarsResult =
  | { ok: true; bars: OhlcvBar[]; endpoint: string }
  | { ok: false; error: string; reason?: 'aborted' };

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

function clampCount(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return BYBIT_MAX_KLINES;
  }
  return Math.min(Math.floor(limit), BYBIT_MAX_KLINES, MOCK_BARS_CAP);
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

function finite(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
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
 * One public kline request. Never throws. Empty lists and HTTP failures
 * are errors — callers must not substitute Sample candles.
 */
export async function fetchBybitBars(req: BybitBarsRequest): Promise<BybitBarsResult> {
  try {
    const symbol = bybitSpotSymbol(req.symbol);
    if (!symbol) {
      return {
        ok: false,
        error: 'AXIS bybit: symbol must be pair form such as BTC/USDT.',
      };
    }
    const interval = bybitInterval(req.timeframe);
    if (!interval) {
      const label = String(req.timeframe ?? '').trim() || '(empty)';
      return { ok: false, error: `AXIS bybit: interval ${label} is not supported.` };
    }
    if (req.signal?.aborted) {
      return { ok: false, error: 'AXIS bybit: fetch aborted.', reason: 'aborted' };
    }

    const count = clampCount(req.limit);
    const url = bybitKlineUrl(symbol, interval, count);
    const timeoutMs =
      typeof req.timeoutMs === 'number' && Number.isFinite(req.timeoutMs) && req.timeoutMs > 0
        ? req.timeoutMs
        : BYBIT_TIMEOUT_MS;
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
        return { ok: false, error: 'AXIS bybit: fetch aborted.', reason: 'aborted' };
      }
      return { ok: false, error: `AXIS bybit: request failed (${errorMessage(e)}).` };
    }

    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      return { ok: false, error: `AXIS bybit: response read failed (${errorMessage(e)}).` };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: `AXIS bybit: HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
      };
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: 'AXIS bybit: non-JSON body.' };
    }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) {
      return { ok: false, error: 'AXIS bybit: unexpected body.' };
    }
    const body = json as { retCode?: unknown; retMsg?: unknown; result?: { list?: unknown } };
    const retCode = Number(body.retCode);
    if (!Number.isFinite(retCode) || retCode !== 0) {
      const msg = typeof body.retMsg === 'string' && body.retMsg.trim() ? body.retMsg.trim() : 'rejected';
      return { ok: false, error: `AXIS bybit: ${msg}` };
    }
    if (!Array.isArray(body.result?.list)) {
      return { ok: false, error: 'AXIS bybit: unexpected body.' };
    }
    const bars = mapBybitKlines(body.result.list).slice(-count);
    if (!bars.length) return { ok: false, error: 'AXIS bybit: no candles.' };
    return { ok: true, bars, endpoint: url };
  } catch (e) {
    return { ok: false, error: `AXIS bybit: unexpected failure: ${errorMessage(e)}` };
  }
}
