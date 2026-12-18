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
 * User drawing chrome — SVG overlay.
 * Tools: trendline / ray / rect (two clicks), hline / vline (one click).
 */

import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { formatMeasureLabel, measureMetrics, type MeasureOverlayState } from './measure';
import { USER_DRAWING_ARITY, USER_DRAWING_TOOLS, type EngineDrawing, type UserDrawing } from './state';

export type DrawingTool = UserDrawing['tool'];
/** Re-export of the single source of truth (`state.ts`); kept for existing importers. */
export const DRAWING_TOOLS: readonly DrawingTool[] = USER_DRAWING_TOOLS;
/** Two-click tools = tools whose arity is 2 (list + arity live in `state.ts`). */
const TWO_CLICK: ReadonlySet<string> = new Set(
  USER_DRAWING_TOOLS.filter((tool) => USER_DRAWING_ARITY[tool] === 2),
);

export interface ChartPoint {
  time: number;
  price: number;
}

export interface DrawingOverlay {
  redraw(
    drawings: UserDrawing[],
    draft?: ChartPoint | null,
    engine?: EngineDrawing[],
    measure?: MeasureOverlayState | null,
  ): void;
  dispose(): void;
}

export interface CoordAdapter {
  /** Pixel (relative to overlay) → chart time/price; null when unmapped. */
  toChartPoint(x: number, y: number): ChartPoint | null;
  /** Chart time/price → pixel; null when off-scale. */
  toPixel(point: ChartPoint): { x: number; y: number } | null;
  /** Price → y pixel (axis-only mapping). Optional; overlay falls back to toPixel. */
  priceToY?(price: number): number | null;
  /** Time → x pixel. Optional; overlay falls back to toPixel. */
  timeToX?(time: number): number | null;
}

/** Build coord adapter from LWC chart + series (stub returns nulls). */
export function createLwcCoordAdapter(
  chart: IChartApi | null,
  series: ISeriesApi<'Candlestick'> | null,
): CoordAdapter {
  return {
    toChartPoint(x: number, y: number): ChartPoint | null {
      if (!chart || !series) return null;
      try {
        const rawTime = chart.timeScale().coordinateToTime(x);
        const price = series.coordinateToPrice(y);
        if (rawTime === null || price === null) return null;
        const time =
          typeof rawTime === 'number'
            ? rawTime
            : typeof rawTime === 'object' && rawTime && 'timestamp' in rawTime
              ? Number((rawTime as { timestamp: number }).timestamp)
              : Number(rawTime);
        if (!Number.isFinite(time) || !Number.isFinite(price)) return null;
        return { time, price };
      } catch {
        return null;
      }
    },
    priceToY(price: number): number | null {
      if (!series) return null;
      try {
        const y = series.priceToCoordinate(price);
        if (y === null) return null;
        const n = Number(y);
        return Number.isFinite(n) ? Number(y) : null;
      } catch {
        return null;
      }
    },
    timeToX(time: number): number | null {
      if (!chart) return null;
      try {
        const x = chart.timeScale().timeToCoordinate(time as UTCTimestamp);
        if (x === null) return null;
        const n = Number(x);
        return Number.isFinite(n) ? Number(x) : null;
      } catch {
        return null;
      }
    },
    toPixel(point: ChartPoint): { x: number; y: number } | null {
      if (!chart || !series) return null;
      try {
        const x = chart.timeScale().timeToCoordinate(point.time as UTCTimestamp);
        const y = series.priceToCoordinate(point.price);
        if (x === null || y === null) return null;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        return { x, y };
      } catch {
        return null;
      }
    },
  };
}

function clearSvg(svg: SVGSVGElement): void {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
}

function channelHex(color: string): [number, number, number] | null {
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
      Number.parseInt(hex[1] + hex[1], 16),
      Number.parseInt(hex[2] + hex[2], 16),
      Number.parseInt(hex[3] + hex[3], 16),
    ];
  }
  return null;
}

