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

import { describe, expect, test } from 'bun:test';
import {
  COINBASE_MAX_CANDLES,
  coinbaseCandlesUrl,
  coinbaseGranularity,
  coinbaseProductId,
  coinbaseWindow,
  fetchCoinbaseBars,
  mapCoinbaseCandles,
  type CandleFetchLike,
} from './coinbase-bars';

/** Official bucket order: [time, low, high, open, close, volume]. Newest first. */
const FIXTURE = [
  [1_700_003_600, 100, 110, 101, 109, 12],
  [1_700_000_000, 90, 80, 95, 100, 8],
];

describe('coinbase product id', () => {
  test('BTC/USD maps to BTC-USD and does not require the hyphen form', () => {
    expect(coinbaseProductId('BTC/USD')).toBe('BTC-USD');
    expect(coinbaseProductId(' btc/usd ')).toBe('BTC-USD');
    expect(coinbaseProductId('BTC-USD')).toBe('BTC-USD');
    expect(coinbaseProductId('BTCUSDT')).toBe('BTC-USDT');
    expect(coinbaseProductId('')).toBe('');
    expect(coinbaseProductId('BTC')).toBe('');
  });

  test('granularity matches the Exchange seconds list and rejects 4h', () => {
    expect(coinbaseGranularity('1m')).toBe(60);
    expect(coinbaseGranularity('5m')).toBe(300);
    expect(coinbaseGranularity('15m')).toBe(900);
    expect(coinbaseGranularity('1h')).toBe(3600);
    expect(coinbaseGranularity('1d')).toBe(86400);
    expect(coinbaseGranularity('4h')).toBe('4h');
    expect(coinbaseGranularity('2h')).toBeNull();
    expect(coinbaseGranularity('')).toBeNull();
  });
});

describe('mapCoinbaseCandles', () => {
  test('fixture JSON becomes oldest-first OHLCV and clamps inverted high/low', () => {
    const bars = mapCoinbaseCandles(FIXTURE);
    expect(bars).toEqual([
      { time: 1_700_000_000, open: 95, high: 100, low: 90, close: 100, volume: 8 },
      { time: 1_700_003_600, open: 101, high: 110, low: 100, close: 109, volume: 12 },
    ]);
  });

  test('drops bad rows, accepts a missing volume, and converts millisecond time', () => {
    const bars = mapCoinbaseCandles([
      'nope',
      [1, 1, 1, 1],
      [0, 1, 1, 1, 1, 1],
      [-5, 1, 1, 1, 1, 1],
      [1_700_000_000_000, 1, 2, 1, 1.5, 3],
      [1_700_003_600, 1, 2, 1, 1.5],
      [1_700_007_200, 1, 2, 1, 1.5, -4],
      [1_700_010_800, 'x', 2, 1, 1.5, 1],
    ]);
    expect(bars.map((b) => b.time)).toEqual([1_700_000_000, 1_700_003_600, 1_700_007_200]);
    expect(bars[1]?.volume).toBe(0);
    expect(bars[2]?.volume).toBe(0);
    expect(mapCoinbaseCandles({ candles: FIXTURE })).toEqual([]);
    expect(mapCoinbaseCandles(null)).toEqual([]);
  });
});

