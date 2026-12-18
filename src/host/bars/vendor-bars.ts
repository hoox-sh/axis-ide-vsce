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
 * Shared spot-kline venue client. Bybit and Coinbase each keep their own
 * module with the venue-specific bits (symbol mapping, interval table, row
 * parser, error envelope); everything else — clamping, fetching, timeouts,
 * the never-throw result union — lives here exactly once.
 */

import { combineAbortSignalsWithCleanup } from '../../run/engine-http';
import { errorMessage } from '../../shared/guards';
import { MOCK_BARS_CAP, type OhlcvBar } from '../mock-bars';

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

export interface SpotKlineRequest {
  symbol: string;
  timeframe: string;
  limit?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: CandleFetchLike;
}

export interface SpotKlineTimedRequest extends SpotKlineRequest {
  /** Injected clock (ms) so tests can assert start/end without a live clock. */
  nowMs?: number;
}

export type SpotKlineResult =
  | { ok: true; bars: OhlcvBar[]; endpoint: string }
  | { ok: false; error: string; reason?: 'aborted' };

export type IntervalMapResult<Interval> =
  | { ok: true; value: Interval }
  | { ok: false; error: string };

/** Shared `interval <label> is not supported` error for venue mappers. */
export function intervalNotSupported(tag: string, interval: string): IntervalMapResult<never> {
  const label = String(interval ?? '').trim() || '(empty)';
  return { ok: false, error: `AXIS ${tag}: interval ${label} is not supported.` };
}

/** `Number(value)` when finite, else null. */
export function finite(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Clamp a requested bar count to `maxBars` and the global mock cap. */
export function clampCount(limit: number | undefined, maxBars: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return maxBars;
  }
  return Math.min(Math.floor(limit), maxBars, MOCK_BARS_CAP);
}

/** Default fetch: thin wrapper over `globalThis.fetch` with a text() body. */
export async function defaultFetch(
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
): Promise<{ ok: boolean; status: number; text(): Promise<string> }> {
  const res = await globalThis.fetch(input, init);
  return { ok: res.ok, status: res.status, text: () => res.text() };
}

export interface SpotVenueConfig<Interval> {
  /** Error-message tag, e.g. `bybit` → `AXIS bybit: …`. */
  readonly tag: string;
  /** Official per-request cap for the venue. */
  readonly maxBars: number;
  readonly timeoutMs: number;
  /** Map the product interval to the venue-native token. */
  mapInterval(interval: string): IntervalMapResult<Interval>;
  /** Resolve a pair-form symbol to the venue id, or `''` when invalid. */
  symbolToId(symbol: string): string;
  /** Error returned when the symbol cannot map to a venue id. */
  readonly symbolError: string;
  /** Build the request URL for one page of klines. */
  buildUrl(id: string, interval: Interval, count: number, nowMs: number): string;
  /** Parse the JSON body into bars, or an error message. */
  parseBody(json: unknown): { bars: OhlcvBar[] } | { error: string };
  /** Detail suffix for non-2xx responses. Defaults to `text.slice(0, 200)`. */
  httpErrorDetail?(text: string): string;
}

/**
 * One public kline request for a spot venue. Never throws. Empty lists and
 * HTTP failures are errors — callers must not substitute Sample candles.
 */
export async function fetchSpotKlines<Interval>(
  cfg: SpotVenueConfig<Interval>,
  req: SpotKlineRequest & { nowMs?: number },
): Promise<SpotKlineResult> {
  try {
    const id = cfg.symbolToId(req.symbol);
    if (!id) {
      return { ok: false, error: cfg.symbolError };
    }
    const mapped = cfg.mapInterval(req.timeframe);
    if (!mapped.ok) {
      return { ok: false, error: mapped.error };
    }
    if (req.signal?.aborted) {
      return { ok: false, error: `AXIS ${cfg.tag}: fetch aborted.`, reason: 'aborted' };
    }

    const count = clampCount(req.limit, cfg.maxBars);
    const nowMs =
      typeof req.nowMs === 'number' && Number.isFinite(req.nowMs) ? req.nowMs : Date.now();
    const url = cfg.buildUrl(id, mapped.value, count, nowMs);
    const timeoutMs =
      typeof req.timeoutMs === 'number' && Number.isFinite(req.timeoutMs) && req.timeoutMs > 0
        ? req.timeoutMs
        : cfg.timeoutMs;
    const combined = combineAbortSignalsWithCleanup(req.signal, AbortSignal.timeout(timeoutMs));
    const signal = combined.signal;
    const fetchImpl = req.fetchImpl ?? defaultFetch;
    let res: { ok: boolean; status: number; text(): Promise<string> };
    try {
      res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'AXIS-IDE' },
        signal,
      });
    } catch (e) {
      combined.cleanup();
      if (req.signal?.aborted) {
        return { ok: false, error: `AXIS ${cfg.tag}: fetch aborted.`, reason: 'aborted' };
      }
      return { ok: false, error: `AXIS ${cfg.tag}: request failed (${errorMessage(e)}).` };
    }

    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      combined.cleanup();
      return { ok: false, error: `AXIS ${cfg.tag}: response read failed (${errorMessage(e)}).` };
    }
    combined.cleanup();
    if (!res.ok) {
      const detail = cfg.httpErrorDetail ? cfg.httpErrorDetail(text) : text.slice(0, 200);
      return { ok: false, error: `AXIS ${cfg.tag}: HTTP ${res.status}${detail ? `: ${detail}` : ''}` };
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: `AXIS ${cfg.tag}: non-JSON body.` };
    }
    const parsed = cfg.parseBody(json);
    if ('error' in parsed) {
      return { ok: false, error: parsed.error };
    }
    const bars = parsed.bars.slice(-count);
    if (!bars.length) {
      return { ok: false, error: `AXIS ${cfg.tag}: no candles.` };
    }
    return { ok: true, bars, endpoint: url };
  } catch (e) {
    return { ok: false, error: `AXIS ${cfg.tag}: unexpected failure: ${errorMessage(e)}` };
  }
}