function luma(color: string): number | null {
  const rgb = channelHex(color);
  if (!rgb) return null;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

/** Opaque hex becomes rgba so boxes and fills don't paint out the candles. */
function translucent(color: string | undefined, alpha: number): string | null {
  if (!color) return null;
  const trimmed = color.trim();
  if (/^(rgba?|hsla?)\(/i.test(trimmed)) return trimmed;
  const rgb = channelHex(trimmed);
  if (!rgb) return trimmed;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

/** Near-black strokes disappear on the void chart. */
function readableStroke(color: string | undefined, fallback: string): string | undefined {
  if (!color) return undefined;
  const y = luma(color);
  if (y === null) return color;
  return y < 0.22 ? fallback : color;
}

function labelInk(text: string | undefined, bg: string | undefined): string {
  const bgLuma = bg ? luma(bg) : 0.07;
  const lightBg = (bgLuma ?? 0.07) >= 0.55;
  const fallback = lightBg ? '#12141a' : '#bfbdb6';
  if (!text) return fallback;
  const y = luma(text);
  if (y === null) return text;
  if (!lightBg && y < 0.45) return fallback;
  if (lightBg && y > 0.62) return fallback;
  return text;
}

function dashArray(style?: string): string | undefined {
  const raw = String(style ?? '').toLowerCase();
  if (!raw) return undefined;
  if (raw.includes('dot')) return '1 3';
  if (raw.includes('dash')) return '5 4';
  return undefined;
}

/** Set an inline style when the element supports it (test stubs may not). */
function setInlineStyle(el: Element, prop: string, value: string): void {
  const style = (el as unknown as { style?: Record<string, string> }).style;
  if (style) style[prop] = value;
}

function appendLine(
  svg: SVGSVGElement,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  className: string,
  color?: string,
  width?: number,
  dash?: string,
  honorColor = false,
): void {
  const hit = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  hit.setAttribute('x1', String(x1));
  hit.setAttribute('y1', String(y1));
  hit.setAttribute('x2', String(x2));
  hit.setAttribute('y2', String(y2));
  hit.setAttribute('class', 'drawing-overlay__hit');
  svg.appendChild(hit);
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', String(x1));
  line.setAttribute('y1', String(y1));
  line.setAttribute('x2', String(x2));
  line.setAttribute('y2', String(y2));
  line.setAttribute('class', className);
  const stroke = honorColor ? color : readableStroke(color, '#bfbdb6');
  if (stroke) {
    line.setAttribute('stroke', stroke);
    // Presentation attributes lose to the stylesheet's class rules; inline
    // styles preserve per-drawing engine colors and widths.
    setInlineStyle(line, 'stroke', stroke);
  }
  if (width && width > 0) {
    const w = String(Math.min(4, Math.max(1, width)));
    line.setAttribute('stroke-width', w);
    setInlineStyle(line, 'strokeWidth', w);
  }
  if (dash) {
    line.setAttribute('stroke-dasharray', dash);
    setInlineStyle(line, 'strokeDasharray', dash);
  }
  svg.appendChild(line);
}

function appendHandle(svg: SVGSVGElement, x: number, y: number): void {
  const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  handle.setAttribute('cx', String(x));
  handle.setAttribute('cy', String(y));
  handle.setAttribute('r', '3.5');
  handle.setAttribute('class', 'drawing-overlay__handle');
  svg.appendChild(handle);
}

function chartTime(raw: number | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return raw > 1e11 ? Math.round(raw / 1000) : raw;
}

function paintEngineDrawing(
  svg: SVGSVGElement,
  d: EngineDrawing,
  coords: CoordAdapter,
): void {
  const type = d.type;
  if (type === 'table') return;
  if (type === 'arrow') {
    if (d.points && d.points.length >= 2) {
      const pts = d.points
        .map((point) => {
          const time = chartTime(point.time);
          if (time === null || !Number.isFinite(point.price)) return null;
          return coords.toPixel({ time, price: point.price });
        })
        .filter((point): point is { x: number; y: number } => point !== null);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (!a || !b) continue;
        appendLine(svg, a.x, a.y, b.x, b.y, 'drawing-overlay__engine', d.color, d.width, dashArray(d.style));
        if (i === pts.length - 2) {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy);
          if (len >= 1e-3) {
            const ux = dx / len;
            const uy = dy / len;
            const head = Math.min(14, Math.max(8, len * 0.25));
            const spread = Math.PI / 7;
            for (const sign of [1, -1]) {
              const ang = Math.atan2(uy, ux) + Math.PI + sign * spread;
              appendLine(
                svg,
                b.x,
                b.y,
                b.x + Math.cos(ang) * head,
                b.y + Math.sin(ang) * head,
                'drawing-overlay__engine',
                d.color,
                d.width,
                dashArray(d.style),
              );
            }
          }
        }
      }
      return;
    }
    const p1 = { time: d.t1, price: d.p1 };
    const p2 = { time: d.t2, price: d.p2 };
    if (p1.time === undefined || p1.price === undefined || p2.time === undefined || p2.price === undefined) {
      // No usable endpoints or points — nothing to paint.
    } else {
      const a = coords.toPixel({ time: chartTime(p1.time) ?? p1.time, price: p1.price });
      const b = coords.toPixel({ time: chartTime(p2.time) ?? p2.time, price: p2.price });
      if (a && b) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len >= 1e-3) {
          appendLine(svg, a.x, a.y, b.x, b.y, 'drawing-overlay__engine', d.color, d.width, dashArray(d.style));
          const ux = dx / len;
          const uy = dy / len;
          const head = Math.min(14, Math.max(8, len * 0.25));
          const spread = Math.PI / 7;
          for (const sign of [1, -1]) {
            const ang = Math.atan2(uy, ux) + Math.PI + sign * spread;
            appendLine(svg, b.x, b.y, b.x + Math.cos(ang) * head, b.y + Math.sin(ang) * head, 'drawing-overlay__engine', d.color, d.width, dashArray(d.style));
          }
          return;
        }
      }
      return;
    }
  }
  if (type === 'ellipse' || type === 'circle') {
    if (d.t1 !== undefined && d.p1 !== undefined && d.t2 !== undefined && d.p2 !== undefined) {
      const a = coords.toPixel({ time: chartTime(d.t1) ?? d.t1, price: d.p1 });
      const b = coords.toPixel({ time: chartTime(d.t2) ?? d.t2, price: d.p2 });
      if (!a || !b) return;
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      el.setAttribute('cx', String((a.x + b.x) / 2));
      el.setAttribute('cy', String((a.y + b.y) / 2));
      el.setAttribute('rx', String(Math.abs(b.x - a.x) / 2));
      el.setAttribute('ry', String(Math.abs(b.y - a.y) / 2));
      el.setAttribute('class', 'drawing-overlay__user-ellipse');
      const stroke = readableStroke(d.color, '#6ee7f5');
      if (stroke) {
        el.setAttribute('stroke', stroke);
        setInlineStyle(el, 'stroke', stroke);
      }
      if (d.width) {
        const w = String(Math.min(4, Math.max(1, d.width)));
        el.setAttribute('stroke-width', w);
        setInlineStyle(el, 'strokeWidth', w);
      }
      if (d.bgcolor) {
        const fill = translucent(d.bgcolor, 0.18);
        if (fill) {
          el.setAttribute('fill', fill);
          setInlineStyle(el, 'fill', fill);
        }
      }
      svg.appendChild(el);
      return;
    }
    return;
  }
  if (type === 'hline' && d.p1 !== undefined) {
    const y = coords.priceToY?.(d.p1) ?? coords.toPixel({ time: 0, price: d.p1 })?.y ?? null;
    if (y === null || y === undefined) return;
    appendLine(svg, 0, y, 10000, y, 'drawing-overlay__engine', d.color, d.width, dashArray(d.style));
    return;
  }
  if (type === 'vline' && d.t1 !== undefined) {
    const x = coords.timeToX?.(chartTime(d.t1) ?? d.t1) ?? null;
    if (x === null) return;
    appendLine(svg, x, 0, x, 10000, 'drawing-overlay__engine', d.color, d.width, dashArray(d.style));
    return;
  }
  if (type === 'line' || type === 'polyline') {
    const pts =
      d.points && d.points.length >= 2
        ? d.points
        : d.t1 !== undefined && d.p1 !== undefined && d.t2 !== undefined && d.p2 !== undefined
          ? [
              { time: d.t1, price: d.p1 },
              { time: d.t2, price: d.p2 },
            ]
          : [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = coords.toPixel({ time: chartTime(pts[i].time) ?? pts[i].time, price: pts[i].price });
      const b = coords.toPixel({
        time: chartTime(pts[i + 1].time) ?? pts[i + 1].time,
        price: pts[i + 1].price,
      });
      if (!a || !b) continue;
      appendLine(
        svg,
        a.x,
        a.y,
        b.x,
        b.y,
        'drawing-overlay__engine',
        d.color,
        d.width,
        dashArray(d.style),
      );
      if (type === 'line') {
        appendHandle(svg, a.x, a.y);
        appendHandle(svg, b.x, b.y);
      }
    }
    return;
  }
  if (type === 'box' && d.t1 !== undefined && d.p1 !== undefined && d.t2 !== undefined && d.p2 !== undefined) {
    const a = coords.toPixel({ time: chartTime(d.t1) ?? d.t1, price: d.p1 });
    const b = coords.toPixel({ time: chartTime(d.t2) ?? d.t2, price: d.p2 });
    if (!a || !b) return;
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(Math.min(a.x, b.x)));
    rect.setAttribute('y', String(Math.min(a.y, b.y)));
    rect.setAttribute('width', String(Math.max(1, Math.abs(b.x - a.x))));
    rect.setAttribute('height', String(Math.max(1, Math.abs(b.y - a.y))));
    rect.setAttribute('class', 'drawing-overlay__box');
    const fill = translucent(d.bgcolor, 0.18);
    if (fill) {
      rect.setAttribute('fill', fill);
      setInlineStyle(rect, 'fill', fill);
    }
    const stroke = readableStroke(d.color, '#39bae6');
    if (stroke) {
      rect.setAttribute('stroke', stroke);
      setInlineStyle(rect, 'stroke', stroke);
    }
    rect.setAttribute('stroke-width', '1.25');
    setInlineStyle(rect, 'strokeWidth', '1.25');
    svg.appendChild(rect);
    return;
  }
  if (type === 'label' && d.t1 !== undefined && d.p1 !== undefined) {
    const p = coords.toPixel({ time: chartTime(d.t1) ?? d.t1, price: d.p1 });
    if (!p) return;
    const textValue = (d.text ?? '').trim();
    if (!textValue) return;
    const width = Math.max(16, textValue.length * 7 + 10);
    const height = 18;
    const x = p.x + 6;
    const y = p.y - height - 4;
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', String(x));
    bg.setAttribute('y', String(y));
    bg.setAttribute('width', String(width));
    bg.setAttribute('height', String(height));
    bg.setAttribute('rx', '2');
    bg.setAttribute('class', 'drawing-overlay__label-bg');
    const bgFill = translucent(d.bgcolor, 0.92);
    if (bgFill) {
      bg.setAttribute('fill', bgFill);
      setInlineStyle(bg, 'fill', bgFill);
    }
    svg.appendChild(bg);
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', String(x + 5));
    text.setAttribute('y', String(y + 13));
    text.setAttribute('class', 'drawing-overlay__label');
    const ink = labelInk(d.textcolor, d.bgcolor);
    text.setAttribute('fill', ink);
    setInlineStyle(text, 'fill', ink);
    text.textContent = textValue;
    svg.appendChild(text);
  }
}

