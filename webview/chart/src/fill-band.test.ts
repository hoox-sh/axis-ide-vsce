// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { AreaSeries, BarSeries } from 'lightweight-charts';
import { createDrawingOverlay, linefillPathD } from './drawings';
import { FILL_BAND_ALPHA, fillBandPaintColor } from './fill-band';
import { applyPlotOverlays, toFillBandPoints } from './paint';
import type { ChartBar, ChartPlotLine } from './state';

function bar(time: number): ChartBar {
  return { time, open: 1, high: 1, low: 1, close: 1 };
}

describe('fill band geometry', () => {
  test('a cross is included, a null is a gap, and each span keeps its bar color', () => {
    const bars = [bar(0), bar(10), bar(20), bar(30), bar(40)];
    const plot: ChartPlotLine = {
      id: 'cloud',
      kind: 'fill',
      values: [0, 10, 8, 4, 6],
      fillLower: [10, 0, null, 1, 2],
      color: '#22d3ee',
      colors: ['#ff0000', '#00ff00', '#0000ff', '#112233', '#445566'],
    };
    const segments = toFillBandPoints(bars, plot);
    const crossing = segments.find((segment) => segment.cross);
    const tail = segments.find((segment) => !segment.cross);

    expect(segments).toHaveLength(2);
    expect(crossing?.color).toBe('#ff0000');
    expect(crossing?.cross?.time).toBeCloseTo(5);
    expect(crossing?.cross?.price).toBeCloseTo(5);
    const crossHit = crossing?.rings.some((ring) =>
      ring.some((point) => Math.abs(point.time - 5) < 1e-9 && Math.abs(point.price - 5) < 1e-9),
    );
    expect(crossHit).toBe(true);

    expect(tail?.color).toBe('#112233');
    const tailTimes = tail?.rings.flatMap((ring) => ring.map((point) => point.time)) ?? [];
    expect(tailTimes).toContain(30);
    expect(tailTimes).toContain(40);
    expect(tailTimes.some((time) => time <= 10)).toBe(false);

    for (const segment of segments) {
      const times = segment.rings.flatMap((ring) => ring.map((point) => point.time));
      const bridgesGap = times.some((time) => time <= 10) && times.some((time) => time >= 30);
      expect(bridgesGap).toBe(false);
    }

    const shifted = toFillBandPoints(bars, { ...plot, colors: undefined, offset: 1, showLast: undefined });
    const shiftedTimes = shifted.flatMap((segment) => segment.rings.flatMap((ring) => ring.map((point) => point.time)));
    expect(shiftedTimes).not.toContain(0);

    const tailOnly = toFillBandPoints(bars, {
      ...plot,
      colors: undefined,
      offset: undefined,
      showLast: 2,
    });
    const kept = tailOnly.flatMap((segment) => segment.rings.flatMap((ring) => ring.map((point) => point.time)));
    expect(kept.every((time) => time >= 30)).toBe(true);
    expect(kept).toContain(30);
    expect(kept).toContain(40);
  });
});

