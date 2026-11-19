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
  BYBIT_MAX_KLINES,
  bybitInterval,
  bybitKlineUrl,
  bybitSpotSymbol,
  fetchBybitBars,
  mapBybitKlines,
  type CandleFetchLike,
} from './bybit-bars';

/** Newest first, as in the v5 example. [start ms, open, high, low, close, volume, turnover]. */
const FIXTURE = [
  ['1700003600000', '101', '110', '100', '109', '12', '1.2'],
  ['1700000000000', '95', '90', '105', '100', '8', '0.8'],
];

function envelope(list: unknown, retCode: unknown = 0, retMsg = 'OK'): string {
  return JSON.stringify({ retCode, retMsg, result: { list, category: 'spot', symbol: 'BTCUSDT' } });
}

describe('bybit spot symbol', () => {
  test('BTC/USDT maps to the v5 symbol BTCUSDT', () => {
    expect(bybitSpotSymbol('BTC/USDT')).toBe('BTCUSDT');
    expect(bybitSpotSymbol(' btc/usdt ')).toBe('BTCUSDT');
    expect(bybitSpotSymbol('BTCUSDT')).toBe('BTCUSDT');
    expect(bybitSpotSymbol('BTC-USD')).toBe('BTCUSD');
    expect(bybitSpotSymbol('')).toBe('');
    expect(bybitSpotSymbol('/')).toBe('');
  });

  test('intervals match the v5 tokens, including 4h as 240', () => {
    expect(bybitInterval('1m')).toBe('1');
    expect(bybitInterval('5m')).toBe('5');
    expect(bybitInterval('15m')).toBe('15');
    expect(bybitInterval('1h')).toBe('60');
    expect(bybitInterval('4h')).toBe('240');
    expect(bybitInterval('1d')).toBe('D');
    expect(bybitInterval('2h')).toBeNull();
    expect(bybitInterval('')).toBeNull();
  });
});

describe('mapBybitKlines', () => {
  test('fixture kline list becomes oldest-first OHLCV', () => {
    expect(mapBybitKlines(FIXTURE)).toEqual([
      { time: 1_700_000_000, open: 95, high: 100, low: 95, close: 100, volume: 8 },
      { time: 1_700_003_600, open: 101, high: 110, low: 100, close: 109, volume: 12 },
    ]);
  });

  test('drops bad rows, accepts second timestamps, and clamps volume', () => {
    const bars = mapBybitKlines([
      'nope',
      ['1', '1', '1', '1', '1'],
      ['0', '1', '2', '1', '1.5', '3'],
      ['1700000000', '1', '2', '0.5', '1.5', '3'],
      ['1700003600', '1', '2', '0.5', '1.5', -2],
      ['1700007200', 'x', '2', '0.5', '1.5', '1'],
    ]);
    expect(bars.map((b) => b.time)).toEqual([1_700_000_000, 1_700_003_600]);
    expect(bars[1]?.volume).toBe(0);
    expect(mapBybitKlines({ list: FIXTURE })).toEqual([]);
  });
});