type LinefillQuad = {
  points: Array<{ x: number; y: number }>;
  fill: string;
  stroke?: string;
};

/** One SVG subpath per quad. Joined into a single `d` by the overlay. */
export function linefillPathD(quads: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>): string {
  const parts: string[] = [];
  for (const quad of quads) {
    if (quad.length < 3) continue;
    const head = quad[0];
    if (!head) continue;
    let d = `M ${head.x} ${head.y}`;
    for (let i = 1; i < quad.length; i++) {
      const point = quad[i];
      if (!point) continue;
      d += ` L ${point.x} ${point.y}`;
    }
    parts.push(`${d} Z`);
  }
  return parts.join(' ');
}

/**
 * Pixel quad for one `linefill`. Point order matches the old polygon
 * (line1 start, line1 end, line2 end, line2 start). Null when a corner is off-scale.
 */
function linefillQuad(d: EngineDrawing, coords: CoordAdapter): LinefillQuad | null {
  if (
    d.t1 === undefined ||
    d.p1 === undefined ||
    d.t2 === undefined ||
    d.p2 === undefined ||
    d.t3 === undefined ||
    d.p3 === undefined ||
    d.t4 === undefined ||
    d.p4 === undefined
  ) {
    return null;
  }
  const pts = [
    coords.toPixel({ time: chartTime(d.t1) ?? d.t1, price: d.p1 }),
    coords.toPixel({ time: chartTime(d.t2) ?? d.t2, price: d.p2 }),
    coords.toPixel({ time: chartTime(d.t4) ?? d.t4, price: d.p4 }),
    coords.toPixel({ time: chartTime(d.t3) ?? d.t3, price: d.p3 }),
  ];
  if (pts.some((p) => !p)) return null;
  const points = pts.filter((p): p is { x: number; y: number } => !!p);
  if (points.length < 4) return null;
  return {
    points,
    fill: translucent(d.bgcolor || d.color, 0.2) ?? 'rgba(110,231,245,0.18)',
    stroke: readableStroke(d.color || d.bgcolor, '#39bae6'),
  };
}

