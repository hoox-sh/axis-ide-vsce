// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { initialChartState, type ChartViewState } from './state';

/**
 * createChart is mocked so painter tests can see pane detach the way LWC
 * removePane does (paneForSource becomes null). Static import of paint.ts
 * would bind the real module first.
 */
type SeriesRec = {
  title: string;
  pane: number;
  data: unknown;
  detached: boolean;
  removed: boolean;
};

type FakeChart = {
  order: string[];
  series: SeriesRec[];
  candleSets: number;
  candleData: Array<Record<string, unknown>>;
  crosshair: number;
  fits: number;
  throwCandle: boolean;
  priceLineCreates: number;
};

const charts: FakeChart[] = [];
let lastMarkers: unknown[] = [];

mock.module('lightweight-charts', () => ({
  ColorType: { Solid: 'solid' },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 },
  LineType: { Simple: 0, WithSteps: 1 },
  LineSeries: { type: 'Line' },
  HistogramSeries: { type: 'Histogram' },
  AreaSeries: { type: 'Area' },
  BarSeries: { type: 'Bar' },
  CandlestickSeries: { type: 'Candlestick' },
  createSeriesMarkers: (_series: unknown, markers: unknown[]) => {
    lastMarkers = markers;
    return {
      setMarkers(next: unknown[]) {
        lastMarkers = next;
      },
    };
  },
  createChart() {
    const order: string[] = [];
    const series: SeriesRec[] = [];
    const fake: FakeChart = {
      order,
      series,
      candleSets: 0,
      candleData: [],
      crosshair: 0,
      fits: 0,
      throwCandle: false,
      priceLineCreates: 0,
    };
    charts.push(fake);
    const panes: Array<{ setStretchFactor(): void }> = [{ setStretchFactor() {} }];
    let candleMade = false;
    const byApi = new Map<object, SeriesRec>();
    return {
      panes: () => panes,
      addPane() {
        panes.push({ setStretchFactor() {} });
      },
      removePane(index: number) {
        order.push('removePane');
        for (const rec of series) {
          if (rec.pane === index) rec.detached = true;
        }
        panes.splice(index, 1);
      },
      addSeries(_type: unknown, opts?: { title?: string }, paneIndex = 0) {
        if (!candleMade) {
          candleMade = true;
          return {
            setData(data: Array<Record<string, unknown>>) {
              fake.candleSets += 1;
              if (fake.throwCandle) throw new Error('duplicate time');
              fake.candleData = data;
            },
            createPriceLine() {
              fake.priceLineCreates += 1;
              return {};
            },
            removePriceLine() {},
          };
        }
        const rec: SeriesRec = {
          title: String(opts?.title ?? ''),
          pane: paneIndex,
          data: [],
          detached: false,
          removed: false,
        };
        series.push(rec);
        const api = {
          setData(data: unknown) {
            if (rec.detached || rec.removed) throw new Error('paneForSource null');
            rec.data = data;
          },
          applyOptions() {},
          getPane() {
            if (rec.detached || rec.removed) throw new Error('paneForSource null');
            return { paneIndex: () => rec.pane };
          },
          moveToPane(index: number) {
            if (rec.detached || rec.removed) throw new Error('paneForSource null');
            rec.pane = index;
          },
        };
        byApi.set(api, rec);
        return api;
      },
      removeSeries(api: object) {
        order.push('removeSeries');
        const rec = byApi.get(api);
        if (rec) rec.removed = true;
      },
      priceScale() {
        return { applyOptions() {} };
      },
      timeScale() {
        return {
          fitContent() {
            fake.fits += 1;
          },
          subscribeVisibleLogicalRangeChange() {},
          unsubscribeVisibleLogicalRangeChange() {},
        };
      },
      subscribeCrosshairMove() {},
      setCrosshairPosition() {
        fake.crosshair += 1;
      },
      remove() {},
    };
  },
}));

let createChartPainter: (host: HTMLElement) => {
  apply(state: ChartViewState): void;
  setPlotVisible(id: string, visible: boolean): void;
  dispose(): void;
};

beforeAll(async () => {
  const paint = await import('./paint');
  createChartPainter = paint.createChartPainter;
});

function host() {
  const attrs = new Map<string, string>();
  const el = {
    querySelector: () => null,
    setAttribute: (key: string, value: string) => attrs.set(key, value),
    getAttribute: (key: string) => attrs.get(key) ?? null,
    style: {},
  };
  return { el: el as unknown as HTMLElement, attrs };
}

