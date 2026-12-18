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

/**
 * One Lightweight Charts primitive per `fill()` plot.
 * The band is the region between the two edges — not an area flooded to the pane floor,
 * and not a bar body per candle.
 */

import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';

/** Same translucency the old bar-body band used via `colorWithAlpha`. */
export const FILL_BAND_ALPHA = 0.34;

export type FillBandVertex = { time: number; price: number };

export type FillBandSegment = {
  /** Untinted color (per-bar, else the plot color). The painter applies {@link FILL_BAND_ALPHA}. */
  color: string;
  /**
   * Closed rings between the edges. A crossing is two triangles that share `cross`
   * so the fill pinches instead of leaving a hole.
   */
  rings: FillBandVertex[][];
  /** Intersection of the two edges, when they swap order between two bars. */
  cross?: FillBandVertex;
};

export type FillBandSample = {
  index: number;
  time: number;
  /** First edge (`plot.values` / plot1). */
  a: number;
  /** Second edge (`fillLower` / plot2). */
  b: number;
  color: string;
};

function hexChannels(color: string): [number, number, number] | null {
  const hex = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(hex)) {
    return [
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
    ];
  }
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return [
      Number.parseInt(hex[1]! + hex[1], 16),
      Number.parseInt(hex[2]! + hex[2], 16),
      Number.parseInt(hex[3]! + hex[3], 16),
    ];
  }
  return null;
}

/**
 * Hex → rgba at {@link FILL_BAND_ALPHA}. Non-hex colors pass through (already painted).
 * The alpha is static text: esbuild prints the number `0.34` as `.34`.
 */