/**
 * All linefills in this redraw become path nodes (one `d`, one subpath per quad).
 * Quads are resolved first, then appended, so coordinate reads are not mixed with DOM writes.
 * A different fill or stroke is its own path — one element cannot carry two paints.
 */
function appendLinefillPaths(svg: SVGSVGElement, quads: readonly LinefillQuad[]): void {
  const groups = new Map<string, LinefillQuad[]>();
  for (const quad of quads) {
    const key = `${quad.fill}\0${quad.stroke ?? ''}`;
    const list = groups.get(key);
    if (list) list.push(quad);
    else groups.set(key, [quad]);
  }
  for (const list of groups.values()) {
    const first = list[0];
    if (!first) continue;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      linefillPathD(list.map((quad) => quad.points)),
    );
    path.setAttribute('class', 'drawing-overlay__fill');
    path.setAttribute('fill', first.fill);
    setInlineStyle(path, 'fill', first.fill);
    if (first.stroke) {
      path.setAttribute('stroke', first.stroke);
      setInlineStyle(path, 'stroke', first.stroke);
    }
    path.setAttribute('stroke-width', '1');
    setInlineStyle(path, 'strokeWidth', '1');
    path.setAttribute('aria-hidden', 'true');
    svg.appendChild(path);
  }
}

