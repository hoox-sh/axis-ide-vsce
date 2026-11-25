// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeAll, describe, expect, mock, test } from 'bun:test';

/**
 * createChart is mocked so the first candlestick options are the ones
 * createChartPainter passes. A static import would bind real lightweight-charts.
 */
const candleOpts: Array<Record<string, unknown>> = [];

mock.module('lightweight-charts', () => ({
  ColorType: { Solid: 'solid' },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 },
  LineType: { Simple: 0, WithSteps: 1 },
  LineSeries: { type: 'Line' },
  HistogramSeries: { type: 'Histogram' },
  AreaSeries: { type: 'Area' },
  BarSeries: { type: 'Bar' },
  CandlestickSeries: { type: 'Candlestick' },
  createSeriesMarkers: () => ({ setMarkers() {} }),
  createChart() {
    let first = true;
    return {
      panes: () => [],
      addPane() {},
      removePane() {},
      addSeries(_type: unknown, opts?: Record<string, unknown>) {
        if (first) {
          first = false;
          candleOpts.push({ ...(opts ?? {}) });
          return {
            setData() {},
            createPriceLine() {
              return {};
            },
            removePriceLine() {},
          };
        }
        return {
          setData() {},
          applyOptions() {},
          getPane() {
            return { paneIndex: () => 0 };
          },
          moveToPane() {},
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
      timeScale() {
        return {
          fitContent() {},
          subscribeVisibleLogicalRangeChange() {},
          unsubscribeVisibleLogicalRangeChange() {},
        };
      },
      subscribeCrosshairMove() {},
      setCrosshairPosition() {},
      remove() {},
    };
  },
}));

let createChartPainter: (host: HTMLElement) => { dispose(): void };
let volumeBarsFromState: (
  bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume?: number }>,
) => Array<{ color: string }>;

beforeAll(async () => {
  const paint = await import('./paint');
  createChartPainter = paint.createChartPainter;
  volumeBarsFromState = paint.volumeBarsFromState;
});

function host(): HTMLElement {
  const attrs = new Map<string, string>();
  return {
    querySelector: () => null,
    setAttribute: (key: string, value: string) => attrs.set(key, value),
    getAttribute: (key: string) => attrs.get(key) ?? null,
    style: {},
  } as unknown as HTMLElement;
}

describe('classic price bars', () => {
  test('default candle colors are the Classic pack, not HOOX lime', () => {
    const painter = createChartPainter(host());
    painter.dispose();
    const opts = candleOpts.at(-1);
    expect(opts?.upColor).toBe('#2f9e90');
    expect(opts?.upColor).not.toBe('#aad94c');
    expect(opts?.downColor).toBe('#e0706c');
    expect(opts?.borderUpColor).toBe('#2f9e90');
    expect(opts?.borderDownColor).toBe('#e0706c');
    expect(opts?.wickUpColor).toBe('#288c80');
    expect(opts?.wickDownColor).toBe('#c8625e');
    expect(opts?.wickUpColor).not.toBe(opts?.upColor);
  });

  test('volume up and down use Classic alpha tokens', () => {
    const pts = volumeBarsFromState([
      { time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
      { time: 2, open: 2, high: 2, low: 0.5, close: 1, volume: 8 },
    ]);
    expect(pts[0]?.color).toBe('rgba(47, 158, 144, 0.40)');
    expect(pts[1]?.color).toBe('rgba(224, 112, 108, 0.40)');
    expect(pts[0]?.color).not.toContain('170,217,76');
  });
});
