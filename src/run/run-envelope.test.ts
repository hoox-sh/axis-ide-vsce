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
import { mapEngineResponse } from './engine-http';
import {
  attachRunEnvelope,
  chartFullFromRunResult,
  extractStrategy,
  strategyTradesCsv,
} from './run-envelope';

describe('run envelope extras', () => {
  test('mapEngineResponse copies plot_meta, inputs, times, window, alerts, error_kind', () => {
    const r = mapEngineResponse({
      status: 'success',
      plots: [1, 2],
      series: { sma: [1, 2], __equity: [100, 110] },
      plot_meta: { sma: { kind: 'plot', style: 'histogram', title: 'sma' } },
      inputs: [{ title: 'Length', type: 'int', value: 14, default: 14 }],
      alerts: [{ message: 'x' }],
      times: [1_700_000_000_000, 1_700_000_060_000],
      window: { from_bar: 0, to_bar: 1, bars: 2, total_bars: 500 },
      events: [
        {
          kind: 'entry',
          id: 'long',
          direction: 'long',
          qty: 1,
          bar_time: 1_700_000_000_000,
          bar_index: 0,
          ohlc: [1, 2, 0.5, 1.5],
          comment: 'in',
        },
      ],
      drawings: [{ type: 'line', t1: 1, p1: 2, t2: 3, p2: 4 }],
      script_type: 'strategy',
      script_name: 'Demo',
      overlay: true,
    });
    expect(r.status).toBe('success');
    expect(r.plotMeta).toEqual({ sma: { kind: 'plot', style: 'histogram', title: 'sma' } });
    expect(Array.isArray(r.inputs)).toBe(true);
    expect(r.alerts).toEqual([{ message: 'x' }]);
    expect(r.times).toEqual([1_700_000_000, 1_700_000_060]);
    expect(r.window).toEqual({ fromBar: 0, toBar: 1, bars: 2, totalBars: 500 });
    expect(r.scriptType).toBe('strategy');
    expect(r.scriptName).toBe('Demo');
    expect(r.overlay).toBe(true);
    expect(r.strategy?.trades).toHaveLength(1);
    expect(r.strategy?.trades[0]?.kind).toBe('entry');
    // Market fills land on the open of the fill bar (ohlc[0]).
    expect(r.strategy?.trades[0]?.price).toBe(1);
    expect(r.strategy?.equity).toEqual([100, 110]);
    expect(r.strategy?.stats.entries).toBe(1);
    expect(r.strategy?.stats.netProfit).toBe(10);
  });

  test('error_kind is copied on failure', () => {
    const r = mapEngineResponse({
      status: 'error',
      error: 'parse failed',
      error_kind: 'parse',
    });
    expect(r.status).toBe('error');
    expect(r.errorKind).toBe('parse');
  });

  test('extractStrategy skips indicators without trades or equity', () => {
    expect(extractStrategy({ events: [], series: { close: [1] } })).toBeUndefined();
    expect(
      extractStrategy({
        script_type: 'strategy',
        events: [{ kind: 'cancel', id: 'x' }],
      })?.trades,
    ).toEqual([]);
  });

  test('fill echoes match id prefixes and fill comments', () => {
    const s = extractStrategy({
      script_type: 'strategy',
      events: [
        {
          kind: 'exit',
          id: 'ex:1',
          direction: 'long',
          qty: 1,
          bar_index: 0,
          ohlc: [1, 1, 1, 1],
          comment: 'out',
        },
        {
          kind: 'order',
          id: 'ex:1:fill',
          direction: 'short',
          bar_index: 0,
          comment: 'fill',
        },
        {
          kind: 'close',
          id: '',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          ohlc: [2, 2, 2, 2],
          comment: 'take',
        },
        {
          kind: 'order',
          id: 'weird',
          direction: 'short',
          bar_index: 1,
          comment: 'fill:take',
        },
      ],
    });
    expect(s?.trades.map((t) => t.kind)).toEqual(['exit', 'close']);
  });

  test('same-bar fill echo lookup stops at a later bar and handles end-of-list', () => {
    const laterBar = extractStrategy({
      script_type: 'strategy',
      events: [
        {
          kind: 'entry',
          id: 'e1',
          direction: 'long',
          qty: 1,
          bar_index: 0,
          ohlc: [1, 1, 1, 1],
        },
        { kind: 'order', id: 'e1:fill', direction: 'long', bar_index: 2, comment: 'fill' },
      ],
    });
    expect(laterBar?.trades.map((t) => t.id)).toEqual(['e1']);

    const outOfOrder = extractStrategy({
      script_type: 'strategy',
      events: [
        {
          kind: 'entry',
          id: 'e3',
          direction: 'long',
          qty: 1,
          bar_index: 2,
          ohlc: [3, 3, 3, 3],
        },
        { kind: 'order', id: 'e3:fill', direction: 'long', bar_index: 1, comment: 'fill' },
        { kind: 'order', id: 'e3:fill', direction: 'long', bar_index: 2, comment: 'fill' },
      ],
    });
    expect(outOfOrder?.trades[0]?.price).toBe(3);

    const atEnd = extractStrategy({
      script_type: 'strategy',
      events: [
        { kind: 'order', id: 'x:fill', direction: 'long', bar_index: 0, comment: 'fill' },
        {
          kind: 'entry',
          id: 'e2',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          ohlc: [2, 2, 2, 2],
        },
      ],
    });
    expect(atEnd?.trades.map((t) => t.id)).toEqual(['e2']);
  });

  test('extractStrategy never throws on hostile events', () => {
    const raw: Record<string, unknown> = { events: [] };
    Object.defineProperty(raw, 'events', {
      get() {
        throw new Error('boom');
      },
    });
    expect(extractStrategy(raw)).toBeUndefined();
  });

  test('chartFullFromRunResult forwards extras; csv quotes commas', () => {
    const result = mapEngineResponse({
      status: 'ok',
      plots: [1],
      series: { plot: [1] },
      plot_meta: { plot: { kind: 'hline' } },
      inputs: { Length: 9 },
      times: [10],
      window: { from_bar: -5 },
      events: [
        { kind: 'exit', id: 'a,b', comment: 'say "hi"', qty: 2, bar_time: 10, ohlc: [1, 1, 1, 1] },
      ],
      script_type: 'strategy',
    });
    const full = chartFullFromRunResult(result, [{ time: 10 }], 3);
    expect(full.seq).toBe(3);
    expect(full.plotMeta).toEqual({ plot: { kind: 'hline' } });
    expect(full.inputs).toEqual({ Length: 9 });
    expect(full.times).toEqual([10]);
    expect(full.window).toEqual({ fromBar: -5 });
    expect(full.strategy?.trades[0]?.id).toBe('a,b');
    const csv = strategyTradesCsv(result.strategy?.trades ?? []);
    expect(csv.startsWith('id,kind,direction,qty,time,price,comment')).toBe(true);
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"say ""hi"""');
    expect(Object.hasOwn(full, 'overlay')).toBe(false);
    expect(Object.hasOwn(full, 'scriptName')).toBe(false);
  });

  test('chartFullFromRunResult copies overlay false and scriptName; omits overlay when absent', () => {
    const flagged = mapEngineResponse({
      status: 'ok',
      plots: [1],
      overlay: false,
      script_name: 'RSI Threshold',
    });
    const full = chartFullFromRunResult(flagged, [], 1);
    expect(full.overlay).toBe(false);
    expect(full.scriptName).toBe('RSI Threshold');

    const namedOnly = mapEngineResponse({ status: 'ok', plots: [1], script_name: 'SMA' });
    const named = chartFullFromRunResult(namedOnly, [], 2);
    expect(Object.hasOwn(named, 'overlay')).toBe(false);
    expect(named.scriptName).toBe('SMA');

    const neither = mapEngineResponse({ status: 'ok', plots: [1] });
    const bare = chartFullFromRunResult(neither, [], 3);
    expect(Object.hasOwn(bare, 'overlay')).toBe(false);
    expect(Object.hasOwn(bare, 'scriptName')).toBe(false);
  });

  test('attachRunEnvelope never throws when extras getters explode', () => {
    const base = mapEngineResponse({ status: 'ok', plots: [] });
    const raw: Record<string, unknown> = {};
    Object.defineProperty(raw, 'plot_meta', {
      get() {
        throw new Error('boom');
      },
    });
    expect(() => attachRunEnvelope(base, raw)).not.toThrow();
  });

  test('overlay false and object-shaped equity still map', () => {
    const r = mapEngineResponse({
      status: 'ok',
      overlay: false,
      series: { __equity: [{ value: 10 }, { v: 12 }] },
      events: [{ kind: 'entry', id: 'e', bar_time: 10, price: 1 }],
    });
    expect(r.overlay).toBe(false);
    expect(r.strategy?.equity).toEqual([10, 12]);
  });

  test('attachRunEnvelope ignores non-objects for extras', () => {
    const base = mapEngineResponse({ status: 'ok', plots: [] });
    const out = attachRunEnvelope(base, {
      plot_meta: 'nope',
      inputs: 3,
      alerts: { x: 1 },
      times: [null, 'x'],
      window: [],
      error_kind: '  ',
    } as unknown as Record<string, unknown>);
    expect(out.plotMeta).toBeUndefined();
    expect(out.inputs).toBeUndefined();
    expect(out.alerts).toBeUndefined();
    expect(out.times).toBeUndefined();
    expect(out.window).toBeUndefined();
    expect(out.errorKind).toBeUndefined();
  });

  test('empty window, nameless trade, non-numeric ohlc close, object samples without value', () => {
    const r = mapEngineResponse({
      status: 'ok',
      plots: [{ foo: 1 }],
      series: { __equity: ['nope', { foo: 1 }] },
      window: {},
      events: [{ kind: 'entry', id: '  ', ohlc: ['x', 2, 3, 'x'] }],
    });
    expect(r.window).toBeUndefined();
    expect(r.strategy?.trades[0]?.id).toBe('t0');
    expect(r.strategy?.trades[0]?.price).toBeUndefined();
    expect(r.strategy?.equity).toBeUndefined();
  });

});