function svgSize(svg: SVGSVGElement): { w: number; h: number } {
  const w = svg.clientWidth > 0 ? svg.clientWidth : 1600;
  const h = svg.clientHeight > 0 ? svg.clientHeight : 900;
  return { w, h };
}

/** Non-persistent measure box: two anchors, dashed diagonal, and metric label. */
function paintMeasure(svg: SVGSVGElement, measure: MeasureOverlayState, coords: CoordAdapter): void {
  const start = coords.toPixel(measure.start);
  if (!start) return;
  appendHandle(svg, start.x, start.y);
  if (!measure.end) return;
  const end = coords.toPixel(measure.end);
  if (!end) return;
  const { w, h } = svgSize(svg);
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', String(Math.min(start.x, end.x)));
  rect.setAttribute('y', String(Math.min(start.y, end.y)));
  rect.setAttribute('width', String(Math.max(1, Math.abs(end.x - start.x))));
  rect.setAttribute('height', String(Math.max(1, Math.abs(end.y - start.y))));
  rect.setAttribute('class', 'drawing-overlay__measure-box');
  svg.appendChild(rect);
  appendLine(svg, start.x, start.y, end.x, end.y, 'drawing-overlay__measure-line');
  appendHandle(svg, end.x, end.y);

  const label = formatMeasureLabel(measureMetrics(measure.start, measure.end, measure.bars));
  const labelWidth = Math.max(120, label.length * 6.4 + 14);
  const labelHeight = 20;
  let lx = end.x + 8;
  if (lx + labelWidth > w - 4) lx = end.x - labelWidth - 8;
  if (lx < 4) lx = 4;
  let ly = end.y - labelHeight - 8;
  if (ly < 4) ly = end.y + 8;
  if (ly + labelHeight > h - 4) ly = h - labelHeight - 4;
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', String(lx));
  bg.setAttribute('y', String(ly));
  bg.setAttribute('width', String(labelWidth));
  bg.setAttribute('height', String(labelHeight));
  bg.setAttribute('rx', '3');
  bg.setAttribute('class', 'drawing-overlay__measure-label-bg');
  svg.appendChild(bg);
  const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  text.setAttribute('x', String(lx + 7));
  text.setAttribute('y', String(ly + 14));
  text.setAttribute('class', 'drawing-overlay__measure-label');
  text.textContent = label;
  svg.appendChild(text);
}