const bars = [
  { time: 1, open: 1, high: 2, low: 0.5, close: 1.5 },
  { time: 2, open: 1, high: 2, low: 0.5, close: 1.6 },
];

describe('chart painter audit seams', () => {
  test('RSI then SMA recreates the line on pane 0 after removePane detaches it', () => {
    let observers = 0;
    class ResizeObserver {
      observe() {}
      disconnect() {}
      constructor() {
        observers += 1;
      }
    }
    const previous = globalThis.ResizeObserver;
    globalThis.ResizeObserver = ResizeObserver as unknown as typeof globalThis.ResizeObserver;
    const { el } = host();
    const painter = createChartPainter(el);
    expect(observers).toBe(0);
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars,
      plots: [{ id: 'plot', title: 'RSI', kind: 'line', values: [40, 55] }],
      overlay: true,
      seq: 1,
    });
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars,
      plots: [{ id: 'plot', title: 'SMA', kind: 'line', values: [1, 1.2] }],
      overlay: true,
      scriptName: 'SMA',
      seq: 2,
    });
    const fake = charts[charts.length - 1]!;
    const sma = fake.series.find(
      (rec) =>
        !rec.detached &&
        !rec.removed &&
        Array.isArray(rec.data) &&
        (rec.data as Array<{ value?: number }>).some((point) => point.value === 1.2),
    );
    expect(sma?.pane).toBe(0);
    const removedAt = fake.order.lastIndexOf('removeSeries');
    const paneAt = fake.order.lastIndexOf('removePane');
    expect(removedAt).toBeGreaterThanOrEqual(0);
    expect(removedAt).toBeLessThan(paneAt);
    painter.dispose();
    globalThis.ResizeObserver = previous;
  });

  test('same seq and a new debug bar does not set candle data again', () => {
    const { el } = host();
    const painter = createChartPainter(el);
    const state = {
      ...initialChartState(),
      ready: true,
      bars,
      plots: [] as ChartViewState['plots'],
      seq: 1,
      debugBarIndex: null,
    };
    painter.apply(state);
    const fake = charts[charts.length - 1]!;
    expect(fake.candleSets).toBe(1);
    painter.apply({ ...state, debugBarIndex: 0 });
    expect(fake.candleSets).toBe(1);
    expect(fake.crosshair).toBe(1);
    painter.dispose();
  });

  test('layer toggles hide barcolor, shape markers, and hline price lines', () => {
    const { el } = host();
    const painter = createChartPainter(el);
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars,
      plots: [
        {
          id: 'barcolor',
          kind: 'barcolor',
          values: [1, 1],
          colors: ['#ff0000', '#00ff00'],
        },
        {
          id: 'shape',
          kind: 'shape',
          values: [1, 0],
          color: '#00ff00',
          char: '▲',
        },
        {
          id: 'hline',
          kind: 'hline',
          values: [1.5, 1.5],
          color: '#00ff00',
        },
      ],
      seq: 1,
    });
    const fake = charts[charts.length - 1]!;
    expect(fake.candleData[0]?.color).toBe('#ff0000');
    expect(lastMarkers.length).toBe(1);
    expect(fake.priceLineCreates).toBe(1);

    painter.setPlotVisible('barcolor', false);
    expect(fake.candleData[0]?.color).toBeUndefined();
    expect(lastMarkers.length).toBe(1);
    expect(fake.priceLineCreates).toBe(2);

    painter.setPlotVisible('shape', false);
    expect(lastMarkers.length).toBe(0);
    expect(fake.priceLineCreates).toBe(3);

    painter.setPlotVisible('hline', false);
    expect(fake.priceLineCreates).toBe(3);

    painter.setPlotVisible('barcolor', true);
    expect(fake.candleData[0]?.color).toBe('#ff0000');
    painter.setPlotVisible('shape', true);
    expect(lastMarkers.length).toBe(1);
    painter.setPlotVisible('hline', true);
    expect(fake.priceLineCreates).toBe(4);
    painter.dispose();
  });

  test('a rejected candle setData does not advertise the new bar count', () => {
    const { el, attrs } = host();
    const painter = createChartPainter(el);
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars,
      plots: [],
      seq: 1,
    });
    expect(attrs.get('data-axis-bar-count')).toBe('2');
    const fake = charts[charts.length - 1]!;
    fake.throwCandle = true;
    painter.apply({
      ...initialChartState(),
      ready: true,
      bars: [...bars, { time: 3, open: 1, high: 2, low: 0.5, close: 1.7 }],
      plots: [],
      seq: 2,
    });
    expect(attrs.get('data-axis-bar-count')).toBe('2');
    painter.dispose();
  });
});