describe('recorded engine payload (pynescript.online, 2026-11-21)', () => {
  // Trimmed but faithful copy of the POST /run response for a two-sided
  // round-trip strategy (entry L -> close, entry S -> close_all). The engine
  // emits order placements AND fills; close fills arrive as `close` events
  // followed by an `order` echo with comment "fill*".
  const recorded = {
    status: 'success',
    script_id: 'abc123',
    run_id: 'run1',
    meta: { script_type: 'strategy', script_name: 'AXIS roundtrip probe' },
    series: { plot_0: [1, 2, 3] },
    events: [
      { kind: 'order', id: 'L', direction: 'long', qty: 2, bar_index: 1, bar_time: 1700000000000, order_type: 'market', limit: null, stop: null, ohlc: [99.54793244193958, 100.58366526201246, 98.99577133124595, 100.54986533781536], comment: null },
      { kind: 'entry', id: 'L', direction: 'long', qty: 2, bar_index: 2, bar_time: 1700000900000, ohlc: [100.54986533781536, 101.57784735533667, 100.3366493682628, 101.39647368389873], comment: null },
      { kind: 'order', id: 'L', direction: 'long', qty: 2, bar_index: 2, bar_time: 1700000900000, order_type: 'market', limit: null, stop: null, ohlc: [100.54986533781536, 101.57784735533667, 100.3366493682628, 101.39647368389873], comment: 'fill' },
      { kind: 'close', id: 'L', direction: 'long', qty: 2, bar_index: 10, bar_time: 1700009000000, ohlc: [102.48746967242461, 103.66788786260223, 102.19476935350401, 103.30180538466801], comment: 'take profit' },
      { kind: 'close', id: 'L', direction: 'long', qty: 2, bar_index: 11, bar_time: 1700009900000, ohlc: [103.30180538466801, 104.74737234704041, 102.31537886916645, 103.8480576743777], comment: 'take profit' },
      { kind: 'order', id: 'L:close', direction: 'short', qty: 2, bar_index: 11, bar_time: 1700009900000, order_type: 'market', limit: null, stop: null, ohlc: [103.30180538466801, 104.74737234704041, 102.31537886916645, 103.8480576743777], comment: 'fill:take profit' },
      { kind: 'order', id: 'S', direction: 'short', qty: 1, bar_index: 20, bar_time: 1700018000000, order_type: 'market', limit: null, stop: null, ohlc: [106.38133879790989, 106.9257492661158, 104.89782515620358, 105.76899633540111], comment: null },
      { kind: 'entry', id: 'S', direction: 'short', qty: 1, bar_index: 21, bar_time: 1700018900000, ohlc: [105.76899633540111, 106.92277337683097, 105.09815320922546, 106.19860143875339], comment: null },
      { kind: 'order', id: 'S', direction: 'short', qty: 1, bar_index: 21, bar_time: 1700018900000, order_type: 'market', limit: null, stop: null, ohlc: [105.76899633540111, 106.92277337683097, 105.09815320922546, 106.19860143875339], comment: 'fill' },
      { kind: 'close', id: null, direction: 'short', qty: 1, bar_index: 40, bar_time: 1700036000000, ohlc: [99.07952860273214, 99.18505267005801, 98.06951360754519, 98.62900988049644], comment: 'flat' },
      { kind: 'close_all', id: null, direction: null, qty: null, bar_index: 40, bar_time: 1700036000000, ohlc: [99.07952860273214, 99.18505267005801, 98.06951360754519, 98.62900988049644], comment: 'flat' },
      { kind: 'close', id: 'close', direction: 'short', qty: 1, bar_index: 41, bar_time: 1700036900000, ohlc: [98.62900988049644, 99.92736469950083, 98.45904393387565, 99.15861198144317], comment: 'flat' },
      { kind: 'order', id: 'close:close', direction: 'long', qty: 1, bar_index: 41, bar_time: 1700036900000, order_type: 'market', limit: null, stop: null, ohlc: [98.62900988049644, 99.92736469950083, 98.45904393387565, 99.15861198144317], comment: 'fill:flat' },
    ],
  } as unknown as Record<string, unknown>;

  test('extractStrategy keeps fills only and reads fill prices from the open', () => {
    const s = extractStrategy(recorded);
    expect(s).toBeDefined();
    expect(s?.stats.trades).toBe(4);
    expect(s?.stats.entries).toBe(2);
    expect(s?.stats.exits).toBe(2);
    expect(s?.trades.map((t) => t.kind)).toEqual(['entry', 'close', 'entry', 'close']);
    expect(s?.trades.map((t) => t.price)).toEqual([
      100.54986533781536, // entry L @ bar 2 open
      103.30180538466801, // close L fill @ bar 11 open
      105.76899633540111, // entry S @ bar 21 open
      98.62900988049644, // close fill @ bar 41 open
    ]);
    // ms bar_time normalized to seconds
    expect(s?.trades[0]?.time).toBe(1700000000 + 900);
  });

  test('mapEngineResponse reads script_type/script_name from meta', () => {
    const mapped = mapEngineResponse(recorded);
    expect(mapped.scriptType).toBe('strategy');
    expect(mapped.scriptName).toBe('AXIS roundtrip probe');
    expect(mapped.strategy?.stats.trades).toBe(4);
  });

  test('full pipeline pairing produces the two round trips', async () => {
    const { buildStrategyReport } = await import('../shared/strategy-metrics');
    const mapped = mapEngineResponse(recorded);
    const report = buildStrategyReport({
      trades: mapped.strategy?.trades ?? [],
      equity: mapped.strategy?.equity,
      stats: mapped.strategy?.stats,
    });
    expect(report.ambiguous).toBe(false);
    expect(report.closedTrades).toBe(2);
    expect(report.winRate).toBe(1);
    expect(report.profitFactor).toBe(Number.POSITIVE_INFINITY);
    expect(report.grossLoss).toBe(0);
    expect(report.grossProfit).toBeCloseTo(12.64386654860997, 10);
    expect(report.netProfit).toBeCloseTo(12.64386654860997, 10);
    expect(report.netProfitSource).toBe('trades');
    expect(report.averageTrade).toBeCloseTo(6.321933274304985, 10);
    expect(report.maxDrawdown).toBe(0);
    expect(report.maxDrawdownSource).toBe('realized');
  });

  test('fill price prefers the bar open over a leftover limit', () => {
    const s = extractStrategy({
      events: [{ kind: 'entry', id: 'L', qty: 1, limit: 10, ohlc: [12, 12, 12, 12] }],
    });
    expect(s?.trades).toHaveLength(1);
    expect(s?.trades[0]?.price).toBe(12);
  });

  test('an unrelated fill echo does not drop a close that is not its pair', () => {
    const s = extractStrategy({
      events: [
        { kind: 'entry', id: 'L', qty: 1, price: 10 },
        { kind: 'close', id: 'L', qty: 1, price: 11 },
        { kind: 'entry', id: 'S', qty: 1, price: 12 },
        { kind: 'order', id: 'other', comment: 'fill' },
      ],
    });
    expect(s?.trades.map((t) => t.kind)).toEqual(['entry', 'close', 'entry']);
  });

  test('legacy payload without fill echoes keeps every exit-family event', () => {
    const legacy = {
      events: [
        { kind: 'entry', id: 'L', direction: 'long', qty: 1, price: 100, bar_time: 10, ohlc: [100, 101, 99, 100] },
        { kind: 'close', id: 'L', direction: 'long', qty: 1, bar_time: 20, ohlc: [110, 111, 109, 110] },
      ],
    };
    const s = extractStrategy(legacy as unknown as Record<string, unknown>);
    expect(s?.trades).toHaveLength(2);
    expect(s?.stats.exits).toBe(1);
  });
});