function yForPrice(coords: CoordAdapter, price: number, time?: number): number | null {
  if (coords.priceToY) {
    const y = coords.priceToY(price);
    if (y !== null) return y;
  }
  if (time !== undefined) return coords.toPixel({ time, price })?.y ?? null;
  return null;
}

function xForTime(coords: CoordAdapter, time: number, priceHint = 0): number | null {
  if (coords.timeToX) {
    const x = coords.timeToX(time);
    if (x !== null) return x;
  }
  return coords.toPixel({ time, price: priceHint })?.x ?? null;
}

function applyUserShapeStyle(el: Element, d: UserDrawing): void {
  if (d.color) {
    el.setAttribute('stroke', d.color);
    setInlineStyle(el, 'stroke', d.color);
    const fill = translucent(d.color, 0.14);
    if (fill) {
      el.setAttribute('fill', fill);
      setInlineStyle(el, 'fill', fill);
    }
  }
  if (d.width !== undefined) {
    const width = String(Math.min(4, Math.max(1, d.width)));
    el.setAttribute('stroke-width', width);
    setInlineStyle(el, 'strokeWidth', width);
  }
}

/** Paint one committed user drawing. Never throws — bad input is skipped. */
function paintUserDrawing(svg: SVGSVGElement, d: UserDrawing, coords: CoordAdapter): void {
  const { w, h } = svgSize(svg);
  if (d.tool === 'text') {
    const p = d.points[0];
    if (!p) return;
    const pt = coords.toPixel(p);
    if (!pt) return;
    const text = (d.text ?? '').trim();
    if (!text) return;
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(pt.x + 2));
    t.setAttribute('y', String(pt.y - 4));
    t.setAttribute('class', 'drawing-overlay__text');
    if (d.color) {
      t.setAttribute('fill', d.color);
      setInlineStyle(t, 'fill', d.color);
    }
    t.textContent = text;
    svg.appendChild(t);
    appendHandle(svg, pt.x, pt.y);
    return;
  }

  if (d.tool === 'hline' || d.tool === 'vline') {
    const p = d.points[0];
    if (!p) return;
    if (d.tool === 'hline') {
      const y = yForPrice(coords, p.price, p.time);
      if (y === null) return;
      appendLine(svg, 0, y, w, y, 'drawing-overlay__line', d.color, d.width, undefined, true);
      const hx = xForTime(coords, p.time, p.price);
      if (hx !== null) appendHandle(svg, hx, y);
      return;
    }
    const x = xForTime(coords, p.time, p.price);
    if (x === null) return;
    appendLine(svg, x, 0, x, h, 'drawing-overlay__line', d.color, d.width, undefined, true);
    const hy = yForPrice(coords, p.price, p.time);
    appendHandle(svg, x, hy ?? h / 2);
    return;
  }

  const a = d.points[0] ? coords.toPixel(d.points[0]) : null;
  const b = d.points[1] ? coords.toPixel(d.points[1]) : null;
  if (!a || !b) return;
  if (d.tool === 'trendline') {
    appendLine(svg, a.x, a.y, b.x, b.y, 'drawing-overlay__line', d.color, d.width, undefined, true);
    appendHandle(svg, a.x, a.y);
    appendHandle(svg, b.x, b.y);
    return;
  }
  if (d.tool === 'ray' || d.tool === 'arrow') {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) {
      appendHandle(svg, a.x, a.y);
      return;
    }
    const ux = dx / len;
    const uy = dy / len;
    if (d.tool === 'ray') {
      const reach = Math.max(w, h) * 2;
      appendLine(
        svg,
        a.x,
        a.y,
        a.x + ux * reach,
        a.y + uy * reach,
        'drawing-overlay__line',
        d.color,
        d.width,
        undefined,
        true,
      );
    } else {
      appendLine(svg, a.x, a.y, b.x, b.y, 'drawing-overlay__line', d.color, d.width, undefined, true);
      // Arrowhead at the end point (two short strokes, ±150° from direction).
      const head = Math.min(14, Math.max(8, len * 0.25));
      const spread = Math.PI / 7;
      for (const sign of [1, -1]) {
        const ang = Math.atan2(uy, ux) + Math.PI + sign * spread;
        appendLine(
          svg,
          b.x,
          b.y,
          b.x + Math.cos(ang) * head,
          b.y + Math.sin(ang) * head,
          'drawing-overlay__line',
          d.color,
          d.width,
          undefined,
          true,
        );
      }
    }
    appendHandle(svg, a.x, a.y);
    appendHandle(svg, b.x, b.y);
    return;
  }
  if (d.tool === 'ellipse') {
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const rx = Math.abs(b.x - a.x) / 2;
    const ry = Math.abs(b.y - a.y) / 2;
    if (rx < 1 || ry < 1) return;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    el.setAttribute('cx', String(cx));
    el.setAttribute('cy', String(cy));
    el.setAttribute('rx', String(rx));
    el.setAttribute('ry', String(ry));
    el.setAttribute('class', 'drawing-overlay__user-ellipse');
    applyUserShapeStyle(el, d);
    svg.appendChild(el);
    appendHandle(svg, a.x, a.y);
    appendHandle(svg, b.x, b.y);
    return;
  }
  if (d.tool === 'rect') {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(Math.min(a.x, b.x)));
    rect.setAttribute('y', String(Math.min(a.y, b.y)));
    rect.setAttribute('width', String(Math.max(1, Math.abs(b.x - a.x))));
    rect.setAttribute('height', String(Math.max(1, Math.abs(b.y - a.y))));
    rect.setAttribute('class', 'drawing-overlay__user-rect');
    applyUserShapeStyle(rect, d);
    svg.appendChild(rect);
    appendHandle(svg, a.x, a.y);
    appendHandle(svg, b.x, b.y);
  }
}

