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
import { defaultChartDocument } from './chart-document';
import { handleChartWebviewMessage } from './chart-messages';
import { buildChartSession } from '../host/chart-session';
import { HOST_TO_VIEW, VIEW_TO_HOST, decode, encode } from '../protocol';
import { LineStyle } from 'lightweight-charts';
import {
  applyPlotOverlays,
  barsHaveVolume,
  chartLayoutOptions,
  createChartPainter,
  mapPlotLineStyle,
  onChartHostResize,
  overlayPriceScaleId,
  resolvePlotPaneTarget,
  divergenceMarkersFromState,
  shapeMarkersFromPlots,
  strategyMarkersFromTrades,
  syncChartSubpanes,
  toFillBandPoints,
  toOhlcOverlayPoints,
  toUtcPoints,
  volumeBarsFromState,
} from '../../webview/chart/src/paint';
import { createDrawingOverlay } from '../../webview/chart/src/drawings';
import {
  applyChartHostMessage,
  applyPlotWindow,
  classifyDeltaSeq,
  initialChartState,
  mergeBarTail,
  normalizeBars,
  normalizeEngineDrawings,
  inputColorValue,
  inputWidget,
  normalizeInputs,
  normalizePlotLines,
  plotTimeAt,
  normalizeDivergence,
  normalizeStrategy,
  parsePlotPaneHint,
  pickChartPlugins,
  pluginChipSpecs,
  reduceChartMessage,
  resolvePlotPaintKind,
} from '../../webview/chart/src/state';

describe('chart.full encode → decode → reducer apply', () => {
  test('session full round-trips into webview reducer bars', () => {
    const doc = {
      ...defaultChartDocument(),
      symbol: 'BTC/USDT',
      exchange: 'binance',
      historyBars: 50,
    };
    const session = buildChartSession({ doc, useMockBars: true, seq: 1 });

    const env = encode(HOST_TO_VIEW.ChartFull, session.full);
    const decoded = decode(env);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const payload = decoded.envelope.payload as Record<string, unknown>;
    let state = initialChartState();
    state = reduceChartMessage(state, 'chart.init', {
      theme: 'void',
      seriesKey: session.seriesKey,
      panes: doc.panes,
      cssVars: {},
    });
    expect(state.bars).toEqual([]);
    state = reduceChartMessage(state, decoded.envelope.type, payload);

    expect(state.ready).toBe(true);
    expect(state.seriesKey).toBe('binance|spot|BTC/USDT|1m');
    expect(state.seq).toBe(1);
    expect(state.bars).toHaveLength(50);
    expect(session.bars).toHaveLength(50);
    const applied = state.bars[0];
    const expected = session.bars[0];
    expect(applied).toBeDefined();
    expect(expected).toBeDefined();
    if (!applied || !expected) return;
    expect(applied.time).toBeTypeOf('number');
    expect(applied).toEqual({
      time: expected.time,
      open: expected.open,
      high: expected.high,
      low: expected.low,
      close: expected.close,
      volume: expected.volume,
    });
    expect(applied.high).toBeGreaterThanOrEqual(Math.max(applied.open, applied.close));
  });

  test('second chart.full replaces series; empty full clears', () => {
    let state = initialChartState();
    state = reduceChartMessage(state, 'chart.full', {
      bars: [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 }],
      seq: 1,
    });
    expect(state.bars).toHaveLength(1);

    state = reduceChartMessage(state, 'chart.full', {
      bars: [
        { time: 10, open: 2, high: 3, low: 1, close: 2.5, volume: 2 },
        { time: 11, open: 2.5, high: 4, low: 2, close: 3, volume: 3 },
      ],
      seq: 2,
    });
    expect(state.seq).toBe(2);
    expect(state.bars).toHaveLength(2);
    const first = state.bars[0];
    expect(first).toBeDefined();
    if (!first) return;
    expect(first.time).toBe(10);

    state = reduceChartMessage(state, 'chart.init', {
      theme: 'void',
      seriesKey: 'x',
      panes: [],
      cssVars: {},
    });
    expect(state.bars).toEqual([]);
    expect(state.seq).toBe(0);

    state = reduceChartMessage(state, 'chart.full', { bars: [], seq: 3 });
    expect(state.bars).toEqual([]);
    expect(state.seq).toBe(3);
  });

  test('handshake handler returns init + full envelopes', () => {
    const doc = {
      ...defaultChartDocument(),
      symbol: 'SOL/USDT',
      exchange: 'binance',
      historyBars: 40,
    };
    const session = buildChartSession({ doc, useMockBars: true });
    const ready = encode(VIEW_TO_HOST.WebviewReady, {
      view: 'chart',
      capabilities: ['chart-full'],
    });
    const result = handleChartWebviewMessage(ready, () => ({
      init: session.init,
      full: session.full,
    }));
    expect(result.kind).toBe('init');
    if (result.kind !== 'init') return;
    expect(result.envelope.type).toBe(HOST_TO_VIEW.ChartInit);
    expect(result.full.type).toBe(HOST_TO_VIEW.ChartFull);
    expect((result.full.payload as { bars: unknown[] }).bars).toHaveLength(40);
  });

  test('normalizeBars accepts short keys and ignores garbage', () => {
    const bars = normalizeBars([
      { t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
      { time: 2, open: 1, high: 1, low: 1, close: 1 },
      null,
      { open: 1 },
    ]);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toEqual({
      time: 1,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 10,
    });
  });

  test('reducer ignores unknown types', () => {
    const state = reduceChartMessage(initialChartState(), 'nope', {});
    expect(state).toEqual(initialChartState());
  });

  test('chart.full lookahead static grep is stored (not a live-safe proof)', () => {
    const state = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }],
      seq: 1,
      lookahead: {
        static: true,
        tainted: true,
        hits: [{ kind: 'lookahead_on', line: 2, col: 0, text: 'lookahead_on' }],
        note: 'Static grep overlay — not dynamic taint, not a live-safe proof.',
      },
    });
    expect(state.lookahead?.tainted).toBe(true);
    expect(state.lookahead?.static).toBe(true);
    expect(state.lookahead?.hits[0]?.kind).toBe('lookahead_on');
  });

  test('chart.debugCursor sets debugBarIndex overlay (not a studio)', () => {
    const state = reduceChartMessage(initialChartState(), 'chart.debugCursor', { barIndex: 4 });
    expect(state.debugBarIndex).toBe(4);
    const cleared = reduceChartMessage(state, 'chart.debugCursor', { barIndex: 'x' });
    expect(cleared.debugBarIndex).toBeNull();
  });

  test('chart.init / host.run.status plugin fields are inert (lightweight core)', () => {
    let state = initialChartState();
    state = reduceChartMessage(state, 'chart.init', {
      theme: 'void',
      seriesKey: 'binance|spot|BTC/USDT|1m',
      panes: [],
      cssVars: {},
      plugins: { source: 'binance-rest', engine: 'server', extra: 'drop' },
    });
    // pickChartPlugins may still parse wire payload for forward-compat, but chips are gone
    expect(state.plugins).toEqual({ source: 'binance-rest', engine: 'server' });
    expect(state.bars).toEqual([]);

    state = reduceChartMessage(state, 'chart.full', {
      bars: [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1 }],
      seq: 1,
    });
    expect(state.bars).toHaveLength(1);
    const barsBefore = state.bars;

    const status = applyChartHostMessage(state, 'host.run.status', {
      epoch: 0,
      state: 'plugins',
      plugins: { source: 'okx-rest', stream: 'binance-ws', engine: 'pyodide', storage: 'local' },
    });
    expect(status.requestReload).toBe(false);
    expect(status.state.bars).toBe(barsBefore);
    expect(status.state.seq).toBe(1);
    expect(status.state.plugins).toEqual({
      source: 'okx-rest',
      stream: 'binance-ws',
      engine: 'pyodide',
      storage: 'local',
    });

    const noPlugins = applyChartHostMessage(status.state, 'host.run.status', {
      epoch: 1,
      state: 'running',
    });
    expect(noPlugins.state.plugins).toEqual(status.state.plugins);
    expect(noPlugins.state.bars).toBe(status.state.bars);

    const badPlugins = applyChartHostMessage(status.state, 'host.run.status', {
      epoch: 2,
      state: 'plugins',
      plugins: ['x'],
    });
    expect(badPlugins.state.plugins).toEqual(status.state.plugins);

    // HUD chips removed — always empty
    expect(pluginChipSpecs(status.state.plugins)).toEqual([]);
    expect(pluginChipSpecs(undefined)).toEqual([]);
    expect(pluginChipSpecs({})).toEqual([]);
    expect(pluginChipSpecs({ source: '  ' })).toEqual([]);
    expect(pickChartPlugins(['x'])).toBeUndefined();
    expect(pickChartPlugins(null)).toBeUndefined();
    expect(pickChartPlugins({ source: 'mexc-rest', stream: 1 })).toEqual({ source: 'mexc-rest' });

    const reinit = reduceChartMessage(status.state, 'chart.init', {
      theme: 'void',
      seriesKey: 'x',
      panes: [],
      cssVars: {},
    });
    expect(reinit.plugins).toEqual(status.state.plugins);
    expect(reinit.bars).toEqual([]);

    const emptyPlugins = reduceChartMessage(reinit, 'chart.init', {
      theme: 'void',
      seriesKey: 'x',
      panes: [],
      cssVars: {},
      plugins: {},
    });
    expect(emptyPlugins.plugins).toEqual({});

    const hostile: Record<string, unknown> = { epoch: 0, state: 'plugins' };
    Object.defineProperty(hostile, 'plugins', {
      get() {
        throw new Error('boom-plugins');
      },
    });
    expect(() => applyChartHostMessage(status.state, 'host.run.status', hostile)).not.toThrow();
  });
});