describe('live engine fill extraction fixes', () => {
  test('reversal close and new entry are both kept (opposite-direction echo)', () => {
    const raw = {
      events: [
        {
          kind: 'order',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 0,
          bar_time: 1_700_000_000_000,
          order_type: 'market',
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'entry',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          bar_time: 1_700_003_600_000,
          ohlc: [101, 102, 100, 101],
        },
        {
          kind: 'order',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          bar_time: 1_700_003_600_000,
          comment: 'fill',
          ohlc: [101, 102, 100, 101],
        },
        {
          kind: 'order',
          id: 'Short',
          direction: 'short',
          qty: 1,
          bar_index: 1,
          bar_time: 1_700_003_600_000,
          order_type: 'market',
          ohlc: [101, 102, 100, 101],
        },
        {
          kind: 'close',
          id: 'Short',
          direction: 'long',
          qty: 1,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          comment: 'reverse',
          ohlc: [102, 103, 101, 102],
        },
        {
          kind: 'entry',
          id: 'Short',
          direction: 'short',
          qty: 1,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          ohlc: [102, 103, 101, 102],
        },
        {
          kind: 'order',
          id: 'Short',
          direction: 'short',
          qty: 1,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          comment: 'fill',
          ohlc: [102, 103, 101, 102],
        },
      ],
    };
    const strategy = extractStrategy(raw);
    expect(strategy?.trades.map((trade) => [trade.kind, trade.id, trade.direction, trade.barIndex, trade.price])).toEqual([
      ['entry', 'Long', 'long', 1, 101],
      ['close', 'Short', 'long', 2, 102],
      ['entry', 'Short', 'short', 2, 102],
    ]);
  });

  test('close_all placement marker and null-comment placement are dropped; fill kept', () => {
    const raw = {
      events: [
        {
          kind: 'entry',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          bar_time: 1_700_003_600_000,
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'order',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 1,
          bar_time: 1_700_003_600_000,
          comment: 'fill',
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'close',
          id: null,
          direction: 'long',
          qty: 1,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'close_all',
          id: null,
          direction: null,
          qty: null,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'close',
          id: 'close',
          direction: 'long',
          qty: 1,
          bar_index: 3,
          bar_time: 1_700_010_800_000,
          ohlc: [102, 103, 101, 102],
        },
        {
          kind: 'order',
          id: 'close:close',
          direction: 'short',
          qty: 1,
          bar_index: 3,
          bar_time: 1_700_010_800_000,
          comment: 'fill',
          ohlc: [102, 103, 101, 102],
        },
      ],
    };
    const strategy = extractStrategy(raw);
    expect(strategy?.trades.map((trade) => [trade.kind, trade.id, trade.barIndex, trade.price])).toEqual([
      ['entry', 'Long', 1, 100],
      ['close', 'close', 3, 102],
    ]);
  });

  test('an unfilled close placement on the final bar is not a phantom trade', () => {
    const raw = {
      count: 3,
      events: [
        {
          kind: 'entry',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 0,
          bar_time: 1_700_000_000_000,
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'order',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 0,
          bar_time: 1_700_000_000_000,
          comment: 'fill',
          ohlc: [100, 101, 99, 100],
        },
        {
          kind: 'close',
          id: 'Long',
          direction: 'long',
          qty: 1,
          bar_index: 2,
          bar_time: 1_700_007_200_000,
          ohlc: [100, 101, 99, 100],
        },
      ],
    };
    const strategy = extractStrategy(raw);
    expect(strategy?.trades).toHaveLength(1);
    expect(strategy?.trades[0]?.kind).toBe('entry');
  });

  test('bracket stop/limit fills use the trigger price clamped by bar open', () => {
    const cases: Array<{
      id: string;
      direction: string;
      closeDirection: string;
      stop?: number;
      limit?: number;
      ohlc: number[];
      expected: number;
    }> = [
      {
        id: 'X:stop',
        direction: 'short',
        closeDirection: 'long',
        stop: 75_542.78,
        ohlc: [75_892.8, 76_153.7, 75_300.6, 75_539],
        expected: 75_542.78,
      },
      {
        id: 'X:limit',
        direction: 'short',
        closeDirection: 'long',
        limit: 75_976.07,
        ohlc: [75_927.2, 75_981.4, 75_848.7, 75_865.5],
        expected: 75_976.07,
      },
      {
        id: 'X:stop',
        direction: 'long',
        closeDirection: 'short',
        stop: 100,
        ohlc: [90, 105, 89, 104],
        expected: 100,
      },
      {
        id: 'X:limit',
        direction: 'long',
        closeDirection: 'short',
        limit: 90,
        ohlc: [95, 96, 89, 94],
        expected: 90,
      },
      {
        id: 'X:stop',
        direction: 'flat',
        closeDirection: 'long',
        stop: 10,
        ohlc: [12, 13, 9, 11],
        expected: 12,
      },
    ];
    for (const item of cases) {
      const raw = {
        events: [
          {
            kind: 'entry',
            id: 'Long',
            direction: 'long',
            qty: 1,
            bar_index: 0,
            bar_time: 1_700_000_000_000,
            ohlc: [100, 101, 99, 100],
          },
          {
            kind: 'order',
            id: 'Long',
            direction: 'long',
            qty: 1,
            bar_index: 0,
            bar_time: 1_700_000_000_000,
            comment: 'fill',
            ohlc: [100, 101, 99, 100],
          },
          {
            kind: 'close',
            id: item.id,
            direction: item.closeDirection,
            qty: 1,
            bar_index: 1,
            bar_time: 1_700_003_600_000,
            comment: 'X',
            ohlc: item.ohlc,
          },
          {
            kind: 'order',
            id: item.id,
            direction: item.direction,
            qty: 1,
            bar_index: 1,
            bar_time: 1_700_003_600_000,
            comment: 'fill:X',
            stop: item.stop ?? null,
            limit: item.limit ?? null,
            ohlc: item.ohlc,
          },
        ],
      };
      const strategy = extractStrategy(raw);
      expect(strategy?.trades[1]?.price).toBeCloseTo(item.expected, 9);
    }
  });
});