/** SVG overlay that maps committed (+ optional draft) drawings via coords. */
export function createDrawingOverlay(
  svg: SVGSVGElement,
  getCoords: () => CoordAdapter,
): DrawingOverlay {
  let disposed = false;

  return {
    redraw(
      drawings: UserDrawing[],
      draft?: ChartPoint | null,
      engine?: EngineDrawing[],
      measure?: MeasureOverlayState | null,
    ): void {
      if (disposed) return;
      clearSvg(svg);
      const coords = getCoords();
      const engineList = engine ?? [];
      const linefillQuads: LinefillQuad[] = [];
      for (const ed of engineList) {
        if (ed.type !== 'linefill') continue;
        try {
          const quad = linefillQuad(ed, coords);
          if (quad) linefillQuads.push(quad);
        } catch {
          // skip hostile
        }
      }
      let linefillPainted = false;
      for (const ed of engineList) {
        if (ed.type === 'linefill') {
          if (!linefillPainted && linefillQuads.length > 0) {
            appendLinefillPaths(svg, linefillQuads);
            linefillPainted = true;
          }
          continue;
        }
        try {
          paintEngineDrawing(svg, ed, coords);
        } catch {
          // skip hostile
        }
      }
      for (const d of drawings) {
        paintUserDrawing(svg, d, coords);
      }
      if (draft) {
        const p = coords.toPixel(draft);
        if (p) {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          c.setAttribute('cx', String(p.x));
          c.setAttribute('cy', String(p.y));
          c.setAttribute('r', '4');
          c.setAttribute('class', 'drawing-overlay__draft');
          svg.appendChild(c);
        }
      }
      if (measure) paintMeasure(svg, measure, coords);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearSvg(svg);
    },
  };
}