describe('fill band paint', () => {
  test('one fill attaches one primitive and does not add area or bar series', () => {
    const bars = [bar(1), bar(2), bar(3)];
    const plot: ChartPlotLine = {
      id: 'cloud',
      kind: 'fill',
      values: [0, 10, 8],
      fillLower: [10, 0, 2],
      color: '#22d3ee',
      colors: ['#ff0000', '#00ff00', '#112233'],
    };
    let area = 0;
    let barSeries = 0;
    let other = 0;
    const attached: unknown[] = [];
    const candle = {
      attachPrimitive(primitive: unknown) {
        attached.push(primitive);
      },
      detachPrimitive() {},
      createPriceLine() {
        return {};
      },
      removePriceLine() {},
    };
    const chart = {
      addSeries(type: unknown, opts: { title?: string } = {}, paneIndex = 0) {
        if (type === AreaSeries) area += 1;
        else if (type === BarSeries) barSeries += 1;
        else other += 1;
        return {
          setData() {},
          applyOptions() {},
          moveToPane() {},
          getPane() {
            return { paneIndex: () => paneIndex };
          },
          attachPrimitive(primitive: unknown) {
            attached.push(primitive);
          },
          detachPrimitive() {},
          title: opts.title,
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    const bag = new Map();
    applyPlotOverlays(chart as never, candle as never, bag, [], bars, [plot]);
    applyPlotOverlays(chart as never, candle as never, bag, [], bars, [plot]);

    expect(area).toBe(0);
    expect(barSeries).toBe(0);
    expect(other).toBe(0);
    expect(attached).toHaveLength(1);
    const primitive = attached[0] as { segments(): Array<{ cross?: { time: number; price: number }; color: string }> };
    const crossing = primitive.segments().find((segment) => segment.cross);
    expect(crossing?.color).toBe('#ff0000');
    expect(crossing?.cross?.time).toBeCloseTo(1.5);
    expect(crossing?.cross?.price).toBeCloseTo(5);
    expect(fillBandPaintColor('#22d3ee')).toBe('rgba(34,211,238,0.34)');
    expect(FILL_BAND_ALPHA).toBeCloseTo(0.34);
    expect(String(FILL_BAND_ALPHA)).toBe('0.34');

    applyPlotOverlays(chart as never, candle as never, bag, [], bars, []);
    expect(attached).toHaveLength(1);
  });

  test('an oscillator fill attaches on that pane, still not as area or bar', () => {
    const bars = [bar(1), bar(2)];
    let area = 0;
    let barSeries = 0;
    let added = 0;
    const candleAttaches: unknown[] = [];
    const paneAttaches: number[] = [];
    const candle = {
      attachPrimitive(primitive: unknown) {
        candleAttaches.push(primitive);
      },
      detachPrimitive() {},
      createPriceLine() {
        return {};
      },
      removePriceLine() {},
    };
    const chart = {
      addSeries(type: unknown, _opts: unknown, paneIndex = 0) {
        added += 1;
        if (type === AreaSeries) area += 1;
        else if (type === BarSeries) barSeries += 1;
        return {
          setData() {},
          applyOptions() {},
          moveToPane(index: number) {
            paneIndex = index;
          },
          getPane() {
            return { paneIndex: () => paneIndex };
          },
          attachPrimitive() {
            paneAttaches.push(paneIndex);
          },
          detachPrimitive() {},
        };
      },
      removeSeries() {},
      priceScale() {
        return { applyOptions() {} };
      },
    };
    applyPlotOverlays(
      chart as never,
      candle as never,
      new Map(),
      [],
      bars,
      [
        { id: 'rsi', values: [30, 70], kind: 'line', pane: 'oscillator' },
        {
          id: 'cloud',
          values: [20, 40],
          fillLower: [10, 15],
          kind: 'fill',
          pane: 'oscillator',
          color: '#22d3ee',
        },
      ],
      undefined,
      { volumeIndex: null, oscillatorIndex: 1 },
    );
    expect(area).toBe(0);
    expect(barSeries).toBe(0);
    expect(added).toBe(1);
    expect(candleAttaches).toHaveLength(0);
    expect(paneAttaches).toEqual([1]);
  });
});

/** Enough of an SVG node for the overlay when the test runner has no DOM. */
class SvgStub {
  readonly children: SvgStub[] = [];
  constructor(readonly name: string) {}
  private attrs = new Map<string, string>();
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  appendChild(child: SvgStub): SvgStub {
    this.children.push(child);
    return child;
  }
  removeChild(child: SvgStub): SvgStub {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    return child;
  }
  get firstChild(): SvgStub | null {
    return this.children[0] ?? null;
  }
  get childNodes(): SvgStub[] {
    return this.children;
  }
  querySelector(selector: string): SvgStub | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string): SvgStub[] {
    const out: SvgStub[] = [];
    const visit = (node: SvgStub): void => {
      if (node.matches(selector)) out.push(node);
      for (const child of node.children) visit(child);
    };
    for (const child of this.children) visit(child);
    return out;
  }
  private matches(selector: string): boolean {
    if (selector.startsWith('path.')) {
      return this.name === 'path' && this.getAttribute('class') === selector.slice('path.'.length);
    }
    return this.name === selector;
  }
}

function svgRoot(): SvgStub {
  if (typeof document === 'undefined') {
    const g = globalThis as { document?: { createElementNS(ns: string, name: string): SvgStub } };
    g.document = {
      createElementNS(_ns: string, name: string) {
        return new SvgStub(name);
      },
    };
  }
  return document.createElementNS('http://www.w3.org/2000/svg', 'svg') as unknown as SvgStub;
}

describe('linefill path', () => {
  test('three quads are one path string with three subpaths and one path node', () => {
    const quads = [
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      [
        { x: 20, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 10 },
        { x: 20, y: 10 },
      ],
      [
        { x: 40, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 10 },
        { x: 40, y: 10 },
      ],
    ];
    const d = linefillPathD(quads);
    expect(d.match(/M /g)?.length).toBe(3);
    expect(d.split(' Z').length - 1).toBe(3);
    expect(d.startsWith('M 0 0 L 10 0 L 10 10 L 0 10 Z')).toBe(true);

    const svg = svgRoot();
    const overlay = createDrawingOverlay(svg as unknown as SVGSVGElement, () => ({
      toChartPoint: () => null,
      toPixel: (point) => ({ x: point.time, y: point.price }),
    }));
    const quad = (x: number, color = '#60a5fa') => ({
      type: 'linefill',
      t1: x,
      p1: 0,
      t2: x + 10,
      p2: 0,
      t3: x,
      p3: 10,
      t4: x + 10,
      p4: 10,
      color,
    });
    overlay.redraw([], null, [quad(0), quad(20), quad(40)]);
    const paths = svg.querySelectorAll('path.drawing-overlay__fill');
    expect(paths.length).toBe(1);
    expect(svg.querySelectorAll('polygon').length).toBe(0);
    expect(paths[0]?.getAttribute('d')?.match(/M /g)?.length).toBe(3);
    expect(paths[0]?.getAttribute('fill')).toBe('rgba(96,165,250,0.2)');
    expect(paths[0]?.getAttribute('stroke-width')).toBe('1');
    expect(paths[0]?.getAttribute('aria-hidden')).toBe('true');
    overlay.dispose();
  });
});