describe('fetchBybitBars (injected fetch, no network)', () => {
  test('one spot kline request uses BTCUSDT and returns mapped bars', async () => {
    let headers: Record<string, string> = {};
    const fetchImpl: CandleFetchLike = async (_input, init) => {
      headers = init?.headers ?? {};
      return { ok: true, status: 200, text: async () => envelope(FIXTURE) };
    };
    const result = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1m',
      limit: 2,
      timeoutMs: 1000,
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bars[0]?.time).toBe(1_700_000_000);
    expect(result.bars).toHaveLength(2);
    const url = new URL(result.endpoint);
    expect(url.origin).toBe('https://api.bybit.com');
    expect(url.pathname).toBe('/v5/market/kline');
    expect(url.searchParams.get('category')).toBe('spot');
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(url.searchParams.get('interval')).toBe('1');
    expect(url.searchParams.get('limit')).toBe('2');
    expect(bybitKlineUrl('BTCUSDT', '240', 10)).toContain('interval=240');
    expect(headers.Accept).toBe('application/json');
    expect(JSON.stringify(headers).toLowerCase()).not.toMatch(/authorization|api-key|x-bapi/);
  });

  test('4h maps to interval 240 and a bad interval does not fetch', async () => {
    let interval = '';
    const ok = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '4h',
      limit: 1,
      fetchImpl: async (input) => {
        interval = new URL(input).searchParams.get('interval') ?? '';
        return { ok: true, status: 200, text: async () => envelope([FIXTURE[1]]) };
      },
    });
    expect(ok.ok).toBe(true);
    expect(interval).toBe('240');

    let calls = 0;
    const fetchImpl: CandleFetchLike = async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => envelope([]) };
    };
    const bad = await fetchBybitBars({ symbol: 'BTC/USDT', timeframe: '2h', fetchImpl });
    const empty = await fetchBybitBars({ symbol: '  ', timeframe: '1m', fetchImpl });
    expect(calls).toBe(0);
    expect(bad.ok).toBe(false);
    expect(empty.ok).toBe(false);
    if (bad.ok || empty.ok) return;
    expect(bad.error).toMatch(/2h/);
    expect(empty.error).toMatch(/BTC\/USDT/);
  });

  test('HTTP, retCode, empty list, and bad JSON are errors', async () => {
    const http = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'denied' }),
    });
    const blank = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({ ok: false, status: 502, text: async () => '' }),
    });
    const rejected = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => envelope([], 10001, 'params error'),
      }),
    });
    const noMsg = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ retCode: 1, result: { list: [] } }),
      }),
    });
    const empty = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => envelope([]) }),
    });
    const junk = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'not-json' }),
    });
    const arrayBody = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '[]' }),
    });
    const noList = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1h',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ retCode: 0, retMsg: 'OK', result: {} }),
      }),
    });
    for (const result of [http, blank, rejected, noMsg, empty, junk, arrayBody, noList]) {
      expect(result.ok).toBe(false);
    }
    if (http.ok || rejected.ok || empty.ok || noMsg.ok) return;
    expect(http.error).toMatch(/HTTP 403: denied/);
    expect(blank.error).toMatch(/HTTP 502$/);
    expect(rejected.error).toMatch(/params error/);
    expect(noMsg.error).toMatch(/rejected/);
    expect(empty.error).toMatch(/no candles/);
    expect(junk.error).toMatch(/non-JSON/);
    expect(arrayBody.error).toMatch(/unexpected body/);
    expect(noList.error).toMatch(/unexpected body/);
  });

  test('abort, network, read, and unexpected failures stay errors', async () => {
    const early = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1d',
      signal: AbortSignal.abort(),
      fetchImpl: async () => {
        throw new Error('should not run');
      },
    });
    expect(early.ok).toBe(false);
    if (early.ok) return;
    expect(early.reason).toBe('aborted');

    const controller = new AbortController();
    const aborted = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1d',
      signal: controller.signal,
      fetchImpl: async () => {
        controller.abort();
        throw 'aborted';
      },
    });
    expect(aborted.ok).toBe(false);
    if (aborted.ok) return;
    expect(aborted.reason).toBe('aborted');

    const down = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1d',
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
    expect(down.ok).toBe(false);
    if (down.ok) return;
    expect(down.error).toMatch(/network down/);

    const read = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '1d',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => {
          throw 'read';
        },
      }),
    });
    expect(read.ok).toBe(false);
    if (read.ok) return;
    expect(read.error).toMatch(/read/);

    const hostile = await fetchBybitBars({
      get symbol(): string {
        throw new Error('boom');
      },
      timeframe: '1m',
    });
    const hostileRaw = await fetchBybitBars({
      get symbol(): string {
        throw 'boom';
      },
      timeframe: '1m',
    });
    expect(hostile.ok).toBe(false);
    expect(hostileRaw.ok).toBe(false);
  });

  test('limit clamps to 1000 and the default fetch uses globalThis.fetch', async () => {
    let seen = '';
    const wide = await fetchBybitBars({
      symbol: 'BTC/USDT',
      timeframe: '5m',
      limit: 9_000,
      timeoutMs: Number.NaN,
      fetchImpl: async (input) => {
        seen = input;
        return { ok: true, status: 200, text: async () => envelope([FIXTURE[0]]) };
      },
    });
    expect(wide.ok).toBe(true);
    expect(new URL(seen).searchParams.get('limit')).toBe(String(BYBIT_MAX_KLINES));

    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(envelope([FIXTURE[0]]), { status: 200 })) as typeof fetch;
    try {
      const live = await fetchBybitBars({ symbol: 'BTC/USDT', timeframe: '15m', limit: 0 });
      expect(live.ok).toBe(true);
      if (!live.ok) return;
      expect(new URL(live.endpoint).searchParams.get('limit')).toBe(String(BYBIT_MAX_KLINES));
      expect(live.bars).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });
});