let drawingSeq = 0;

/** Stable-enough id for a committed drawing (webview-generated). */
export function nextDrawingId(): string {
  drawingSeq += 1;
  return `drw-${Date.now().toString(36)}-${drawingSeq}`;
}

export interface DrawingPlacer {
  readonly tool: DrawingTool | null;
  setTool(tool: string | null): void;
  /** Returns a commit payload when the placement completes; otherwise null. */
  onClick(point: ChartPoint): UserDrawing | null;
  getDraft(): ChartPoint | null;
  resetDraft(): void;
}

/** @deprecated Kept for source compatibility. */
export type TrendlinePlacer = DrawingPlacer;

/**
 * Placement state machine for the user drawing tools.
 * trendline / ray / rect take two clicks; hline / vline commit on the first.
 * The tool stays active after a commit until toggled off.
 */
export function createDrawingPlacer(): DrawingPlacer {
  let tool: DrawingTool | null = null;
  let draft: ChartPoint | null = null;

  const commit = (t: DrawingTool, points: ChartPoint[]): UserDrawing => ({
    id: nextDrawingId(),
    tool: t,
    points,
  });

  return {
    get tool() {
      return tool;
    },
    setTool(next: string | null): void {
      const t = typeof next === 'string' ? next : null;
      tool = t && (DRAWING_TOOLS as readonly string[]).includes(t) ? (t as DrawingTool) : null;
      draft = null;
    },
    onClick(point: ChartPoint): UserDrawing | null {
      if (!tool || tool === 'text') return null; // text tool commits via the inline editor
      if (TWO_CLICK.has(tool)) {
        if (!draft) {
          draft = point;
          return null;
        }
        const drawing = commit(tool, [draft, point]);
        draft = null;
        return drawing;
      }
      return commit(tool, [point]);
    },
    getDraft(): ChartPoint | null {
      return draft;
    },
    resetDraft(): void {
      draft = null;
    },
  };
}

/** @deprecated Kept for source compatibility; use {@link createDrawingPlacer}. */
export const createTrendlinePlacer = createDrawingPlacer;
