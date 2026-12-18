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
import { resolveRunContext } from '../run/run-context';
import { buildSeriesKey } from './chart-session';
import { generateMockBars } from './mock-bars';
import { resolveHistoryBars, type FetchBybitBarsFn, type FetchCoinbaseBarsFn } from './resolve-bars';

const BAR = {
  time: 1_700_000_000,
  open: 1,
  high: 2,
  low: 0.5,
  close: 1.5,
  volume: 9,
};

const DOC = {
  barsPath: '',
  exchange: 'binance',
  symbol: 'BTC/USDT',
  interval: '1h',
  historyBars: 40,
};

function seams(): {
  coinbase: FetchCoinbaseBarsFn;
  bybit: FetchBybitBarsFn;
  counts: { coinbase: number; bybit: number };
} {
  const counts = { coinbase: 0, bybit: 0 };
  return {
    counts,
    coinbase: async () => {
      counts.coinbase += 1;
      return { ok: true, bars: [BAR], endpoint: 'https://api.exchange.coinbase.com/x' };
    },
    bybit: async () => {
      counts.bybit += 1;
      return { ok: true, bars: [BAR], endpoint: 'https://api.bybit.com/x' };
    },
  };
}

describe('resolveHistoryBars (shared chart/run source)', () => {
  test('a pre-aborted signal does not read a barsPath CSV', async () => {
    const ac = new AbortController();
    ac.abort();
    let reads = 0;
    const result = await resolveHistoryBars({
      doc: { ...DOC, barsPath: 'fixtures/sample-bars.csv' },
      pathRoots: ['/ws'],
      signal: ac.signal,
      readText: () => {
        reads += 1;
        return 'time,open,high,low,close,volume\n1,1,1,1,1,1\n';
      },
    });
    expect(reads).toBe(0);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('aborted');
  });

  test('CSV beats Sample and does not call either venue', async () => {
    const { coinbase, bybit, counts } = seams();
    const csv = 'time,open,high,low,close,volume\n1700000000,1,2,0.5,1.5,9\n';
    const result = await resolveHistoryBars({
      doc: { ...DOC, barsPath: 'fixtures/sample-bars.csv' },
      useMockBars: true,
      defaultExchange: 'coinbase',
      pathRoots: ['/ws'],
      readText: async (p) => {
        expect(p).toBe('/ws/fixtures/sample-bars.csv');
        return csv;
      },
      fetchCoinbase: coinbase,
      fetchBybit: bybit,
    });
    expect(counts).toEqual({ coinbase: 0, bybit: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe('csv');
    expect(result.useMockBars).toBe(false);
    expect(result.bars[0]?.close).toBe(1.5);
  });

  test('a relative CSV is found under a later workspace root', async () => {
    const csv = 'time,open,high,low,close,volume\n1700000000,1,2,0.5,1.5,9\n';
    const result = await resolveHistoryBars({
      doc: { ...DOC, barsPath: 'data/bars.csv' },
      pathRoots: ['/ws-one', '/ws-two'],
      readText: async (p) => {
        if (p === '/ws-two/data/bars.csv') return csv;
        throw new Error('ENOENT');
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.source).toBe('csv');
      expect(result.bars[0]?.close).toBe(1.5);
    }
  });

  test('returns an error when no workspace root can read the CSV', async () => {
    const result = await resolveHistoryBars({
      doc: { ...DOC, barsPath: 'missing.csv' },
      pathRoots: ['/ws-one', '/ws-two'],
      readText: async () => {
        throw new Error('ENOENT');
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/ENOENT|no readable bars file/i);
  });

  test('Sample beats venues even when a venue is saved', async () => {
    const { coinbase, bybit, counts } = seams();
    const result = await resolveHistoryBars({
      doc: DOC,
      useMockBars: true,
      defaultExchange: 'coinbase',
      datafeedSource: 'venue',
      mockSeed: 'seed-a',
      fetchCoinbase: coinbase,
      fetchBybit: bybit,
    });
    expect(counts).toEqual({ coinbase: 0, bybit: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe('mock');
    expect(result.bars).toEqual(generateMockBars({ count: 40, interval: '1h', seed: 'seed-a' }));
  });

  test('mock off + coinbase calls only the Coinbase seam', async () => {
    const { coinbase, bybit, counts } = seams();
    const signal = new AbortController().signal;
    let seen = '';
    const result = await resolveHistoryBars({
      doc: DOC,
      useMockBars: false,
      defaultExchange: 'coinbase',
      signal,
      fetchCoinbase: async (req) => {
        seen = req.symbol;
        expect(req.signal).toBe(signal);
        return coinbase(req);
      },
      fetchBybit: bybit,
    });
    expect(counts).toEqual({ coinbase: 1, bybit: 0 });
    expect(seen).toBe('BTC/USDT');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe('coinbase');
    expect(result.useMockBars).toBe(false);
    expect(result.bars).toEqual([BAR]);
  });

  test('mock off + bybit calls only the Bybit seam', async () => {
    const { coinbase, bybit, counts } = seams();
    const result = await resolveHistoryBars({
      doc: { ...DOC, exchange: 'coinbase' },
      useMockBars: false,
      defaultExchange: 'bybit',
      fetchCoinbase: coinbase,
      fetchBybit: bybit,
    });
    expect(counts).toEqual({ coinbase: 0, bybit: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe('bybit');
  });

  test('an empty exchange setting defaults to bybit and does not call Coinbase', async () => {
    const { coinbase, bybit, counts } = seams();
    const result = await resolveHistoryBars({
      doc: DOC,
      useMockBars: false,
      fetchCoinbase: coinbase,
      fetchBybit: bybit,
    });
    expect(counts).toEqual({ coinbase: 0, bybit: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toBe('bybit');
  });

  test('sidecar and binance settings resolve to Sample and do not call either seam', async () => {
    const sidecar = seams();
    const sidecarResult = await resolveHistoryBars({
      doc: { ...DOC, historyBars: 25 },
      useMockBars: false,
      datafeedSource: 'sidecar',
      defaultExchange: 'bybit',
      mockSeed: 'legacy',
      fetchCoinbase: sidecar.coinbase,
      fetchBybit: sidecar.bybit,
    });
    expect(sidecar.counts).toEqual({ coinbase: 0, bybit: 0 });
    expect(sidecarResult.ok).toBe(true);
    if (!sidecarResult.ok) return;
    expect(sidecarResult.source).toBe('mock');
    expect(sidecarResult.useMockBars).toBe(true);
    expect(sidecarResult.bars).toHaveLength(25);

    const binance = seams();
    const binanceResult = await resolveHistoryBars({
      doc: { ...DOC, exchange: 'bybit' },
      useMockBars: false,
      datafeedSource: 'venue',
      defaultExchange: 'binance',
      fetchCoinbase: binance.coinbase,
      fetchBybit: binance.bybit,
    });
    expect(binance.counts).toEqual({ coinbase: 0, bybit: 0 });
    expect(binanceResult.ok).toBe(true);
    if (!binanceResult.ok) return;
    expect(binanceResult.source).toBe('mock');
  });

  test('a venue HTTP error does not return Sample', async () => {
    const coinbase = await resolveHistoryBars({
      doc: DOC,
      useMockBars: false,
      defaultExchange: 'coinbase',
      fetchCoinbase: async () => ({ ok: false, error: 'AXIS coinbase: request failed (network down).' }),
      fetchBybit: async () => {
        throw new Error('bybit should not run');
      },
    });
    expect(coinbase.ok).toBe(false);
    if (coinbase.ok) return;
    expect(coinbase.error).toMatch(/network down/);

    const bybit = await resolveHistoryBars({
      doc: DOC,
      useMockBars: false,
      defaultExchange: 'bybit',
      fetchBybit: async () => ({ ok: false, error: 'AXIS bybit: HTTP 500', reason: 'aborted' }),
    });
    expect(bybit.ok).toBe(false);
    if (bybit.ok) return;
    expect(bybit.reason).toBe('aborted');

    const empty = await resolveHistoryBars({
      doc: DOC,
      useMockBars: false,
      defaultExchange: 'coinbase',
      fetchCoinbase: async () => ({ ok: true, bars: [], endpoint: 'https://api.exchange.coinbase.com/x' }),
    });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.error).toMatch(/no bars/i);
  });

  test('outer catch returns resolve-failed for Error and non-Error throws', async () => {
    const err = await resolveHistoryBars({
      doc: {
        get barsPath(): string {
          throw new Error('hostile-barsPath');
        },
        exchange: 'binance',
        symbol: 'BTC/USDT',
        interval: '1h',
        historyBars: 10,
      },
    });
    expect(err.ok).toBe(false);
    if (err.ok) return;
    expect(err.error).toMatch(/resolve failed: hostile-barsPath/);

    const raw = await resolveHistoryBars({
      doc: {
        get barsPath(): string {
          throw 'hostile-string';
        },
        exchange: 'binance',
        symbol: 'BTC/USDT',
        interval: '1h',
        historyBars: 10,
      },
    });
    expect(raw.ok).toBe(false);
    if (raw.ok) return;
    expect(raw.error).toMatch(/resolve failed: hostile-string/);
  });

  test('default seams are the native modules and do not call the other venue', async () => {
    const original = globalThis.fetch;
    let urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;
    try {
      const coinbase = await resolveHistoryBars({
        doc: { ...DOC, symbol: 'BTC/USD', interval: '1m', historyBars: 10 },
        useMockBars: false,
        defaultExchange: 'coinbase',
      });
      expect(coinbase.ok).toBe(false);
      expect(urls.some((u) => u.includes('api.exchange.coinbase.com'))).toBe(true);
      expect(urls.some((u) => u.includes('api.bybit.com'))).toBe(false);

      urls = [];
      const bybit = await resolveHistoryBars({
        doc: { ...DOC, interval: '1m', historyBars: 10 },
        useMockBars: false,
        defaultExchange: 'bybit',
      });
      expect(bybit.ok).toBe(false);
      expect(urls.some((u) => u.includes('api.bybit.com'))).toBe(true);
      expect(urls.some((u) => u.includes('api.exchange.coinbase.com'))).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('chart/run source parity via shared resolver', () => {
  test('resolveRunContext matches resolveHistoryBars for csv, sample, coinbase, and bybit', async () => {
    const cases = [
      {
        label: 'mock',
        doc: DOC,
        useMockBars: true as boolean | undefined,
        defaultExchange: 'bybit',
        datafeedSource: undefined as string | undefined,
        expectSource: 'mock',
      },
      {
        label: 'coinbase',
        doc: DOC,
        useMockBars: false as boolean | undefined,
        defaultExchange: 'coinbase',
        datafeedSource: 'venue' as string | undefined,
        expectSource: 'coinbase',
      },
      {
        label: 'bybit',
        doc: DOC,
        useMockBars: false as boolean | undefined,
        defaultExchange: 'bybit',
        datafeedSource: undefined as string | undefined,
        expectSource: 'bybit',
      },
    ];
    for (const c of cases) {
      const fetchCoinbase: FetchCoinbaseBarsFn = async () => ({
        ok: true,
        bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }],
        endpoint: 'coinbase',
      });
      const fetchBybit: FetchBybitBarsFn = async () => ({
        ok: true,
        bars: [{ time: 2, open: 2, high: 2, low: 2, close: 2, volume: 2 }],
        endpoint: 'bybit',
      });
      const shared = await resolveHistoryBars({
        doc: c.doc,
        useMockBars: c.useMockBars,
        defaultExchange: c.defaultExchange,
        datafeedSource: c.datafeedSource,
        mockSeed: buildSeriesKey(c.doc),
        fetchCoinbase,
        fetchBybit,
      });
      const run = await resolveRunContext(JSON.stringify({ schema: 'axis.chart.v1', ...c.doc }), {
        useMockBars: c.useMockBars,
        defaultExchange: c.defaultExchange,
        datafeedSource: c.datafeedSource,
        fetchCoinbase,
        fetchBybit,
      });
      expect(shared.ok, c.label).toBe(true);
      expect(run.ok, c.label).toBe(true);
      if (!shared.ok || !run.ok) continue;
      expect(shared.source, c.label).toBe(c.expectSource);
      expect(run.ctx.barsSource, c.label).toBe(c.expectSource);
      expect(run.ctx.bars, c.label).toEqual(shared.bars);
    }
  });
});

describe('resolveHistoryBars CSV abort race', () => {
  test('abort landing during the CSV read returns aborted, not an empty read', async () => {
    const ac = new AbortController();
    const result = await resolveHistoryBars({
      doc: { ...DOC, barsPath: 'fixtures/sample-bars.csv' },
      pathRoots: ['/ws'],
      signal: ac.signal,
      readText: () => {
        ac.abort();
        return 'time,open,high,low,close,volume\n1,1,1,1,1,1\n';
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('aborted');
  });
});