export function fillBandPaintColor(color: string): string {
  const rgb = hexChannels(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.34)`;
}

/**
 * Strict interior cross. A touch (`d === 0`) stays a quad; opposite signs
 * meet at the interpolated point so the ribbon does not bowtie.
 */
function edgeCross(left: FillBandSample, right: FillBandSample): FillBandVertex | undefined {
  const d0 = left.a - left.b;
  const d1 = right.a - right.b;
  if (!(d0 * d1 < 0)) return undefined;
  const t = d0 / (d0 - d1);
  if (!Number.isFinite(t) || t <= 0 || t >= 1) return undefined;
  const time = left.time + t * (right.time - left.time);
  const price = left.a + t * (right.a - left.a);
  if (!Number.isFinite(time) || !Number.isFinite(price)) return undefined;
  return { time, price };
}

/**
 * Continuous band pieces.
 * A null sample is omitted by the caller (non-finite `a`/`b`); a break in `index`
 * is a gap and does not connect. The span from bar i to i+1 uses bar i's color.
 * Same-color spans with no cross merge into one ring.
 */
export function fillBandSegments(samples: readonly FillBandSample[]): FillBandSegment[] {
  const usable: FillBandSample[] = [];
  for (const sample of samples) {
    if (!Number.isFinite(sample.time) || !Number.isFinite(sample.a) || !Number.isFinite(sample.b)) {
      continue;
    }
    usable.push(sample);
  }
  const out: FillBandSegment[] = [];
  let runColor = '';
  let up: FillBandVertex[] = [];
  let down: FillBandVertex[] = [];

  const flush = (): void => {
    if (up.length >= 2 && down.length >= 2) {
      out.push({ color: runColor, rings: [up.concat([...down].reverse())] });
    }
    up = [];
    down = [];
  };

  for (let i = 0; i < usable.length - 1; i++) {
    const left = usable[i]!;
    const right = usable[i + 1]!;
    if (right.index !== left.index + 1) {
      flush();
      continue;
    }
    const cross = edgeCross(left, right);
    if (cross) {
      flush();
      out.push({
        color: left.color,
        cross,
        rings: [
          [
            { time: left.time, price: left.a },
            cross,
            { time: left.time, price: left.b },
          ],
          [
            cross,
            { time: right.time, price: right.a },
            { time: right.time, price: right.b },
          ],
        ],
      });
      continue;
    }
    if (up.length > 0 && left.color !== runColor) flush();
    if (up.length === 0) {
      runColor = left.color;
      up.push({ time: left.time, price: left.a });
      down.push({ time: left.time, price: left.b });
    }
    up.push({ time: right.time, price: right.a });
    down.push({ time: right.time, price: right.b });
  }
  flush();
  return out;
}

/** One price per time so an anchor line can autoscale without duplicate timestamps. */
export function fillBandAnchorPoints(
  segments: readonly FillBandSegment[],
): Array<{ time: UTCTimestamp; value: number }> {
  const byTime = new Map<number, number>();
  for (const segment of segments) {
    for (const ring of segment.rings) {
      for (const point of ring) {
        const prev = byTime.get(point.time);
        if (prev === undefined || point.price > prev) byTime.set(point.time, point.price);
      }
    }
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
}

type ProjectedRing = Array<{ x: number; y: number }>;

type ProjectedSegment = { color: string; rings: ProjectedRing[] };

class FillBandRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly view: FillBandPaneView) {}

  draw(target: CanvasRenderingTarget2D): void {
    const projected = this.view.projected();
    if (projected.length === 0) return;
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      for (const segment of projected) {
        ctx.beginPath();
        for (const ring of segment.rings) {
          const first = ring[0];
          if (!first) continue;
          ctx.moveTo(first.x * hr, first.y * vr);
          for (let i = 1; i < ring.length; i++) {
            const point = ring[i];
            if (!point) continue;
            ctx.lineTo(point.x * hr, point.y * vr);
          }
          ctx.closePath();
        }
        ctx.fillStyle = fillBandPaintColor(segment.color);
        ctx.fill();
      }
    });
  }
}

class FillBandPaneView implements IPrimitivePaneView {
  private readonly rendererImpl = new FillBandRenderer(this);
  private cache: ProjectedSegment[] = [];

  constructor(private readonly owner: FillBandPrimitive) {}

  zOrder(): 'bottom' {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this.cache.length === 0 ? null : this.rendererImpl;
  }

  projected(): readonly ProjectedSegment[] {
    return this.cache;
  }

  update(): void {
    const chart = this.owner.chart();
    const series = this.owner.series();
    const segments = this.owner.segments();
    if (!this.owner.isVisible() || !chart || !series || segments.length === 0) {
      this.cache = [];
      return;
    }
    let scale: { timeToCoordinate(time: UTCTimestamp): number | null };
    try {
      scale = chart.timeScale();
    } catch {
      this.cache = [];
      return;
    }
    const next: ProjectedSegment[] = [];
    for (const segment of segments) {
      const rings: ProjectedRing[] = [];
      for (const ring of segment.rings) {
        const points: ProjectedRing = [];
        let unmappable = false;
        for (const point of ring) {
          let x: number | null = null;
          let y: number | null = null;
          try {
            x = scale.timeToCoordinate(point.time as UTCTimestamp);
            y = series.priceToCoordinate(point.price);
          } catch {
            x = null;
            y = null;
          }
          if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
            // Dropping one corner would turn a ring into a distorted polygon;
            // skip the whole ring instead.
            unmappable = true;
            break;
          }
          points.push({ x, y });
        }
        if (!unmappable && points.length >= 3) rings.push(points);
      }
      if (rings.length > 0) next.push({ color: segment.color, rings });
    }
    this.cache = next;
  }
}

/**
 * Attached once to a series on the fill's pane. Draws the band in that pane's
 * coordinate space (the series price scale), not a second canvas.
 */
export class FillBandPrimitive implements ISeriesPrimitive {
  private _chart: SeriesAttachedParameter<Time>['chart'] | null = null;
  private _series: SeriesAttachedParameter<Time>['series'] | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _segments: FillBandSegment[] = [];
  private _visible = true;
  private _min = Number.POSITIVE_INFINITY;
  private _max = Number.NEGATIVE_INFINITY;
  private readonly _view = new FillBandPaneView(this);
  private readonly _views: readonly IPrimitivePaneView[] = [this._view];

  attached(param: SeriesAttachedParameter<Time>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
  }

  chart(): SeriesAttachedParameter<Time>['chart'] | null {
    return this._chart;
  }

  series(): SeriesAttachedParameter<Time>['series'] | null {
    return this._series;
  }

  segments(): readonly FillBandSegment[] {
    return this._segments;
  }

  isVisible(): boolean {
    return this._visible;
  }

  setVisible(visible: boolean): void {
    if (this._visible === visible) return;
    this._visible = visible;
    this._requestUpdate?.();
  }

  setSegments(segments: FillBandSegment[]): void {
    this._segments = segments;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const segment of segments) {
      for (const ring of segment.rings) {
        for (const point of ring) {
          if (point.price < min) min = point.price;
          if (point.price > max) max = point.price;
        }
      }
    }
    this._min = min;
    this._max = max;
    this._requestUpdate?.();
  }

  updateAllViews(): void {
    this._view.update();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._views;
  }

  autoscaleInfo(_startTimePoint: Logical, _endTimePoint: Logical): AutoscaleInfo | null {
    if (!this._visible || !Number.isFinite(this._min) || !Number.isFinite(this._max)) return null;
    return { priceRange: { minValue: this._min, maxValue: this._max } };
  }
}