describe('fetchCoinbaseBars (injected fetch, no network)', () => {
  const nowMs = 1_700_003_600_000;

  test('one request uses the public candles URL and returns mapped bars', async () => {
    let seen = '';
    let headers: Record<string, string> = {};
    const fetchImpl: CandleFetchLike = async (input, init) => {
      seen = input;
      headers = init?.headers ?? {};
      return { ok: true, status: 200, text: async () => JSON.stringify(FIXTURE) };
    };
    const result = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1h',
      limit: 3,
      nowMs,
      timeoutMs: 1000,
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bars).toHaveLength(2);
    expect(result.bars[0]?.time).toBe(1_700_000_000);
    const url = new URL(result.endpoint);
    expect(url.origin).toBe('https://api.exchange.coinbase.com');
    expect(url.pathname).toBe('/products/BTC-USD/candles');
    expect(url.searchParams.get('granularity')).toBe('3600');
    const start = Number(url.searchParams.get('start'));
    const end = Number(url.searchParams.get('end'));
    expect(end % 3600).toBe(0);
    expect(end - start).toBe(3600 * 2);
    expect(seen).toBe(result.endpoint);
    expect(headers.Accept).toBe('application/json');
    expect(JSON.stringify(headers).toLowerCase()).not.toMatch(/authorization|cb-access|api-key/);
  });

  test('4h and unknown intervals do not call fetch', async () => {
    let calls = 0;
    const fetchImpl: CandleFetchLike = async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => '[]' };
    };
    const four = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '4h',
      fetchImpl,
    });
    const bad = await fetchCoinbaseBars({ symbol: 'BTC/USD', timeframe: '2h', fetchImpl });
    const empty = await fetchCoinbaseBars({ symbol: '   ', timeframe: '1m', fetchImpl });
    expect(calls).toBe(0);
    expect(four.ok).toBe(false);
    expect(bad.ok).toBe(false);
    expect(empty.ok).toBe(false);
    if (four.ok || bad.ok || empty.ok) return;
    expect(four.error).toMatch(/4h/);
    expect(bad.error).toMatch(/2h/);
    expect(empty.error).toMatch(/BTC\/USD/);
  });

  test('HTTP failure, empty list, and non-JSON are errors', async () => {
    const http = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ message: 'NotFound' }),
      }),
    });
    const raw = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'nope' }),
    });
    const bare = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: false, status: 400, text: async () => '{"error":"x"}' }),
    });
    const emptyStatus = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: false, status: 400, text: async () => '' }),
    });
    const empty = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '[]' }),
    });
    const junk = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'not-json' }),
    });
    const message = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ message: 'Granularity too small' }),
      }),
    });
    const object = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{}' }),
    });
    const nulled = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'null' }),
    });
    for (const result of [http, raw, bare, emptyStatus, empty, junk, message, object, nulled]) {
      expect(result.ok).toBe(false);
    }
    if (http.ok || empty.ok || message.ok || raw.ok) return;
    expect(http.error).toMatch(/HTTP 404: NotFound/);
    expect(raw.error).toMatch(/HTTP 500: nope/);
    expect(bare.error).toMatch(/HTTP 400/);
    expect(emptyStatus.error).toMatch(/HTTP 400$/);
    expect(empty.error).toMatch(/no candles/);
    expect(junk.error).toMatch(/non-JSON/);
    expect(message.error).toMatch(/Granularity/);
    expect(object.error).toMatch(/unexpected body/);
    expect(nulled.error).toMatch(/no candles/);
  });

  test('abort, network, read, and unexpected failures stay errors', async () => {
    const early = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      signal: AbortSignal.abort(),
      fetchImpl: async () => {
        throw new Error('should not run');
      },
    });
    expect(early).toEqual({ ok: false, error: 'AXIS coinbase: fetch aborted.', reason: 'aborted' });

    const controller = new AbortController();
    const aborted = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      signal: controller.signal,
      fetchImpl: async () => {
        controller.abort();
        throw new DOMException('The operation was aborted.', 'AbortError');
      },
    });
    expect(aborted.ok).toBe(false);
    if (aborted.ok) return;
    expect(aborted.reason).toBe('aborted');

    const down = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
    const downRaw = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => {
        throw 'down';
      },
    });
    expect(down.ok).toBe(false);
    expect(downRaw.ok).toBe(false);
    if (down.ok || downRaw.ok) return;
    expect(down.error).toMatch(/network down/);
    expect(downRaw.error).toMatch(/down/);

    const read = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      nowMs,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => {
          throw new Error('read');
        },
      }),
    });
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.error).toMatch(/read/);

    const hostile = await fetchCoinbaseBars({
      get symbol(): string {
        throw new Error('boom');
      },
      timeframe: '1m',
    });
    const hostileRaw = await fetchCoinbaseBars({
      get symbol(): string {
        throw 'boom';
      },
      timeframe: '1m',
    });
    expect(hostile.ok).toBe(false);
    expect(hostileRaw.ok).toBe(false);
    if (hostile.ok || hostileRaw.ok) return;
    expect(hostile.error).toMatch(/boom/);
    expect(hostileRaw.error).toMatch(/boom/);
  });

  test('limit clamps to 300 and the default fetch uses globalThis.fetch', async () => {
    const wide = coinbaseWindow(60, COINBASE_MAX_CANDLES, nowMs);
    expect(wide.end - wide.start).toBe(60 * (COINBASE_MAX_CANDLES - 1));
    let limitSeen = '';
    const result = await fetchCoinbaseBars({
      symbol: 'BTC/USD',
      timeframe: '1m',
      limit: 50_000,
      nowMs,
      timeoutMs: 0,
      fetchImpl: async (input) => {
        limitSeen = input;
        return { ok: true, status: 200, text: async () => JSON.stringify([FIXTURE[1]]) };
      },
    });
    expect(result.ok).toBe(true);
    const url = new URL(limitSeen);
    const start = Number(url.searchParams.get('start'));
    const end = Number(url.searchParams.get('end'));
    expect(end - start).toBe(60 * (COINBASE_MAX_CANDLES - 1));

    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify([FIXTURE[1]]), { status: 200 })) as typeof fetch;
    try {
      const live = await fetchCoinbaseBars({
        symbol: 'BTC/USD',
        timeframe: '1d',
        limit: Number.NaN,
        nowMs: Number.NaN,
      });
      expect(live.ok).toBe(true);
      if (!live.ok) return;
      expect(live.endpoint).toContain('/products/BTC-USD/candles');
      expect(live.bars).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });
});
