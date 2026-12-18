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

import { afterEach, describe, expect, test } from 'bun:test';
import { CHART_HISTORY_SEQ } from '../host/chart-session';
import {
  barWindowFromVisibleRange,
  lastChartViewport,
  recordChartViewport,
  resetChartViewportForTests,
  resolveRunContext,
  runWindowFields,
} from './run-context';

describe('barWindowFromVisibleRange', () => {
  test('full window when no range; clamps and swaps visible range', () => {
    expect(barWindowFromVisibleRange(0)).toBeUndefined();
    expect(barWindowFromVisibleRange(-1)).toBeUndefined();
    expect(barWindowFromVisibleRange(Number.NaN)).toBeUndefined();
    expect(barWindowFromVisibleRange(80)).toEqual({ fromBar: 0, toBar: 79 });
    expect(barWindowFromVisibleRange(80, { from: Number.NaN, to: 10 })).toEqual({
      fromBar: 0,
      toBar: 79,
    });
    expect(barWindowFromVisibleRange(80, { from: 10.9, to: 20.1 })).toEqual({
      fromBar: 10,
      toBar: 20,
    });
    expect(barWindowFromVisibleRange(80, { from: 25, to: 10 })).toEqual({
      fromBar: 10,
      toBar: 25,
    });
    expect(barWindowFromVisibleRange(10, { from: -4, to: 99 })).toEqual({
      fromBar: 0,
      toBar: 9,
    });
  });

  test('runWindowFields omits unknown interval and empty bars', () => {
    expect(runWindowFields('', 0)).toEqual({});
    expect(runWindowFields('nope', 0)).toEqual({});
    expect(runWindowFields('1m', 2)).toEqual({ timeframe: '1m', fromBar: 0, toBar: 1 });
  });
});

