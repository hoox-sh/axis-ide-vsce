// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import type { EngineRunResult } from './engine-http';
import {
  COMPARE_NO_PAIR_ERROR,
  COMPARE_POINT_CAP,
  diffEngineResults,
  extractSeriesColumns,
  pickComparePair,
  pickPaintResult,
  pyodideCompareRunRequest,
  summarizeCompareReport,
  toChartDivergence,
  withDivergence,
} from './compare-engines';

function okResult(
  partial: Partial<EngineRunResult> & { series?: Record<string, unknown>; plots?: unknown },
): EngineRunResult {
  return {
    status: 'success',
    plots: partial.plots ?? [],
    series: partial.series ?? {},
    events: partial.events ?? [],
    diagnostics: [],
    meta: { transport: 'rest' },
    ...partial,
  };
}

describe('pickComparePair', () => {
  test('prefers server vs pyodide when allowed', () => {
    expect(pickComparePair({ allowPyodide: true, localReady: true })).toEqual({
      ok: true,
      primary: 'server',
      secondary: 'pyodide',
    });
  });

  test('falls back to server vs local', () => {
    expect(pickComparePair({ allowPyodide: false, localReady: true })).toEqual({
      ok: true,
      primary: 'server',
      secondary: 'local',
    });
  });

  test('errors when neither secondary is available', () => {
    const r = pickComparePair({ allowPyodide: false, localReady: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(COMPARE_NO_PAIR_ERROR);
  });

  test('compare pyodide call receives timeframe and the bar window', () => {
    const req = pyodideCompareRunRequest({
      script: 'plot(close)',
      bars: [],
      mode: 'auto',
      timeframe: '15m',
      fromBar: 4,
      toBar: 18,
    });
    expect(req.timeframe).toBe('15m');
    expect(req.fromBar).toBe(4);
    expect(req.toBar).toBe(18);
    const bare = pyodideCompareRunRequest({ script: 'plot(close)', bars: [], mode: 'auto' });
    expect(bare.timeframe).toBeUndefined();
    expect(bare.fromBar).toBeUndefined();
    expect(bare.toBar).toBeUndefined();
    const src = readFileSync(new URL('../extension.ts', import.meta.url), 'utf8');
    const start = src.indexOf("engineId === 'pyodide'");
    const end = src.indexOf("engineId === 'local'", start);
    const leg = src.slice(start, end);
    expect(leg).toContain('pyodideCompareRunRequest');
    expect(leg).toContain('timeframe: ctx.timeframe');
    expect(leg).toContain('fromBar: ctx.fromBar');
    expect(leg).toContain('toBar: ctx.toBar');
  });
});

describe('extractSeriesColumns', () => {
  test('reads series map and plot objects; skips __ internals', () => {
    const cols = extractSeriesColumns(
      okResult({
        series: {
          sma: [1, 2, 3],
          __equity: [10, 11],
          empty: [null, null],
        },
        plots: [
          { id: 'ema', values: [1.1, 2.1, null] },
          { title: 'rsi', data: [30, 40] },
          [9, 8, 7],
        ],
      }),
    );
    expect([...cols.keys()].sort()).toEqual(['ema', 'plot:2', 'rsi', 'sma']);
    expect(cols.get('sma')).toEqual([1, 2, 3]);
    expect(cols.get('plot:2')).toEqual([9, 8, 7]);
  });

  test('reads object-shaped plots', () => {
    const cols = extractSeriesColumns(
      okResult({
        plots: { Close: [1, 2], Band: { values: [3, 4] } },
      }),
    );
    expect(cols.get('Close')).toEqual([1, 2]);
    expect(cols.get('Band')).toEqual([3, 4]);
  });
});

describe('diffEngineResults', () => {
  test('flags series value and null mismatches with epsilon', () => {
    const a = okResult({ series: { sma: [1, 2, 3, 4] } });
    const b = okResult({ series: { sma: [1, 2.0000000001, null, 5] } });
    const report = diffEngineResults('server', a, 'pyodide', b, {
      bars: [{ time: 100 }, { time: 200 }, { time: 300 }, { time: 400 }],
    });
    expect(report.seriesCompared).toBe(1);
    // index1 within abs eps → no diverge; index2 null vs 3; index3 4 vs 5
    expect(report.seriesValueDivergences).toBe(2);
    expect(report.points.some((p) => p.barIndex === 2 && p.kind === 'series')).toBe(true);
    expect(report.points.find((p) => p.barIndex === 3)?.time).toBe(400);
    expect(report.divergenceCount).toBe(2);
  });

  test('tracks series-only keys without flooding points', () => {
    const a = okResult({ series: { aOnly: [1, 2], shared: [1, 1] } });
    const b = okResult({ series: { bOnly: [3], shared: [1, 1] } });
    const report = diffEngineResults('server', a, 'local', b);
    expect(report.seriesOnlyA).toEqual(['aOnly']);
    expect(report.seriesOnlyB).toEqual(['bOnly']);
    expect(report.seriesValueDivergences).toBe(0);
    expect(report.divergenceCount).toBe(2);
    expect(report.points).toEqual([]);
  });

  test('diffs strategy trades as events', () => {
    const a = okResult({
      strategy: {
        trades: [
          { id: '1', kind: 'entry', barIndex: 2, time: 200, direction: 'long' },
          { id: '2', kind: 'exit', barIndex: 4, time: 400, direction: 'long' },
        ],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
    });
    const b = okResult({
      strategy: {
        trades: [{ id: '1', kind: 'entry', barIndex: 2, time: 200, direction: 'long' }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
    });
    const report = diffEngineResults('server', a, 'pyodide', b);
    expect(report.eventDivergences).toBe(1);
    expect(report.points[0]?.kind).toBe('event');
    expect(report.points[0]?.barIndex).toBe(4);
  });

  test('caps points and sets truncated', () => {
    const aVals = Array.from({ length: COMPARE_POINT_CAP + 5 }, (_, i) => i);
    const bVals = aVals.map((v) => v + 1);
    const report = diffEngineResults(
      'server',
      okResult({ series: { x: aVals } }),
      'pyodide',
      okResult({ series: { x: bVals } }),
      { pointCap: COMPARE_POINT_CAP },
    );
    expect(report.seriesValueDivergences).toBe(COMPARE_POINT_CAP + 5);
    expect(report.points).toHaveLength(COMPARE_POINT_CAP);
    expect(report.truncated).toBe(true);
  });

  test('scrubs errors on failed engines', () => {
    const a = okResult({
      status: 'error',
      error: 'Bearer pyn_abcdefghijklmnopqrstuvwxyz fail',
    });
    const b = okResult({ series: { sma: [1] } });
    const report = diffEngineResults('server', a, 'pyodide', b);
    expect(report.statusA).toBe('error');
    expect(report.errorA).toBeDefined();
    expect(String(report.errorA)).toContain('Bearer ****');
    expect(String(report.errorA)).not.toContain('pyn_abcdefghijklmnopqrstuvwxyz');
  });
});

describe('summarize + chart attach', () => {
  test('summarizeCompareReport is counts + capped points', () => {
    const report = diffEngineResults(
      'server',
      okResult({ series: { sma: [1, 2] } }),
      'pyodide',
      okResult({ series: { sma: [1, 9] } }),
      { bars: [{ time: 1 }, { time: 2 }] },
    );
    const summary = summarizeCompareReport(report);
    expect(summary.engines).toEqual(['server', 'pyodide']);
    expect(summary.divergenceCount).toBe(1);
    expect(summary.painted).toBe(true);
    expect(Array.isArray(summary.points)).toBe(true);
  });

  test('withDivergence attaches payload; pickPaintResult prefers success', () => {
    const primary = okResult({ status: 'error', error: 'nope', series: {} });
    const secondary = okResult({ series: { sma: [1] } });
    const painted = pickPaintResult(primary, secondary);
    expect(painted.from).toBe('secondary');
    const report = diffEngineResults('server', primary, 'pyodide', secondary);
    const full = withDivergence({ bars: [], seq: 3, plots: secondary.plots }, report);
    expect(full.divergence).toEqual(toChartDivergence(report));
    expect(withDivergence({ bars: [], seq: 1 }, undefined).divergence).toBeUndefined();
    const chartShape = toChartDivergence(report);
    expect(withDivergence({ bars: [], seq: 2 }, chartShape).divergence).toEqual(chartShape);
    const bothBad = pickPaintResult(primary, primary);
    expect(bothBad.from).toBe('primary');
  });

  test('plot name fallback, ms times, and raw event signatures', () => {
    const cols = extractSeriesColumns(
      okResult({
        plots: [{ name: 'named', y: [{ value: 1 }, { v: 2 }] }, { values: [3] }],
      }),
    );
    expect(cols.get('named')).toEqual([1, 2]);
    expect(cols.get('plot:1')).toEqual([3]);

    const a = okResult({
      events: [
        { kind: 'entry', bar_index: 1, bar_time: 1_700_000_000_000, direction: 'long' },
        'skip',
        { type: 'noise' },
        { kind: 'exit', barIndex: 2, t: 400 },
      ],
    });
    const b = okResult({
      events: [
        { kind: 'entry', bar_index: 1, bar_time: 1_700_000_000_000, direction: 'long' },
        { kind: 'order', barIndex: 3, time: 500, direction: 'short' },
      ],
    });
    const report = diffEngineResults('server', a, 'pyodide', b, {
      times: [100, 1_700_000_000_500, 300],
    });
    // A-only exit + B-only order
    expect(report.eventDivergences).toBe(2);
    expect(report.points.every((p) => p.kind === 'event')).toBe(true);
    // Event-only on A uses raw event time; series path converts ms via times[]
    const seriesReport = diffEngineResults(
      'server',
      okResult({ series: { sma: [1, 2] } }),
      'local',
      okResult({ series: { sma: [1, 9] } }),
      { times: [1_700_000_000_000, 1_700_000_001_000] },
    );
    expect(seriesReport.points[0]?.time).toBe(1_700_000_001);
    const barMs = diffEngineResults(
      'server',
      okResult({ series: { sma: [1, 2] } }),
      'local',
      okResult({ series: { sma: [1, 9] } }),
      { bars: [{ time: 1_700_000_000_000 }, { time: 1_700_000_001_000 }] },
    );
    expect(barMs.points[0]?.time).toBe(1_700_000_001);
  });
});
