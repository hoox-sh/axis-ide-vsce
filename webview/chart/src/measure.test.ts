// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { createDrawingOverlay } from './drawings';
import {
  formatMeasureDuration,
  formatMeasureLabel,
  measureMetrics,
} from './measure';

const BARS = [
  { time: 100, open: 1, high: 2, low: 0.5, close: 1.5 },
  { time: 200, open: 1, high: 2, low: 0.5, close: 1.6 },
  { time: 300, open: 1, high: 2, low: 0.5, close: 1.7 },
  { time: 400, open: 1, high: 2, low: 0.5, close: 1.8 },
];

describe('chart measure metrics', () => {
  test('signed price/percent delta, absolute duration, and touched bars', () => {
    const m = measureMetrics({ time: 100, price: 100 }, { time: 400, price: 110 }, BARS);
    expect(m.priceDelta).toBe(10);
    expect(m.percentDelta).toBeCloseTo(10, 6);
    expect(m.seconds).toBe(300);
    expect(m.bars).toBe(4);

    const down = measureMetrics({ time: 400, price: 100 }, { time: 200, price: 95 }, BARS);
    expect(down.priceDelta).toBe(-5);
    expect(down.percentDelta).toBeCloseTo(-5, 6);
    expect(down.seconds).toBe(200);
    expect(down.bars).toBe(3);
  });

  test('zero start price does not divide by zero', () => {
    const m = measureMetrics({ time: 0, price: 0 }, { time: 1, price: 5 }, []);
    expect(m.priceDelta).toBe(5);
    expect(m.percentDelta).toBe(0);
    expect(m.bars).toBe(0);
  });

  test('formats duration and label', () => {
    expect(formatMeasureDuration(0)).toBe('0s');
    expect(formatMeasureDuration(59)).toBe('59s');
    expect(formatMeasureDuration(120)).toBe('2m');
    expect(formatMeasureDuration(3600)).toBe('1h');
    expect(formatMeasureDuration(5400)).toBe('1h 30m');
    expect(formatMeasureDuration(86400)).toBe('1d');
    expect(formatMeasureDuration(90000)).toBe('1d 1h');
    expect(formatMeasureDuration(Number.NaN)).toBe('0s');

    const label = formatMeasureLabel({
      priceDelta: 1.25,
      percentDelta: 2.5,
      seconds: 7200,
      bars: 5,
    });
    expect(label).toBe('+1.2500 (+2.50%) · 2h · 5 bars');
    expect(
      formatMeasureLabel({ priceDelta: -2, percentDelta: -1, seconds: 30, bars: 1 }),
    ).toBe('-2.0000 (-1.00%) · 30s · 1 bar');
  });

  test('overlay paints user drawing color and width', () => {
    class El {
      attrs = new Map<string, string>();
      children: El[] = [];
      textContent = '';
      style: Record<string, string> = {};
      clientWidth = 800;
      clientHeight = 600;
      get firstChild(): El | null {
        return this.children[0] ?? null;
      }
      appendChild(child: El): void {
        this.children.push(child);
      }
      removeChild(child: El): void {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
      }
      setAttribute(k: string, v: string): void {
        this.attrs.set(k, v);
      }
      getAttribute(k: string): string | null {
        return this.attrs.get(k) ?? null;
      }
    }
    const g = globalThis as { document?: { createElementNS(ns: string, name: string): El } };
    const prev = g.document;
    g.document = {
      createElementNS(_ns: string, name: string) {
        return new El();
      },
    };
    try {
      const svg = new El();
      const overlay = createDrawingOverlay(svg as unknown as SVGSVGElement, () => ({
        toChartPoint: () => null,
        toPixel: (point) => ({ x: point.time, y: point.price }),
      }));
      overlay.redraw([
        {
          id: 'd1',
          tool: 'trendline',
          points: [
            { time: 10, price: 20 },
            { time: 100, price: 80 },
          ],
          color: '#ff0000',
          width: 3,
        },
      ]);
      const line = svg.children.find(
        (c) => c.getAttribute('class') === 'drawing-overlay__line',
      );
      expect(line?.getAttribute('stroke')).toBe('#ff0000');
      expect(line?.getAttribute('stroke-width')).toBe('3');
      overlay.dispose();
    } finally {
      if (prev === undefined) delete g.document;
      else g.document = prev;
    }
  });

  test('overlay paints the measure box, line, handles, and label', () => {
    class El {
      attrs = new Map<string, string>();
      children: El[] = [];
      textContent = '';
      style: Record<string, string> = {};
      clientWidth = 800;
      clientHeight = 600;
      get firstChild(): El | null {
        return this.children[0] ?? null;
      }
      appendChild(child: El): void {
        this.children.push(child);
      }
      removeChild(child: El): void {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
      }
      setAttribute(k: string, v: string): void {
        this.attrs.set(k, v);
      }
      getAttribute(k: string): string | null {
        return this.attrs.get(k) ?? null;
      }
    }
    const g = globalThis as { document?: { createElementNS(ns: string, name: string): El } };
    const prev = g.document;
    g.document = {
      createElementNS(_ns: string, name: string) {
        return new El();
      },
    };
    try {
      const svg = new El();
      const overlay = createDrawingOverlay(svg as unknown as SVGSVGElement, () => ({
        toChartPoint: () => null,
        toPixel: (point) => ({ x: point.time, y: point.price }),
      }));
      overlay.redraw([], null, [], {
        start: { time: 100, price: 100 },
        end: { time: 400, price: 110 },
        bars: BARS,
      });
      const classes = svg.children.map((c) => c.getAttribute('class'));
      expect(classes).toContain('drawing-overlay__measure-box');
      expect(classes).toContain('drawing-overlay__measure-line');
      expect(classes).toContain('drawing-overlay__measure-label-bg');
      expect(classes).toContain('drawing-overlay__measure-label');
      const label = svg.children.find(
        (c) => c.getAttribute('class') === 'drawing-overlay__measure-label',
      );
      expect(label?.textContent).toBe('+10.0000 (+10.00%) · 5m · 4 bars');
      overlay.dispose();
    } finally {
      if (prev === undefined) delete g.document;
      else g.document = prev;
    }
  });
});