describe('resolveRunContext', () => {
  afterEach(() => {
    resetChartViewportForTests();
  });

  test('defaults when no chart JSON (doc historyBars wins over setting)', async () => {
    const result = await resolveRunContext(null, { historyBarsSetting: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.bars.length).toBe(1500);
    expect(result.ctx.engineId).toBe('server');
    expect(result.ctx.endpoint).toBe('https://pynescript.online');
    expect(result.ctx.seriesKey).toContain('|');
    expect(result.ctx.seq).toBe(1);
    expect(result.ctx.useMockBars).toBe(true);
    expect(result.ctx.timeframe).toBe('1m');
    expect(result.ctx.fromBar).toBe(0);
    expect(result.ctx.toBar).toBe(1499);
  });

  test('rejects a non-empty invalid chart document instead of silently using defaults', async () => {
    const result = await resolveRunContext('{ not json');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('chart document is invalid');
  });

  test('reads sibling chart doc fields and yields mock bars when useMockBars true', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      symbol: 'ETH/USDT',
      exchange: 'binance',
      market: 'spot',
      interval: '5m',
      historyBars: 80,
      engine: 'server',
    });
    const result = await resolveRunContext(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.bars.length).toBe(80);
    expect(result.ctx.seriesKey).toBe('binance|spot|ETH/USDT|5m');
    expect(result.ctx.doc.symbol).toBe('ETH/USDT');
    expect(result.ctx.timeframe).toBe('5m');
    expect(result.ctx.fromBar).toBe(0);
    expect(result.ctx.toBar).toBe(79);
  });

  test('maps interval aliases and prefers recorded viewport over full window', async () => {
    const key = '|spot||1H';
    recordChartViewport(Number.NaN, 1, key);
    expect(lastChartViewport(key)).toBeUndefined();
    recordChartViewport(12.2, 40.8, key, 80);
    const snap = lastChartViewport(key);
    expect(snap).toEqual({ from: 12.2, to: 40.8 });
    if (snap) snap.from = 99;
    expect(lastChartViewport(key)).toEqual({ from: 12.2, to: 40.8 });
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      interval: '1H',
      historyBars: 80,
    });
    const result = await resolveRunContext(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.seriesKey).toBe(key);
    expect(result.ctx.timeframe).toBe('1h');
    expect(result.ctx.fromBar).toBe(12);
    expect(result.ctx.toBar).toBe(40);
    resetChartViewportForTests();
    expect(lastChartViewport(key)).toBeUndefined();
  });

  test('a viewport recorded for one series does not window a different symbol', async () => {
    recordChartViewport(1400, 1499, '|spot||1H', 1500);
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'ETH/USDT',
        exchange: 'binance',
        interval: '5m',
        historyBars: 80,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.seriesKey).toBe('binance|spot|ETH/USDT|5m');
    expect(result.ctx.bars.length).toBe(80);
    expect(result.ctx.fromBar).toBe(0);
    expect(result.ctx.toBar).toBe(79);
  });

  test('copies scripts[].inputs onto run context', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      scripts: [{ id: 's', uri: './s.pyne', inputs: { Length: 21 } }],
    });
    const result = await resolveRunContext(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.inputs).toEqual({ Length: 21 });
  });

  test('uses activeEngineId when engineId omitted', async () => {
    const result = await resolveRunContext(null, { activeEngineId: 'pyodide' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.engineId).toBe('pyodide');
    expect(result.ctx.useMockBars).toBe(true);
  });

  test('engineId wins over activeEngineId; empty engineId falls through', async () => {
    const win = await resolveRunContext(null, {
      engineId: 'server',
      activeEngineId: 'pyodide',
    });
    expect(win.ok).toBe(true);
    if (win.ok) expect(win.ctx.engineId).toBe('server');

    const empty = await resolveRunContext(null, {
      engineId: '  ',
      activeEngineId: 'pyodide',
    });
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(empty.ctx.engineId).toBe('pyodide');
  });

  test('uses settings engineId/endpoint when provided', async () => {
    const result = await resolveRunContext(null, {
      engineId: 'server',
      endpoint: 'http://127.0.0.1:5002',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.engineId).toBe('server');
    expect(result.ctx.endpoint).toBe('http://127.0.0.1:5002');
  });

  test('falls back to server when doc.engine is empty', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      engine: '',
      historyBars: 60,
    });
    const result = await resolveRunContext(json, { engineId: '  ' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.engineId).toBe('server');
    expect(result.ctx.bars.length).toBe(60);
  });

  test('settings engineId beats stale doc.engine; doc.engine is fallback only', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      engine: 'pyodide',
      historyBars: 40,
    });
    const settingsWin = await resolveRunContext(json, { engineId: 'server' });
    expect(settingsWin.ok).toBe(true);
    if (settingsWin.ok) expect(settingsWin.ctx.engineId).toBe('server');

    const docFallback = await resolveRunContext(json);
    expect(docFallback.ok).toBe(true);
    if (docFallback.ok) expect(docFallback.ctx.engineId).toBe('pyodide');
  });

  test('catch path returns mock defaults on hostile settings when mock on', async () => {
    const settings = {};
    Object.defineProperty(settings, 'historyBarsSetting', {
      get() {
        throw new Error('hostile');
      },
    });
    const result = await resolveRunContext(null, settings as { historyBarsSetting?: number });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.engineId).toBe('server');
    expect(result.ctx.bars.length).toBeGreaterThan(0);
  });

  test('useMockBars false fetches Bybit history and sets history seq', async () => {
    const bar = {
      time: 1_700_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 9,
    };
    let coinbase = 0;
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      symbol: 'BTCUSDT',
      exchange: 'binance',
      interval: '1m',
      historyBars: 10,
    });
    const result = await resolveRunContext(json, {
      useMockBars: false,
      defaultExchange: 'bybit',
      fetchCoinbase: async () => {
        coinbase += 1;
        return { ok: false, error: 'coinbase should not run' };
      },
      fetchBybit: async () => ({ ok: true, bars: [bar], endpoint: 'bybit' }),
    });
    expect(coinbase).toBe(0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.useMockBars).toBe(false);
    expect(result.ctx.bars).toEqual([bar]);
    expect(result.ctx.seriesKey).toBe('binance|spot|BTC/USDT|1m');
    expect(result.ctx.seq).toBe(CHART_HISTORY_SEQ);
  });

  test('useMockBars false fails the run context on history error (no empty POST)', async () => {
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'ETH/USDT',
        exchange: 'binance',
        interval: '1m',
      }),
      {
        useMockBars: false,
        defaultExchange: 'bybit',
        fetchBybit: async () => ({ ok: false, error: 'AXIS bybit: HTTP 502: down' }),
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/HTTP 502|down/);
  });

  test('useMockBars false fails when the venue returns empty bars', async () => {
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'ETH/USDT',
        exchange: 'binance',
        interval: '1m',
      }),
      {
        useMockBars: false,
        defaultExchange: 'coinbase',
        fetchCoinbase: async () => ({ ok: true, bars: [], endpoint: 'coinbase' }),
      },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/no bars/i);
  });

  test('useMockBars false catch path returns error (no mock fallback)', async () => {
    const settings = {
      useMockBars: false,
      get historyBarsSetting(): number {
        throw new Error('hostile-mock-off');
      },
    };
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'ETH/USDT',
        exchange: 'binance',
      }),
      settings as { useMockBars?: boolean; historyBarsSetting?: number },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/hostile-mock-off|run context failed/);
  });

  test('barsPath CSV wins over mock and skips venue fetch', async () => {
    let fetched = false;
    const fetchBybit = async () => {
      fetched = true;
      return { ok: false, error: 'should not run' };
    };
    const csv = 'time,open,high,low,close,volume\n1700000000,1,2,0.5,1.5,9\n';
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'binance',
        interval: '1m',
        barsPath: 'fixtures/sample-bars.csv',
      }),
      {
        useMockBars: true,
        fetchBybit,
        workspaceRoot: '/ws',
        readText: async (p) => {
          expect(p).toBe('/ws/fixtures/sample-bars.csv');
          return csv;
        },
      },
    );
    expect(fetched).toBe(false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.useMockBars).toBe(false);
    expect(result.ctx.bars).toHaveLength(1);
    expect(result.ctx.bars[0]?.close).toBe(1.5);
  });

  test('barsPath without readText uses filesystem', async () => {
    const { resolve } = await import('node:path');
    const abs = resolve(__dirname, '../../fixtures/sample-bars.csv');
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        barsPath: abs,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.bars.length).toBe(3);
  });

  test('barsPath with .. is rejected', async () => {
    const result = await resolveRunContext(
      JSON.stringify({ barsPath: '../secret.csv' }),
      { workspaceRoot: '/ws', readText: async () => 'x' },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/barsPath|\.\./);
  });

  test('default-like settings (mock on) yield Sample bars without fetch', async () => {
    let fetched = false;
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'binance',
        interval: '1h',
        historyBars: 40,
      }),
      {
        useMockBars: true,
        datafeedSource: 'venue',
        defaultExchange: 'bybit',
        fetchBybit: async () => {
          fetched = true;
          return { ok: false, error: 'should not run' };
        },
      },
    );
    expect(fetched).toBe(false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.useMockBars).toBe(true);
    expect(result.ctx.bars.length).toBe(40);
  });

  test('a saved removed exchange resolves to Sample and does not fetch', async () => {
    let calls = 0;
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'bybit',
        interval: '1h',
        historyBars: 25,
      }),
      {
        useMockBars: false,
        datafeedSource: 'sidecar',
        defaultExchange: 'bybit',
        fetchBybit: async () => {
          calls += 1;
          return { ok: false, error: 'should not run' };
        },
        fetchCoinbase: async () => {
          calls += 1;
          return { ok: false, error: 'should not run' };
        },
      },
    );
    expect(calls).toBe(0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.useMockBars).toBe(true);
    expect(result.ctx.barsSource).toBe('mock');
    expect(result.ctx.bars.length).toBe(25);
  });

  test('coinbase with mock off uses only the Coinbase seam', async () => {
    const bar = {
      time: 1_700_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 9,
    };
    let bybit = 0;
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'ETH/USDT',
        exchange: 'binance',
        interval: '5m',
        historyBars: 10,
      }),
      {
        useMockBars: false,
        defaultExchange: 'coinbase',
        fetchBybit: async () => {
          bybit += 1;
          return { ok: false, error: 'bybit should not run' };
        },
        fetchCoinbase: async () => ({ ok: true, bars: [bar], endpoint: 'coinbase' }),
      },
    );
    expect(bybit).toBe(0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.useMockBars).toBe(false);
    expect(result.ctx.bars).toEqual([bar]);
    expect(result.ctx.seq).toBe(CHART_HISTORY_SEQ);
    expect(result.ctx.barsSource).toBe('coinbase');
  });
});