describe('chart.delta merge + seq gap → requestReload', () => {
  const b = (t: number) => ({
    time: t,
    open: 1,
    high: 2,
    low: 0.5,
    close: 1.5,
    volume: 1,
  });

  test('continuous delta merges tail at baseIndex', () => {
    let state = initialChartState();
    state = reduceChartMessage(state, 'chart.full', {
      bars: [b(1), b(2), b(3)],
      seq: 10,
    });
    const tip = applyChartHostMessage(state, 'chart.delta', {
      baseIndex: 2,
      tail: [{ ...b(3), close: 1.8 }],
      seq: 11,
    });
    expect(tip.requestReload).toBe(false);
    expect(tip.state.seq).toBe(11);
    expect(tip.state.bars).toHaveLength(3);
    expect(tip.state.bars[2]?.close).toBe(1.8);

    const append = applyChartHostMessage(tip.state, 'chart.delta', {
      baseIndex: 3,
      tail: [b(4)],
      seq: 12,
    });
    expect(append.requestReload).toBe(false);
    expect(append.state.bars).toHaveLength(4);
    expect(append.state.bars[3]?.time).toBe(4);
  });

  test('seq gap and delta-before-full set requestReload; duplicate no-ops', () => {
    let state = initialChartState();
    const before = applyChartHostMessage(state, 'chart.delta', {
      baseIndex: 0,
      tail: [b(1)],
      seq: 1,
    });
    expect(before.requestReload).toBe(true);
    expect(before.state.bars).toEqual([]);

    state = reduceChartMessage(state, 'chart.full', { bars: [b(1)], seq: 5 });
    const gap = applyChartHostMessage(state, 'chart.delta', {
      baseIndex: 0,
      tail: [b(9)],
      seq: 9,
    });
    expect(gap.requestReload).toBe(true);
    expect(gap.state.seq).toBe(5);

    const dup = applyChartHostMessage(state, 'chart.delta', {
      baseIndex: 0,
      tail: [b(1)],
      seq: 5,
    });
    expect(dup.requestReload).toBe(false);
    expect(dup.state).toEqual(state);
  });

  test('unsafe baseIndex / malformed delta handling', () => {
    let state = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [b(1)],
      seq: 1,
    });
    const badBase = applyChartHostMessage(state, 'chart.delta', {
      baseIndex: 5,
      tail: [b(2)],
      seq: 2,
    });
    expect(badBase.requestReload).toBe(true);

    const malformed = applyChartHostMessage(state, 'chart.delta', { seq: 2 });
    expect(malformed.requestReload).toBe(false);
    expect(malformed.state).toEqual(state);

    expect(classifyDeltaSeq(1, 2)).toBe('continuous');
    expect(classifyDeltaSeq(1, 1)).toBe('duplicate');
    expect(classifyDeltaSeq(1, 3)).toBe('gap');
    expect(classifyDeltaSeq(0, 1)).toBe('gap');
    expect(mergeBarTail([b(1)], 0, [b(9)])).toEqual([b(9)]);
    expect(mergeBarTail([b(1)], -1, [b(9)])).toBeNull();
  });

  test('chart.full plots become overlay lines aligned to bars', () => {
    const init = reduceChartMessage(initialChartState(), 'chart.init', {
      theme: 'void',
      seriesKey: 'binance|spot|BTC/USDT|1m',
      panes: [],
      cssVars: {},
    });
    expect(init.plots).toEqual([]);
    const withPlots = reduceChartMessage(init, 'chart.full', {
      bars: [b(1), b(2), b(3)],
      plots: { sma: [10, 11, 12], ema: [9, null, 11] },
      seq: 2,
    });
    expect(withPlots.plots).toEqual([
      { id: 'sma', values: [10, 11, 12], kind: 'line' },
      { id: 'ema', values: [9, null, 11], kind: 'line' },
    ]);
    expect(normalizePlotLines([1, 2, 3])).toEqual([
      { id: 'plot', values: [1, 2, 3], kind: 'line' },
    ]);
    expect(normalizePlotLines(undefined, { rsi: [30, 40] })).toEqual([
      { id: 'rsi', values: [30, 40], kind: 'line' },
    ]);
    expect(chartLayoutOptions().attributionLogo).toBe(false);
    expect(chartLayoutOptions().textColor).toBe('#bfbdb6');
    expect(chartLayoutOptions().textColor.includes('var(')).toBe(false);
  });

  test('chart.delta encode → decode → reducer apply', () => {
    const env = encode(HOST_TO_VIEW.ChartDelta, {
      baseIndex: 1,
      tail: [b(2)],
      seq: 2,
      plots: { x: [1] },
    });
    const decoded = decode(env);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    const state = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [b(1), b(2)],
      seq: 1,
    });
    const out = applyChartHostMessage(
      state,
      decoded.envelope.type,
      decoded.envelope.payload as Record<string, unknown>,
    );
    expect(out.requestReload).toBe(false);
    expect(out.state.seq).toBe(2);
    expect(out.state.bars).toHaveLength(2);
    expect(out.state.bars[1]?.time).toBe(2);
  });

  test('resolvePlotPaintKind maps engine kind/style', () => {
    expect(resolvePlotPaintKind({ kind: 'hline' })).toBe('hline');
    expect(resolvePlotPaintKind({ kind: 'bgcolor' })).toBe('bgcolor');
    expect(resolvePlotPaintKind({ kind: 'barcolor' })).toBe('barcolor');
    expect(resolvePlotPaintKind({ kind: 'plotshape' })).toBe('shape');
    expect(resolvePlotPaintKind({ kind: 'plotchar' })).toBe('shape');
    expect(resolvePlotPaintKind({ kind: 'plotarrow' })).toBe('shape');
    expect(resolvePlotPaintKind({ style: 'histogram' })).toBe('histogram');
    expect(resolvePlotPaintKind({ style: 'plot.style_columns' })).toBe('histogram');
    expect(resolvePlotPaintKind({ style: 'stepline' })).toBe('step');
    expect(resolvePlotPaintKind({ style: 'area' })).toBe('area');
    expect(resolvePlotPaintKind({ style: 'areabr' })).toBe('area');
    expect(resolvePlotPaintKind({ style: 'linebr' })).toBe('line');
    expect(resolvePlotPaintKind({ style: 'line' })).toBe('line');
    expect(resolvePlotPaintKind({ kind: 'fill' })).toBe('fill');
    expect(resolvePlotPaintKind({ kind: 'plotbar' })).toBe('plotbar');
    expect(resolvePlotPaintKind({ kind: 'plotcandle' })).toBe('plotcandle');
    expect(resolvePlotPaintKind({ style: 'bars' })).toBe('plotbar');
    expect(resolvePlotPaintKind({ style: 'candles' })).toBe('plotcandle');
  });

  test('normalizePlotLines copies fill/ohlc edges and linestyle/offset/show_last', () => {
    const plots = normalizePlotLines(
      undefined,
      {
        mid: [1, 2, 3, 4],
        upper: [2, 3, 4, 5],
        lower: [0, 1, 2, 3],
        px: [10, 11, 12, 13],
        'px.open': [9, 10, 11, 12],
        'px.high': [11, 12, 13, 14],
        'px.low': [8, 9, 10, 11],
        brs: [10, 11, 12, 13],
        'brs.open': [9, 10, 11, 12],
        'brs.high': [11, 12, 13, 14],
        'brs.low': [8, 9, 10, 11],
      },
      {
        mid: { kind: 'plot', linestyle: 'plot.linestyle_dotted', offset: 1, show_last: 2 },
        band: { kind: 'fill', plot1: 'upper', plot2: 'lower', color: '#00ff00' },
        px: { kind: 'plotcandle', open: 'px.open', high: 'px.high', low: 'px.low', wickcolor: '#111' },
        brs: { kind: 'plotbar', style: 'bars' },
      },
    );
    const mid = plots.find((p) => p.id === 'mid');
    expect(mid?.linestyle).toBe('plot.linestyle_dotted');
    expect(mid?.offset).toBe(1);
    expect(mid?.showLast).toBe(2);
    const band = plots.find((p) => p.id === 'band');
    expect(band?.kind).toBe('fill');
    expect(band?.plot1).toBe('upper');
    expect(band?.plot2).toBe('lower');
    expect(band?.values).toEqual([2, 3, 4, 5]);
    expect(band?.fillLower).toEqual([0, 1, 2, 3]);
    const cdl = plots.find((p) => p.id === 'px');
    expect(cdl?.kind).toBe('plotcandle');
    expect(cdl?.open).toEqual([9, 10, 11, 12]);
    expect(cdl?.high).toEqual([11, 12, 13, 14]);
    expect(cdl?.low).toEqual([8, 9, 10, 11]);
    expect(cdl?.wickcolor).toBe('#111');
    expect(plots.some((p) => p.id === 'px.open')).toBe(false);
    expect(plots.find((p) => p.id === 'brs')?.kind).toBe('plotbar');
  });

  test('applyPlotWindow honours offset and show_last', () => {
    expect(applyPlotWindow([10, 20, 30, 40], 1)).toEqual([null, 10, 20, 30]);
    expect(applyPlotWindow([10, 20, 30, 40], -1)).toEqual([20, 30, 40, null]);
    expect(applyPlotWindow([10, 20, 30, 40], 0, 2)).toEqual([null, null, 30, 40]);
    expect(applyPlotWindow([10, 20, 30, 40], 1, 2)).toEqual([null, null, 20, 30]);
  });

  test('mapPlotLineStyle maps pine tokens', () => {
    expect(mapPlotLineStyle('plot.linestyle_solid')).toBe(LineStyle.Solid);
    expect(mapPlotLineStyle('hline.style_dashed')).toBe(LineStyle.Dashed);
    expect(mapPlotLineStyle('linestyle_dotted')).toBe(LineStyle.Dotted);
    expect(mapPlotLineStyle(undefined, LineStyle.Dashed)).toBe(LineStyle.Dashed);
  });

  test('chart.full maps plot_meta, engine drawings, inputs, strategy, window', () => {
    const state = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [b(1), b(2)],
      series: { sma: [1, 2], bg: ['#112233', '#223344'] },
      plotMeta: {
        sma: { kind: 'plot', style: 'histogram', color: '#22d3ee' },
        bg: { kind: 'bgcolor' },
      },
      drawings: [{ type: 'line', t1: 1, p1: 2, t2: 2, p2: 3, color: '#fff' }],
      inputs: [{ title: 'Length', type: 'int', value: 14, defval: 9 }],
      strategy: {
        trades: [{ id: 'long', kind: 'entry', time: 1, price: 10, direction: 'long' }],
        stats: { trades: 1, entries: 1, exits: 0 },
        equity: [100, 110],
      },
      times: [1, 2],
      window: { from_bar: 0, to_bar: 1, total_bars: 500 },
      alerts: [{ message: 'x' }, { message: 'y' }],
      seq: 4,
    });
    expect(state.plots.find((p) => p.id === 'sma')?.kind).toBe('histogram');
    expect(state.plots.find((p) => p.id === 'bg')?.kind).toBe('bgcolor');
    expect(state.engineDrawings).toEqual([
      { type: 'line', t1: 1, p1: 2, t2: 2, p2: 3, color: '#fff' },
    ]);
    expect(state.inputs).toEqual([
      {
        id: 'input-0',
        varName: '',
        title: 'Length',
        titleProvided: true,
        type: 'int',
        value: 14,
        defval: 9,
      },
    ]);
    expect(state.strategy?.trades).toHaveLength(1);
    expect(state.strategy?.equity).toEqual([100, 110]);
    expect(state.window).toEqual({ fromBar: 0, toBar: 1, totalBars: 500 });
    expect(state.alertsCount).toBe(2);
    expect(state.drawings).toEqual([]);
  });

  test('user trendlines stay when engine drawings arrive; user batch replaces', () => {
    const withUser = reduceChartMessage(initialChartState(), 'chart.init', {
      theme: 'void',
      seriesKey: 'k',
      panes: [],
      cssVars: {},
      drawings: [
        {
          id: 'tl1',
          tool: 'trendline',
          points: [
            { time: 1, price: 1 },
            { time: 2, price: 2 },
          ],
        },
      ],
    });
    expect(withUser.drawings).toHaveLength(1);
    const engine = reduceChartMessage(withUser, 'chart.full', {
      bars: [b(1)],
      drawings: [{ type: 'label', t1: 1, p1: 2, text: 'hi' }],
      seq: 2,
    });
    expect(engine.drawings).toHaveLength(1);
    expect(engine.engineDrawings).toEqual([{ type: 'label', t1: 1, p1: 2, text: 'hi' }]);
    const userBatch = reduceChartMessage(engine, 'chart.full', {
      bars: [b(1)],
      drawings: [],
      seq: 3,
    });
    expect(userBatch.drawings).toEqual([]);
  });

  test('normalize helpers skip hostile / empty extras', () => {
    expect(normalizeEngineDrawings([{ tool: 'trendline' }, { type: 'box', t1: 1, p1: 2, t2: 3, p2: 4 }])).toEqual([
      { type: 'box', t1: 1, p1: 2, t2: 3, p2: 4 },
    ]);
    expect(normalizeEngineDrawings('nope')).toEqual([]);
    expect(normalizeInputs({ Length: 9, On: true })).toEqual([
      {
        id: 'input-0',
        varName: '',
        title: 'Length',
        titleProvided: true,
        type: 'int',
        value: 9,
        defval: 9,
      },
      {
        id: 'input-1',
        varName: '',
        title: 'On',
        titleProvided: true,
        type: 'boolean',
        value: true,
        defval: true,
      },
    ]);
    expect(normalizeInputs([])).toEqual([]);
    expect(
      normalizeInputs([
        {
          title: 'Mode',
          type: 'string',
          value: 'sma',
          options: ['sma', 'ema'],
          minval: 1,
          maxval: '9',
          step: 1,
        },
        { title: 'Skip', type: 'enum' },
        { id: 'OnlyId', type: 'int', value: 3, min: 'nope', step: 0 },
      ]),
    ).toEqual([
      {
        id: 'input-0',
        varName: '',
        title: 'Mode',
        titleProvided: true,
        type: 'string',
        value: 'sma',
        defval: undefined,
        options: ['sma', 'ema'],
        min: 1,
        max: 9,
        step: 1,
      },
      {
        id: 'input-1',
        varName: '',
        title: 'Skip',
        titleProvided: true,
        type: 'enum',
        value: undefined,
        defval: undefined,
      },
      {
        id: 'OnlyId',
        varName: '',
        title: 'OnlyId',
        titleProvided: false,
        type: 'int',
        value: 3,
        defval: undefined,
      },
    ]);
    expect(inputWidget({ title: 'On', type: 'bool', value: true })).toEqual({ kind: 'check' });
    expect(inputWidget({ title: 'Src', type: 'source', value: 'close' }).kind).toBe('select');
    expect(inputWidget({ title: 'Src', type: 'source', value: 'hl2', options: ['close'] })).toEqual({
      kind: 'select',
      options: ['close'],
    });
    expect(inputWidget({ title: 'Mode', type: 'enum', value: 'sma', options: ['sma', 'ema'] })).toEqual({
      kind: 'select',
      options: ['sma', 'ema'],
    });
    expect(inputWidget({ title: 'Mode', type: 'enum', value: 'sma' })).toEqual({ kind: 'text' });
    expect(inputWidget({ title: 'Ink', type: 'color', value: '#abc' })).toEqual({ kind: 'color' });
    expect(inputWidget({ title: 'Ink', type: 'color', value: 'blue' })).toEqual({ kind: 'text' });
    expect(inputColorValue('#ABC')).toBe('#aabbcc');
    expect(inputColorValue('#112233')).toBe('#112233');
    expect(inputColorValue('blue')).toBeUndefined();
    expect(inputColorValue(1)).toBeUndefined();
    expect(inputWidget({ title: 'Length', type: 'int', value: 14, min: 1, max: 50, step: 2 })).toEqual({
      kind: 'number',
      step: '2',
      min: 1,
      max: 50,
    });
    expect(inputWidget({ title: 'Mult', type: 'float', value: 1.5 })).toEqual({ kind: 'number', step: 'any' });
    expect(inputWidget({ title: 'Name', type: 'string', value: 'x' })).toEqual({ kind: 'text' });
    expect(normalizeStrategy({ trades: [{ id: 'x' }] })).toBeUndefined();
    expect(normalizeStrategy({ trades: [{ id: 'x', kind: 'entry' }], equity: [1, 2] })?.stats.entries).toBe(1);
  });

  test('strategy and shape markers from envelope extras', () => {
    const markers = strategyMarkersFromTrades({
      trades: [
        { id: 'L', kind: 'entry', direction: 'long', time: 1 },
        { id: 'S', kind: 'entry', direction: 'short', time: 2 },
        { id: 'X', kind: 'exit', time: 3 },
      ],
      stats: { trades: 3, entries: 2, exits: 1 },
    });
    expect(markers).toHaveLength(3);
    expect(markers[0]?.shape).toBe('arrowUp');
    expect(markers[1]?.shape).toBe('arrowDown');
    expect(markers[2]?.shape).toBe('circle');
  });

  test('strategy markers fall back to barIndex and normalize ms times', () => {
    // barIndex-only trade resolves through bars/times (like divergence markers).
    const bars = [b(100), b(200), b(300), b(400)];
    const byIndex = strategyMarkersFromTrades(
      {
        trades: [
          { id: 'L', kind: 'entry', direction: 'long', barIndex: 2 },
          { id: 'X', kind: 'exit', barIndex: 3 },
        ],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      bars,
    );
    expect(byIndex.map((m) => m.time)).toEqual([300 as never, 400 as never]);
    // Millisecond trade time normalizes to unix seconds.
    const ms = strategyMarkersFromTrades({
      trades: [{ id: 'M', kind: 'entry', direction: 'short', time: 1700000000_000 }],
      stats: { trades: 1, entries: 1, exits: 0 },
    });
    expect(ms[0]?.time).toBe(1700000000 as never);
    // Engine `times` overlay (ms) resolves against bars by index.
    const msBars = [b(1700000000), b(1700000060)];
    const withTimes = strategyMarkersFromTrades(
      {
        trades: [{ id: 'T', kind: 'entry', direction: 'long', barIndex: 1 }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      msBars,
      [1700000000_000, 1700000060_000],
    );
    expect(withTimes[0]?.time).toBe(1700000060 as never);
    // Nothing resolvable -> marker dropped, not misplaced.
    const orphan = strategyMarkersFromTrades(
      {
        trades: [{ id: 'O', kind: 'entry', direction: 'long', barIndex: 99 }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      bars,
    );
    expect(orphan).toHaveLength(0);
  });

  test('normalizeStrategy normalizes ms trade times to seconds', () => {
    const s = normalizeStrategy({
      trades: [{ id: 'T', kind: 'entry', direction: 'long', time: 1700000000_000, bar_index: 4 }],
      equity: [1, 2],
    });
    expect(s?.trades[0]?.time).toBe(1700000000);
    expect(s?.trades[0]?.barIndex).toBe(4);
  });

  test('strategy and shape markers from envelope extras (continued)', () => {
    const markers = strategyMarkersFromTrades({
      trades: [
        { id: 'L', kind: 'entry', direction: 'long', time: 1 },
        { id: 'S', kind: 'entry', direction: 'short', time: 2 },
        { id: 'X', kind: 'exit', time: 3 },
      ],
      stats: { trades: 3, entries: 2, exits: 1 },
    });
    expect(markers).toHaveLength(3);
    const shapes = shapeMarkersFromPlots(
      [b(1), b(2)],
      [{ id: 'sig', values: [1, 0], kind: 'shape', location: 'belowbar', char: '↓' }],
    );
    expect(shapes).toHaveLength(1);
    expect(shapes[0]?.shape).toBe('arrowDown');
    expect(shapes[0]?.text).toBe('↓');
    const bare = shapeMarkersFromPlots([b(1)], [{ id: 'sig', values: [1], kind: 'shape' }]);
    expect(bare).toHaveLength(1);
    expect(bare[0]?.text).toBe('');
    expect(bare[0]?.color).toBe('#8b9cff');
    const div = normalizeDivergence({
      engines: ['server', 'pyodide'],
      count: 2,
      truncated: false,
      points: [
        { barIndex: 0, time: 1, kind: 'series', key: 'sma' },
        { barIndex: 1, kind: 'event', key: 'entry|1||long' },
      ],
    });
    expect(div?.engines).toEqual(['server', 'pyodide']);
    const dMarkers = divergenceMarkersFromState([b(1), b(2)], div);
    expect(dMarkers).toHaveLength(2);
    expect(dMarkers[0]?.shape).toBe('square');
    expect(dMarkers[1]?.text).toBe('Evt');
  });

  test('stub painter records plot kinds and strategy trade count', () => {
    if (typeof document === 'undefined') return;
    const host = document.createElement('div');
    const ph = document.createElement('p');
    ph.className = 'chart-host__placeholder';
    host.append(ph);
    const painter = createChartPainter(host);
    painter.apply({
      ...initialChartState(),
      ready: true,
      theme: 'void',
      seriesKey: 'binance|spot|BTC/USDT|1m',
      bars: [b(1), b(2)],
      plots: [
        { id: 'sma', values: [1, 2], kind: 'histogram' },
        { id: 'hl', values: [1.5, 1.5], kind: 'hline' },
      ],
      strategy: {
        trades: [{ id: 'L', kind: 'entry', time: 1, price: 1 }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      engineDrawings: [{ type: 'line', t1: 1, p1: 1, t2: 2, p2: 2 }],
      seq: 7,
    });
    expect(host.getAttribute('data-axis-plot-kinds')).toBe('histogram,hline');
    expect(host.getAttribute('data-axis-strategy-trades')).toBe('1');
    expect(host.getAttribute('data-axis-engine-drawings')).toBe('1');
    expect(host.getAttribute('data-axis-plot-count')).toBe('2');
    painter.dispose();
  });

  test('painter opens the oscillator pane from chart.full overlay and script name', () => {
    if (typeof document === 'undefined') return;
    const host = document.createElement('div');
    const painter = createChartPainter(host);
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars: [b(1), b(2)],
      plots: [{ id: 'plot', title: 'Close', values: [1, 2], kind: 'line' }],
      overlay: false,
      scriptName: 'Separate pane',
      seq: 1,
    });
    expect(host.getAttribute('data-axis-pane-oscillator')).toBe('1');
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars: [b(1), b(2)],
      plots: [{ id: 'sma', title: 'SMA', values: [1, 2], kind: 'line' }],
      overlay: true,
      scriptName: 'SMA',
      seq: 2,
    });
    expect(host.getAttribute('data-axis-pane-oscillator')).toBe('0');
    painter.dispose();
  });

  test('applyPlotOverlays paints fill, plotbar, plotcandle and honours linestyle/offset/show_last', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    const added: Array<{ type: unknown; opts: Record<string, unknown>; data: unknown[] }> = [];
    const chart = {
      addSeries(type: unknown, opts: Record<string, unknown>) {
        const rec: { type: unknown; opts: Record<string, unknown>; data: unknown[] } = {
          type,
          opts,
          data: [],
        };
        added.push(rec);
        return {
          setData(data: unknown[]) {
            rec.data = data;
          },
          applyOptions(next: Record<string, unknown>) {
            Object.assign(rec.opts, next);
          },
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    const priceLines: Array<Record<string, unknown>> = [];
    const candle = {
      createPriceLine(opts: Record<string, unknown>) {
        priceLines.push(opts);
        return opts;
      },
      removePriceLine() {},
    };
    const band = normalizePlotLines(
      undefined,
      { upper: [2, 3, 4, 5], lower: [0, 1, 2, 3] },
      { cloud: { kind: 'fill', plot1: 'upper', plot2: 'lower', color: '#22d3ee' } },
    );
    const ohlcPlots = normalizePlotLines(
      undefined,
      {
        px: [10, 11, 12, 13],
        'px.open': [9, 10, 11, 12],
        'px.high': [11, 12, 13, 14],
        'px.low': [8, 9, 10, 11],
        brs: [10, 11, 12, 13],
        'brs.open': [9, 10, 11, 12],
        'brs.high': [11, 12, 13, 14],
        'brs.low': [8, 9, 10, 11],
        sma: [1, 2, 3, 4],
      },
      {
        px: { kind: 'plotcandle', color: '#26a69a' },
        brs: { kind: 'plotbar', color: '#ef5350' },
        sma: { kind: 'plot', linestyle: 'dotted', offset: 1, show_last: 2 },
        hl: { kind: 'hline', linestyle: 'hline.style_dotted' },
      },
    );
    const hl = { id: 'hl', values: [1.5, 1.5, 1.5, 1.5], kind: 'hline' as const, linestyle: 'hline.style_dotted' };
    applyPlotOverlays(
      chart as never,
      candle as never,
      new Map(),
      [],
      bars,
      [...band, ...ohlcPlots, hl],
    );

    const types = added.map((a) => a.type);
    expect(types).toContain(added.find((a) => a.opts.title === 'cloud')?.type);
    expect(added.some((a) => a.opts.title === 'cloud')).toBe(true);
    expect(added.some((a) => a.opts.title === 'px')).toBe(true);
    expect(added.some((a) => a.opts.title === 'brs')).toBe(true);
    expect(added.some((a) => a.opts.title === 'sma')).toBe(true);

    const sma = added.find((a) => a.opts.title === 'sma');
    expect(sma?.opts.lineStyle).toBe(LineStyle.Dotted);
    expect(sma?.data).toEqual([
      { time: 3, value: 2 },
      { time: 4, value: 3 },
    ]);

    expect(priceLines[0]?.lineStyle).toBe(LineStyle.Dotted);
    expect(priceLines[0]?.price).toBe(1.5);

    const px = ohlcPlots.find((p) => p.id === 'px');
    expect(px).toBeDefined();
    if (!px) return;
    const ohlc = toOhlcOverlayPoints(bars, px);
    expect(ohlc[0]).toEqual({ time: 1, open: 9, high: 11, low: 8, close: 10 });

    const fill = band.find((p) => p.id === 'cloud');
    expect(fill).toBeDefined();
    if (!fill) return;
    const fillPts = toFillBandPoints(bars, fill);
    expect(fillPts[0]).toEqual({
      time: 1,
      open: 2,
      high: 2,
      low: 0,
      close: 0,
      color: '#22d3ee',
    });
    const cloud = added.find((a) => a.opts.title === 'cloud');
    expect(cloud?.data[0]).toEqual({ time: 1, value: 2, color: '#22d3ee' });
    const cloudBand = added.find((a) => a.opts.title === 'cloud:band');
    expect(cloudBand?.data[0]).toMatchObject({ time: 1, open: 2, high: 2, low: 0, close: 0 });
    const bandColor = (cloudBand?.data[0] as { color?: string } | undefined)?.color ?? '';
    expect(bandColor.startsWith('rgba(')).toBe(true);
    const order = added.map((a) => String(a.opts.title));
    expect(order.indexOf('cloud')).toBeLessThan(order.indexOf('sma'));
    expect(order.indexOf('cloud')).toBeLessThan(order.indexOf('px'));
    const pxSeries = added.find((a) => a.opts.title === 'px');
    expect(pxSeries?.opts.upColor).toBe('#26a69a');
    expect(pxSeries?.opts.downColor).not.toBe(pxSeries?.opts.upColor);
    const brsSeries = added.find((a) => a.opts.title === 'brs');
    expect(brsSeries?.opts.upColor).not.toBe(brsSeries?.opts.downColor);
  });

  test('equity and off-price histograms target subpanes / equity scale', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    const added: Array<{ opts: Record<string, unknown>; paneIndex?: number }> = [];
    const scales: string[] = [];
    const chart = {
      addSeries(_type: unknown, opts: Record<string, unknown>, paneIndex?: number) {
        const rec = { opts, data: [] as unknown[], paneIndex };
        added.push(rec);
        return {
          setData(data: unknown[]) {
            rec.data = data;
          },
          applyOptions(next: Record<string, unknown>) {
            Object.assign(rec.opts, next);
          },
          moveToPane() {},
          getPane() {
            return { paneIndex: () => paneIndex ?? 0 };
          },
        };
      },
      removeSeries() {},
      priceScale(id: string) {
        scales.push(id);
        return { applyOptions() {} };
      },
    };
    const candle = {
      createPriceLine() {
        return {};
      },
      removePriceLine() {},
    };
    const near = { id: 'cols', values: [1, 1.2, 1.1, 1.4], kind: 'histogram' as const, color: '#60a5fa' };
    const volume = { id: 'vol', values: [1000, 2000, 1500, 1800], kind: 'histogram' as const, color: '#60a5fa' };
    const equity = { id: '__equity', values: [10000, 10050, 10020, 10100], kind: 'line' as const, color: '#e7e5e4' };
    const sma = { id: 'sma', values: [1, 1.2, 1.1, 1.3], kind: 'line' as const, color: '#22d3ee' };
    expect(resolvePlotPaneTarget(near, bars)).toBe('price');
    expect(resolvePlotPaneTarget(volume, bars)).toBe('volume');
    expect(resolvePlotPaneTarget(equity, bars)).toBe('price');
    expect(resolvePlotPaneTarget(sma, bars)).toBe('price');
    expect(overlayPriceScaleId(near, bars)).toBeUndefined();
    expect(overlayPriceScaleId(volume, bars)).toBe('osc');
    expect(overlayPriceScaleId(equity, bars)).toBe('equity');
    expect(overlayPriceScaleId(sma, bars)).toBeUndefined();
    const layout = { volumeIndex: 1, oscillatorIndex: 2 };
    applyPlotOverlays(
      chart as never,
      candle as never,
      new Map(),
      [],
      bars,
      [volume, near, equity, sma],
      undefined,
      layout,
    );
    const equitySeries = added.find((a) => a.opts.priceScaleId === 'equity');
    expect(equitySeries?.opts.lastValueVisible).toBe(false);
    expect(equitySeries?.opts.priceLineVisible).toBe(false);
    expect(equitySeries?.opts.lineStyle).toBe(LineStyle.LargeDashed);
    expect(added.find((a) => a.opts.title === 'sma')?.paneIndex).toBe(0);
    expect(added.find((a) => a.opts.title === 'cols')?.paneIndex).toBe(0);
    expect(added.find((a) => a.opts.title === 'vol')?.paneIndex).toBe(1);
    expect(scales).toContain('equity');
    const areaChart = {
      addSeries(_type: unknown, opts: Record<string, unknown>, paneIndex?: number) {
        const rec = { opts, data: [] as unknown[], paneIndex };
        added.push(rec);
        return {
          setData(data: unknown[]) {
            rec.data = data;
          },
          applyOptions() {},
          moveToPane() {},
          getPane() {
            return { paneIndex: () => paneIndex ?? 0 };
          },
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    applyPlotOverlays(areaChart as never, candle as never, new Map(), [], bars, [
      { id: 'band', values: [1, 1.2, 1.4, 1.1], kind: 'area', color: '#34d399' },
      sma,
    ]);
    const area = added.find((a) => a.opts.title === 'band');
    expect(String(area?.opts.topColor)).toMatch(/^rgba\(/);
    expect(area?.opts.topColor).not.toBe('#34d399');
    expect(area?.opts.relativeGradient).toBe(true);
  });

  test('resolvePlotPaneTarget honours plot_meta.pane and oscillator ids', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    expect(parsePlotPaneHint('vol')).toBe('volume');
    expect(parsePlotPaneHint('oscillator')).toBe('oscillator');
    expect(parsePlotPaneHint('main')).toBe('price');
    const rsi = { id: 'rsi', values: [40, 50, 60, 55], kind: 'line' as const };
    const macdHist = {
      id: 'macd_hist',
      values: [0.1, -0.2, 0.3, 0.05],
      kind: 'histogram' as const,
    };
    const forced = {
      id: 'custom',
      values: [1, 2, 3, 4],
      kind: 'line' as const,
      pane: 'oscillator' as const,
    };
    expect(resolvePlotPaneTarget(rsi, bars)).toBe('oscillator');
    expect(resolvePlotPaneTarget(macdHist, bars)).toBe('oscillator');
    expect(resolvePlotPaneTarget(forced, bars)).toBe('oscillator');
    const fromMeta = normalizePlotLines(
      undefined,
      { osc: [10, 20, 30, 40] },
      { osc: { style: 'histogram', pane: 'volume' } },
    );
    expect(fromMeta[0]?.pane).toBe('volume');
    expect(resolvePlotPaneTarget(fromMeta[0]!, bars)).toBe('volume');
  });

  test('resolvePlotPaneTarget sends RSI and overlay false to the oscillator pane', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    const rsiTitle = { id: 'plot', title: 'RSI', values: [40, 55, 60, 48], kind: 'line' as const };
    const rsiPriceLike = { id: 'plot', title: 'RSI', values: [1, 1.2, 1.1, 1.3], kind: 'line' as const };
    expect(resolvePlotPaneTarget(rsiTitle, bars, { scriptName: 'SMA', overlay: true })).toBe('oscillator');
    expect(resolvePlotPaneTarget(rsiPriceLike, bars, { overlay: true })).toBe('oscillator');
    expect(
      resolvePlotPaneTarget({ id: 'plot', values: [40, 55, 60, 48], kind: 'line' }, bars, {
        scriptName: 'RSI Threshold',
        overlay: true,
      }),
    ).toBe('oscillator');

    const close = { id: 'plot', title: 'Close', values: [1, 1.2, 1.1, 1.3], kind: 'line' as const };
    expect(resolvePlotPaneTarget(close, bars, { overlay: false })).toBe('oscillator');
    expect(resolvePlotPaneTarget(close, bars)).toBe('price');
    expect(resolvePlotPaneTarget(close, bars, { overlay: true, scriptName: 'AXIS first plot' })).toBe('price');

    const sma = { id: 'sma', title: 'SMA', values: [1, 1.2, 1.1, 1.3], kind: 'line' as const };
    expect(resolvePlotPaneTarget(sma, bars, { overlay: true, scriptName: 'SMA' })).toBe('price');
    expect(resolvePlotPaneTarget({ ...sma, id: 'SMA' }, bars, { overlay: true })).toBe('price');

    expect(
      resolvePlotPaneTarget({ ...rsiTitle, pane: 'price' }, bars, { overlay: false, scriptName: 'RSI' }),
    ).toBe('price');

    const equity = { id: '__equity', values: [1, 2, 3, 4], kind: 'line' as const };
    expect(resolvePlotPaneTarget(equity, bars, { overlay: false, scriptName: 'RSI' })).toBe('price');
    const vol = { id: 'volume', values: [10, 20, 15, 18], kind: 'histogram' as const };
    expect(resolvePlotPaneTarget(vol, bars, { overlay: false, scriptName: 'RSI' })).toBe('volume');

    const hline = { id: 'ob', values: [70, 70, 70, 70], kind: 'hline' as const };
    expect(resolvePlotPaneTarget(hline, bars, { scriptName: 'RSI', overlay: true })).toBe('oscillator');
    expect(resolvePlotPaneTarget(hline, bars, { overlay: false })).toBe('oscillator');
    expect(resolvePlotPaneTarget(hline, bars)).toBe('price');
    expect(resolvePlotPaneTarget(hline, bars, { overlay: true, scriptName: 'SMA' })).toBe('price');

    const bg = { id: 'bg', values: [1, 1, 1, 1], kind: 'bgcolor' as const };
    const shape = { id: 'sig', values: [1, 0, 1, 0], kind: 'shape' as const };
    const barcolor = { id: 'bc', values: [1, 1, 1, 1], kind: 'barcolor' as const };
    expect(resolvePlotPaneTarget(bg, bars, { scriptName: 'RSI', overlay: false })).toBe('price');
    expect(resolvePlotPaneTarget(shape, bars, { scriptName: 'RSI', overlay: false })).toBe('price');
    expect(resolvePlotPaneTarget(barcolor, bars, { scriptName: 'RSI', overlay: false })).toBe('price');
  });

  test('chart.full keeps overlay and script name and plot title for pane targeting', () => {
    const rsi = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [b(1), b(2)],
      series: { plot: [40, 55] },
      plotMeta: { plot: { kind: 'plot', title: 'RSI' } },
      overlay: true,
      scriptName: 'RSI Threshold',
      times: [1, 2],
      seq: 1,
    });
    expect(rsi.overlay).toBe(true);
    expect(rsi.scriptName).toBe('RSI Threshold');
    const rsiPlot = rsi.plots[0];
    expect(rsiPlot?.id).toBe('plot');
    expect(rsiPlot?.title).toBe('RSI');
    if (!rsiPlot) return;
    expect(
      resolvePlotPaneTarget(rsiPlot, rsi.bars, { scriptName: rsi.scriptName, overlay: rsi.overlay }),
    ).toBe('oscillator');

    const history = applyChartHostMessage(rsi, 'chart.full', { bars: [b(1), b(2), b(3)], seq: 2 });
    expect(history.state.overlay).toBe(true);
    expect(history.state.scriptName).toBe('RSI Threshold');
    expect(history.state.plots.map((p) => p.id)).toEqual(rsi.plots.map((p) => p.id));
    expect(history.state.times).toBeUndefined();

    const sma = applyChartHostMessage(rsi, 'chart.full', {
      bars: [b(1), b(2)],
      series: { sma: [1, 2] },
      seq: 3,
    });
    expect(sma.state.overlay).toBeUndefined();
    expect(sma.state.scriptName).toBeUndefined();
    const smaPlot = sma.state.plots[0];
    if (!smaPlot) return;
    expect(resolvePlotPaneTarget(smaPlot, sma.state.bars, {
      scriptName: sma.state.scriptName,
      overlay: sma.state.overlay,
    })).toBe('price');

    const separate = reduceChartMessage(initialChartState(), 'chart.full', {
      bars: [b(1), b(2)],
      plots: [{ id: 'plot', title: 'Close', values: [1, 2] }],
      overlay: false,
      seq: 4,
    });
    expect(separate.overlay).toBe(false);
    const closePlot = separate.plots[0];
    expect(closePlot?.title).toBe('Close');
    if (!closePlot) return;
    expect(resolvePlotPaneTarget(closePlot, separate.bars, { overlay: separate.overlay })).toBe('oscillator');
  });

  test('RSI hlines paint on the oscillator pane, not the candle price scale', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    const added: Array<{ opts: Record<string, unknown>; paneIndex?: number; data: unknown[] }> = [];
    const priceLines: Array<Record<string, unknown>> = [];
    const chart = {
      addSeries(_type: unknown, opts: Record<string, unknown>, paneIndex?: number) {
        const rec = { opts, paneIndex, data: [] as unknown[] };
        added.push(rec);
        return {
          setData(data: unknown[]) {
            rec.data = data;
          },
          applyOptions() {},
          moveToPane() {},
          getPane() {
            return { paneIndex: () => paneIndex ?? 0 };
          },
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    const candle = {
      createPriceLine(opts: Record<string, unknown>) {
        priceLines.push(opts);
        return opts;
      },
      removePriceLine() {},
    };
    applyPlotOverlays(
      chart as never,
      candle as never,
      new Map(),
      [],
      bars,
      [
        { id: 'plot', title: 'RSI', values: [40, 50, 60, 55], kind: 'line' },
        { id: 'ob', values: [70, 70, 70, 70], kind: 'hline' },
        { id: 'sma', title: 'SMA', values: [1, 1.1, 1.2, 1.15], kind: 'line' },
      ],
      undefined,
      { volumeIndex: null, oscillatorIndex: 1 },
      { overlay: true },
    );
    expect(priceLines).toHaveLength(0);
    expect(added.find((a) => a.opts.title === 'plot')?.paneIndex).toBe(1);
    expect(added.find((a) => a.opts.title === 'ob')?.paneIndex).toBe(1);
    expect(added.find((a) => a.opts.title === 'sma')?.paneIndex).toBe(0);

    const smaLines: Array<Record<string, unknown>> = [];
    const smaAdded: Array<{ opts: Record<string, unknown>; paneIndex?: number }> = [];
    applyPlotOverlays(
      {
        addSeries(_type: unknown, opts: Record<string, unknown>, paneIndex?: number) {
          smaAdded.push({ opts, paneIndex });
          return {
            setData() {},
            applyOptions() {},
            moveToPane() {},
            getPane() {
              return { paneIndex: () => paneIndex ?? 0 };
            },
          };
        },
        removeSeries() {},
        priceScale() {
          return { applyOptions() {} };
        },
      } as never,
      {
        createPriceLine(opts: Record<string, unknown>) {
          smaLines.push(opts);
          return opts;
        },
        removePriceLine() {},
      } as never,
      new Map(),
      [],
      bars,
      [
        { id: 'sma', title: 'SMA', values: [1, 1.1, 1.2, 1.15], kind: 'line' },
        { id: 'level', values: [1.5, 1.5, 1.5, 1.5], kind: 'hline' },
      ],
      undefined,
      { volumeIndex: null, oscillatorIndex: null },
      { overlay: true, scriptName: 'SMA' },
    );
    expect(smaAdded.find((a) => a.opts.title === 'sma')?.paneIndex).toBe(0);
    expect(smaLines).toHaveLength(1);
    expect(smaLines[0]?.price).toBe(1.5);
  });

  test('syncChartSubpanes adds volume then oscillator and applies collapse stretch', () => {
    const stretches: number[] = [];
    const panes: Array<{ setStretchFactor: (n: number) => void }> = [
      {
        setStretchFactor(n: number) {
          stretches[0] = n;
        },
      },
    ];
    const chart = {
      panes() {
        return panes;
      },
      addPane() {
        const idx = panes.length;
        panes.push({
          setStretchFactor(n: number) {
            stretches[idx] = n;
          },
        });
        return panes[idx];
      },
      removePane(index: number) {
        panes.splice(index, 1);
        stretches.splice(index, 1);
      },
    };
    const open = syncChartSubpanes(chart as never, true, true, {
      volume: false,
      oscillator: false,
    });
    expect(open).toEqual({ volumeIndex: 1, oscillatorIndex: 2 });
    expect(panes).toHaveLength(3);
    expect(stretches[0]).toBe(3);
    expect(stretches[1]).toBe(1);
    expect(stretches[2]).toBe(1);
    const collapsed = syncChartSubpanes(chart as never, true, true, {
      volume: true,
      oscillator: false,
    });
    expect(collapsed.volumeIndex).toBe(1);
    expect(stretches[1]).toBe(0.02);
    const onlyOsc = syncChartSubpanes(chart as never, false, true, {
      volume: false,
      oscillator: false,
    });
    expect(onlyOsc).toEqual({ volumeIndex: null, oscillatorIndex: 1 });
    expect(panes).toHaveLength(2);
  });

  test('volumeBarsFromState maps OHLCV and barsHaveVolume detects it', () => {
    const withVol = [
      { ...b(1), volume: 10 },
      { ...b(2), volume: 12 },
      { time: 3, open: 1, high: 2, low: 0.5, close: 1.5 },
    ];
    const noVol = [
      { time: 1, open: 1, high: 2, low: 0.5, close: 1.5 },
      { time: 2, open: 1, high: 2, low: 0.5, close: 1.5 },
    ];
    expect(barsHaveVolume(withVol)).toBe(true);
    expect(barsHaveVolume(noVol)).toBe(false);
    const pts = volumeBarsFromState(withVol);
    expect(pts).toHaveLength(2);
    expect(pts[0]?.value).toBe(10);
    expect(pts[0]?.time).toBe(1);
  });

  test('stub painter exposes volume/oscillator pane attrs and collapse toggles', () => {
    if (typeof document === 'undefined') return;
    const host = document.createElement('div');
    const painter = createChartPainter(host);
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars: [
        { ...b(1), volume: 9 },
        { ...b(2), volume: 8 },
      ],
      plots: [
        { id: 'rsi', values: [40, 50], kind: 'line' },
        { id: 'vol', values: [9, 8], kind: 'histogram' },
      ],
      seq: 1,
    });
    expect(host.getAttribute('data-axis-panes')).toBe('price,volume,oscillator');
    expect(host.getAttribute('data-axis-pane-volume')).toBe('1');
    expect(host.getAttribute('data-axis-pane-oscillator')).toBe('1');
    expect(painter.subpaneState().volume).toBe(true);
    expect(painter.subpaneState().oscillator).toBe(true);
    painter.toggleSubpaneCollapsed('volume');
    expect(host.getAttribute('data-axis-pane-volume-collapsed')).toBe('1');
    painter.setSubpaneCollapsed('volume', false);
    expect(host.getAttribute('data-axis-pane-volume-collapsed')).toBe('0');
    painter.dispose();
  });

  test('drawing overlay keeps stroke, label contrast, and box fill', () => {
    if (typeof document === 'undefined') return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const overlay = createDrawingOverlay(svg, () => ({
      toChartPoint: () => null,
      toPixel: (point) => ({ x: point.time, y: point.price }),
    }));
    overlay.redraw(
      [
        {
          id: 'tl',
          tool: 'trendline',
          points: [
            { time: 10, price: 20 },
            { time: 30, price: 40 },
          ],
        },
      ],
      null,
      [
        { type: 'line', t1: 1, p1: 2, t2: 3, p2: 4, color: '#000000', style: 'dashed' },
        { type: 'box', t1: 5, p1: 6, t2: 15, p2: 16, bgcolor: '#22d3ee', color: '#22d3ee' },
        { type: 'label', t1: 8, p1: 9, text: 'Hi', textcolor: '#111111' },
        {
          type: 'polyline',
          points: [
            { time: 1, price: 1 },
            { time: 2, price: 2 },
            { time: 3, price: 1 },
          ],
        },
        {
          type: 'linefill',
          t1: 0,
          p1: 0,
          t2: 10,
          p2: 0,
          t3: 0,
          p3: 10,
          t4: 10,
          p4: 10,
          color: '#60a5fa',
        },
      ],
    );
    expect(svg.querySelector('.drawing-overlay__line')).not.toBeNull();
    expect(svg.querySelector('.drawing-overlay__hit')).not.toBeNull();
    expect(svg.querySelectorAll('.drawing-overlay__handle').length).toBeGreaterThanOrEqual(2);
    const box = svg.querySelector('.drawing-overlay__box');
    expect(box?.getAttribute('fill')).toBe('rgba(34,211,238,0.18)');
    expect(box?.getAttribute('stroke')?.toLowerCase()).toBe('#22d3ee');
    const label = svg.querySelector('.drawing-overlay__label');
    expect(label?.textContent).toBe('Hi');
    expect(label?.getAttribute('fill')?.toLowerCase()).toBe('#bfbdb6');
    expect(svg.querySelector('.drawing-overlay__label-bg')).not.toBeNull();
    expect(svg.querySelector('.drawing-overlay__fill')?.getAttribute('fill')).toBe('rgba(96,165,250,0.2)');
    const dashed = [...svg.querySelectorAll('.drawing-overlay__engine')].find((el) =>
      el.getAttribute('stroke-dasharray'),
    );
    expect(dashed?.getAttribute('stroke')?.toLowerCase()).toBe('#bfbdb6');
    expect(dashed?.getAttribute('stroke-dasharray')).toBe('5 4');
    const classes = [...svg.children].map((node) => node.getAttribute('class'));
    expect(classes.indexOf('drawing-overlay__box')).toBeLessThan(classes.lastIndexOf('drawing-overlay__line'));
    overlay.dispose();
    expect(svg.childNodes.length).toBe(0);
  });

  test('a later run without strategy clears a previous report; bars-only full does not', () => {
    const withStrategy = applyChartHostMessage(initialChartState(), 'chart.full', {
      bars: [b(1)],
      plots: { close: [1] },
      times: [1],
      seq: 2,
      strategy: {
        trades: [{ id: 'L', kind: 'entry', direction: 'long', price: 1 }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
    });
    expect(withStrategy.state.strategy?.trades).toHaveLength(1);
    const indicator = applyChartHostMessage(withStrategy.state, 'chart.full', {
      bars: [b(1), b(2)],
      plots: { SMA: [1, 2] },
      seq: 3,
    });
    expect(indicator.state.strategy).toBeUndefined();
    expect(indicator.state.plots.map((p) => p.id)).toContain('SMA');
    const history = applyChartHostMessage(withStrategy.state, 'chart.full', {
      bars: [b(1), b(2), b(3)],
      seq: 4,
    });
    expect(history.state.strategy?.trades).toHaveLength(1);
    expect(history.state.plots.map((p) => p.id)).toContain('close');
    expect(history.state.times).toBeUndefined();
  });

  test('normalizePlotLines keeps per-bar colors on line plots', () => {
    const plots = normalizePlotLines(
      undefined,
      { sma: [{ value: 1, color: '#ff0000' }, { value: 2, color: '#00ff00' }] },
      { sma: { kind: 'plot' } },
    );
    expect(plots[0]?.colors).toEqual(['#ff0000', '#00ff00']);
  });

  test('run paint that omits drawings clears engine drawings', () => {
    const first = applyChartHostMessage(initialChartState(), 'chart.full', {
      bars: [b(1)],
      plots: { close: [1] },
      drawings: [{ type: 'line', t1: 1, p1: 1, t2: 2, p2: 2 }],
      seq: 1,
    });
    expect(first.state.engineDrawings).toHaveLength(1);
    const second = applyChartHostMessage(first.state, 'chart.full', {
      bars: [b(1), b(2)],
      plots: { sma: [1, 2] },
      seq: 2,
    });
    expect(second.state.engineDrawings).toHaveLength(0);
    const explicit = applyChartHostMessage(first.state, 'chart.full', {
      bars: [b(1)],
      plots: { sma: [1] },
      drawings: [],
      seq: 3,
    });
    expect(explicit.state.engineDrawings).toHaveLength(0);
  });

  test('toUtcPoints breaks linebr on an internal na', () => {
    const bars = [b(1), b(2), b(3)];
    const bridged = toUtcPoints(bars, { id: 'sma', values: [1, null, 3], kind: 'line' });
    expect(bridged).toEqual([
      { time: 1, value: 1 },
      { time: 3, value: 3 },
    ]);
    const broken = toUtcPoints(bars, {
      id: 'sma',
      values: [1, null, 3],
      kind: 'line',
      breakNa: true,
    });
    expect(broken).toEqual([{ time: 1, value: 1 }, { time: 2 }, { time: 3, value: 3 }]);
    const fromStyle = normalizePlotLines(undefined, { sma: [1, null, 3] }, { sma: { style: 'linebr' } });
    expect(fromStyle[0]?.kind).toBe('line');
    expect(fromStyle[0]?.breakNa).toBe(true);
    expect(toUtcPoints(bars, fromStyle[0]!)).toEqual(broken);
  });

  test('shapeMarkersFromPlots uses the bar color index, offset, and absolute price', () => {
    const bars = [b(1), b(2)];
    const shifted = shapeMarkersFromPlots(bars, [
      {
        id: 'sig',
        values: [null, 1],
        colors: ['#111111', '#22d3ee'],
        kind: 'shape',
      },
    ]);
    expect(shifted).toHaveLength(1);
    expect(shifted[0]?.color).toBe('#22d3ee');
    const offset = shapeMarkersFromPlots(bars, [
      {
        id: 'sig',
        values: [1, 0],
        colors: ['#22d3ee', '#111111'],
        kind: 'shape',
        offset: 1,
      },
    ]);
    expect(offset).toHaveLength(1);
    expect(offset[0]?.time).toBe(2);
    expect(offset[0]?.color).toBe('#22d3ee');
    const absolute = shapeMarkersFromPlots([b(1)], [
      { id: 'sig', values: [5], kind: 'shape', location: 'location.absolute' },
    ]);
    expect(absolute[0]?.position).toBe('atPriceMiddle');
    expect(absolute[0]?.price).toBe(5);
  });

  test('VWAP stays on price and a Volume title uses the volume pane', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    expect(
      resolvePlotPaneTarget(
        { id: 'plot', title: 'VWAP', kind: 'line', values: [1, 1.2, 1.1, 1.3] },
        bars,
        { overlay: true },
      ),
    ).toBe('price');
    expect(
      resolvePlotPaneTarget({ id: 'plot', title: 'Volume', kind: 'histogram', values: [10, 12, 9, 11] }, bars),
    ).toBe('volume');
  });

  test('price-pane hline show_last is a clipped line, not a full price line', () => {
    const bars = [b(1), b(2), b(3), b(4)];
    const added: Array<{ opts: Record<string, unknown>; data: unknown[] }> = [];
    const priceLines: unknown[] = [];
    applyPlotOverlays(
      {
        addSeries(_type: unknown, opts: Record<string, unknown>) {
          const rec = { opts, data: [] as unknown[] };
          added.push(rec);
          return {
            setData(data: unknown[]) {
              rec.data = data;
            },
            applyOptions() {},
          };
        },
        removeSeries() {},
        priceScale() {
          return { applyOptions() {} };
        },
      } as never,
      {
        createPriceLine(opts: unknown) {
          priceLines.push(opts);
          return opts;
        },
        removePriceLine() {},
      } as never,
      new Map(),
      [],
      bars,
      [{ id: 'hl', values: [1, 2, 3, 9], kind: 'hline', showLast: 1 }],
      undefined,
      { volumeIndex: null, oscillatorIndex: null },
      { overlay: true, scriptName: 'SMA' },
    );
    expect(priceLines).toHaveLength(0);
    expect(added[0]?.data).toEqual([{ time: 4, value: 9 }]);
  });

  test('reuse applies the new series color', () => {
    const bars = [b(1), b(2)];
    const added: Array<{ opts: Record<string, unknown> }> = [];
    const bag = new Map();
    const chart = {
      addSeries(_type: unknown, opts: Record<string, unknown>) {
        const rec = { opts: { ...opts } };
        added.push(rec);
        const series = {
          setData() {},
          applyOptions(next: Record<string, unknown>) {
            Object.assign(rec.opts, next);
          },
          moveToPane() {},
        };
        return series;
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    const candle = { createPriceLine() { return {}; }, removePriceLine() {} };
    const paint = (color: string) =>
      applyPlotOverlays(
        chart as never,
        candle as never,
        bag,
        [],
        bars,
        [{ id: 'sma', values: [1, 2], kind: 'line', color }],
      );
    paint('#111111');
    paint('#22d3ee');
    expect(added).toHaveLength(1);
    expect(added[0]?.opts.color).toBe('#22d3ee');
  });

  test('normalizeBars sorts and keeps the last bar at a duplicate time', () => {
    const bars = normalizeBars([
      { time: 2, open: 1, high: 1, low: 1, close: 1 },
      { time: 1, open: 1, high: 1, low: 1, close: 2 },
      { time: 2, open: 1, high: 1, low: 1, close: 9 },
    ]);
    expect(bars.map((bar) => bar.time)).toEqual([1, 2]);
    expect(bars).toHaveLength(2);
    expect(bars[1]?.close).toBe(9);
  });

  test('normalizeBars converts millisecond bar times to seconds', () => {
    const bars = normalizeBars([{ time: 1_700_000_000_000, open: 1, high: 1, low: 1, close: 1 }]);
    expect(bars[0]?.time).toBe(1700000000);
  });

  test('plotTimeAt scans bar times once across plots', () => {
    const n = 2000;
    const bars = Array.from({ length: n }, (_, i) => b(1_700_000_000 + i));
    const times = bars.map((bar) => bar.time);
    let someCalls = 0;
    const orig = bars.some.bind(bars);
    bars.some = ((pred: (value: (typeof bars)[number], index: number, array: typeof bars) => unknown) => {
      someCalls += 1;
      return orig(pred);
    }) as typeof bars.some;
    for (let plot = 0; plot < 5; plot++) {
      for (let i = 0; i < n; i++) plotTimeAt(i, bars, times);
    }
    expect(someCalls).toBeLessThanOrEqual(n);
    expect(someCalls).toBeLessThan(n * n);
    expect(plotTimeAt(3, bars, times)).toBe(1_700_000_003);
  });

  test('a run that omits alerts and window clears those chips', () => {
    const first = applyChartHostMessage(initialChartState(), 'chart.full', {
      bars: [b(1), b(2)],
      plots: { a: [1, 2] },
      alerts: [{}],
      window: { fromBar: 0, toBar: 1 },
      seq: 1,
    });
    expect(first.state.alertsCount).toBe(1);
    expect(first.state.window).toEqual({ fromBar: 0, toBar: 1 });
    const second = applyChartHostMessage(first.state, 'chart.full', {
      bars: [b(1), b(2)],
      plots: { a: [3, 4] },
      seq: 2,
    });
    expect(second.state.alertsCount).toBe(0);
    expect(second.state.window).toBeUndefined();
    const history = applyChartHostMessage(first.state, 'chart.full', {
      bars: [b(1), b(2), b(3)],
      seq: 3,
    });
    expect(history.state.alertsCount).toBe(1);
    expect(history.state.window).toEqual({ fromBar: 0, toBar: 1 });
  });

  test('onChartHostResize does not fit content', () => {
    let fits = 0;
    onChartHostResize({
      timeScale() {
        return {
          fitContent() {
            fits += 1;
          },
        };
      },
    });
    expect(fits).toBe(0);
  });
});