describe('chart.full logs forwarding', () => {
  test('forwards normalized engine logs (level synonyms, message caps)', () => {
    const result = mapEngineResponse({
      status: 'ok',
      plots: [1],
      logs: ['plain line', { level: 'warning', message: 'careful', bar: 3, time: 1700000000000 }],
    });
    const full = chartFullFromRunResult(result, [{ time: 10 }], 5);
    expect(full.logs).toEqual([
      { level: 'info', message: 'plain line' },
      { level: 'warn', message: 'careful', bar: 3, time: 1700000000000 },
    ]);
  });

  test('empty engine logs ride as an empty array (clears stale webview lines)', () => {
    const result = mapEngineResponse({ status: 'ok', plots: [1], logs: [] });
    const full = chartFullFromRunResult(result, [{ time: 10 }], 6);
    expect(full.logs).toEqual([]);
  });

  test('missing logs key omits logs from chart.full entirely', () => {
    const result = mapEngineResponse({ status: 'ok', plots: [1] });
    const full = chartFullFromRunResult(result, [{ time: 10 }], 7);
    expect(Object.hasOwn(full, 'logs')).toBe(false);
  });

  test('non-array logs from the engine are omitted', () => {
    const result = mapEngineResponse({ status: 'ok', plots: [1], logs: 'not-an-array' });
    const full = chartFullFromRunResult(result, [{ time: 10 }], 8);
    expect(Object.hasOwn(full, 'logs')).toBe(false);
  });
});