describe('resolveRunContext scriptSource', () => {
  const SCRIPT = [
    'length = input.int(14, "Length", minval=2, maxval=100)',
    'src = input.source(close, "Source")',
  ].join('\n');

  test('id-keyed stored inputs translate to title→value for the engine', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      scripts: [
        { id: 's', uri: './s.pyne', inputs: { 'input-0-length': 21, 'input-1-src': 'open' } },
      ],
    });
    const result = await resolveRunContext(json, { scriptSource: SCRIPT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.inputs).toEqual({ Length: 21, Source: 'open' });
  });

  test('stale id-keyed entries are dropped when the script is known', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      scripts: [{ id: 's', uri: './s.pyne', inputs: { 'input-9-gone': 1, 'input-0-length': 33 } }],
    });
    const result = await resolveRunContext(json, { scriptSource: SCRIPT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.inputs).toEqual({ Length: 33 });
  });

  test('legacy title-keyed stored inputs still resolve with a script source', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      scripts: [{ id: 's', uri: './s.pyne', inputs: { Length: 21 } }],
    });
    const result = await resolveRunContext(json, { scriptSource: SCRIPT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.inputs).toEqual({ Length: 21 });
  });

  test('stored map passes through untouched without a script source', async () => {
    const json = JSON.stringify({
      schema: 'axis.chart.v1',
      scripts: [{ id: 's', uri: './s.pyne', inputs: { 'input-0-length': 21 } }],
    });
    const result = await resolveRunContext(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.inputs).toEqual({ 'input-0-length': 21 });
  });
});

describe('resolveRunContext viewport staleness', () => {
  test('a recorded viewport with a stale bar count is dropped on resolve', async () => {
    const key = 'binance|spot|BTC/USDT|1h';
    recordChartViewport(10, 20, key, 80);
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'binance',
        interval: '1h',
        historyBars: 40,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.bars.length).toBe(40);
    expect(result.ctx.fromBar).toBe(0);
    expect(result.ctx.toBar).toBe(39);
    expect(lastChartViewport(key)).toBeUndefined();
  });

  test('a recorded viewport outside the resolved bar window is dropped', async () => {
    const key = 'binance|spot|BTC/USDT|5m';
    recordChartViewport(400, 499, key);
    const result = await resolveRunContext(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'binance',
        interval: '5m',
        historyBars: 80,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ctx.bars.length).toBe(80);
    expect(result.ctx.fromBar).toBe(0);
    expect(result.ctx.toBar).toBe(79);
    expect(lastChartViewport(key)).toBeUndefined();
  });
});
