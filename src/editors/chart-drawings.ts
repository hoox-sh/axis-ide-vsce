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
 * User drawings — commit normalize + append into *.axis.json.
 * Tools: trendline / ray / rect (two clicks) and hline / vline (one click).
 * Script/engine drawings stay on chart.full / chart.drawing.apply (paint deferred).
 */

import type { AxisChartDocV1 } from './chart-document';
import { isPlainObject } from '../shared/guards';

export const DRAWING_TOOL_TRENDLINE = 'trendline' as const;
export const DRAWING_TOOL_RAY = 'ray' as const;
export const DRAWING_TOOL_ARROW = 'arrow' as const;
export const DRAWING_TOOL_RECT = 'rect' as const;
export const DRAWING_TOOL_ELLIPSE = 'ellipse' as const;
export const DRAWING_TOOL_HLINE = 'hline' as const;
export const DRAWING_TOOL_VLINE = 'vline' as const;
export const DRAWING_TOOL_TEXT = 'text' as const;

export const DRAWING_TOOLS = [
  DRAWING_TOOL_TRENDLINE,
  DRAWING_TOOL_RAY,
  DRAWING_TOOL_ARROW,
  DRAWING_TOOL_RECT,
  DRAWING_TOOL_ELLIPSE,
  DRAWING_TOOL_HLINE,
  DRAWING_TOOL_VLINE,
  DRAWING_TOOL_TEXT,
] as const;

export type DrawingToolId = (typeof DRAWING_TOOLS)[number];

/** How many {time,price} points each tool records. */
export const TOOL_ARITY: Record<DrawingToolId, number> = {
  trendline: 2,
  ray: 2,
  arrow: 2,
  rect: 2,
  ellipse: 2,
  hline: 1,
  vline: 1,
  text: 1,
};

export function isDrawingTool(value: string): value is DrawingToolId {
  return (DRAWING_TOOLS as readonly string[]).includes(value);
}

export interface ChartDrawingPoint {
  time: number;
  price: number;
}

/** Persisted user drawing shape (webview `drawing.commit` payload). */
export interface CommittedDrawing {
  id: string;
  tool: DrawingToolId;
  /** One point for hline/vline/text, two for trendline/ray/arrow/rect/ellipse. */
  points: ChartDrawingPoint[];
  /** Text drawings only: the label to paint. */
  text?: string;
  /** Optional hex stroke/fill color (`#rgb`, `#rrggbb`, or `#rrggbbaa`). */
  color?: string;
  /** Optional stroke width, clamped to 1–4. */
  width?: number;
}

const DRAWING_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Validate a user drawing color; invalid values are dropped, not stored. */
export function normalizeDrawingColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return DRAWING_COLOR_RE.test(value) ? value.toLowerCase() : undefined;
}

/** Validate a user drawing width, clamped to the supported 1–4 range. */
export function normalizeDrawingWidth(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.min(4, Math.max(1, Math.round(raw * 2) / 2));
}

/** @deprecated Kept for source compatibility; use {@link CommittedDrawing}. */
export type CommittedTrendlineDrawing = CommittedDrawing;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Normalize one `{ time, price }` point (also accepts t/p aliases). */
export function normalizeDrawingPoint(raw: unknown): ChartDrawingPoint | null {
  try {
    if (!isPlainObject(raw)) return null;
    const time = finiteNumber(raw.time) ?? finiteNumber(raw.t);
    const price = finiteNumber(raw.price) ?? finiteNumber(raw.p);
    if (time === null || price === null) return null;
    return { time, price };
  } catch {
    return null;
  }
}

/**
 * Normalize a `drawing.commit` payload into a drawable entity.
 * Rejects non-objects, unknown tools, missing id, or wrong point arity.
 */
export function normalizeCommittedDrawing(raw: unknown): CommittedDrawing | null {
  try {
    if (!isPlainObject(raw)) return null;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) return null;
    const tool = typeof raw.tool === 'string' ? raw.tool.trim() : '';
    if (!isDrawingTool(tool)) return null;
    const arity = TOOL_ARITY[tool];
    if (!Array.isArray(raw.points) || raw.points.length < arity) return null;
    const points: ChartDrawingPoint[] = [];
    for (let i = 0; i < arity; i++) {
      const p = normalizeDrawingPoint(raw.points[i]);
      if (!p) return null;
      points.push(p);
    }
    const drawing: CommittedDrawing = { id, tool, points };
    if (tool === DRAWING_TOOL_TEXT) {
      const text = typeof raw.text === 'string' ? raw.text.trim() : '';
      if (!text) return null;
      drawing.text = text.slice(0, 512);
    }
    const color = normalizeDrawingColor(raw.color);
    if (color) drawing.color = color;
    const width = normalizeDrawingWidth(raw.width);
    if (width !== undefined) drawing.width = width;
    return drawing;
  } catch {
    return null;
  }
}

/**
 * True when a chart.full/init `drawings` batch is user-tool shaped
 * (empty array or every entry has a string `tool`). Script batches lack `tool`.
 */
export function isUserDrawingBatch(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  if (raw.length === 0) return true;
  for (const entry of raw) {
    if (!isPlainObject(entry) || typeof entry.tool !== 'string') return false;
  }
  return true;
}

/** Keep only valid user drawings from a drawings array. */
export function normalizeUserDrawings(raw: unknown): CommittedDrawing[] {
  try {
    if (!Array.isArray(raw)) return [];
    const out: CommittedDrawing[] = [];
    for (const entry of raw) {
      const d = normalizeCommittedDrawing(entry);
      if (d) out.push(d);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Append a committed drawing (replace same id). Returns a new doc object.
 * Does not mark dirty — callers use AxisChartDocument.update.
 */
export function appendDrawingToDoc(
  doc: AxisChartDocV1,
  drawing: CommittedDrawing,
): AxisChartDocV1 {
  const prev = Array.isArray(doc.drawings) ? doc.drawings : [];
  const next: unknown[] = [];
  for (const entry of prev) {
    if (isPlainObject(entry) && entry.id === drawing.id) continue;
    next.push(entry);
  }
  next.push({
    id: drawing.id,
    tool: drawing.tool,
    points: drawing.points.map((p) => ({ time: p.time, price: p.price })),
    ...(drawing.text ? { text: drawing.text } : {}),
    ...(drawing.color ? { color: drawing.color } : {}),
    ...(drawing.width !== undefined ? { width: drawing.width } : {}),
  });
  return { ...doc, drawings: next };
}

/**
 * Remove one user drawing by id. Returns null when nothing matched so callers
 * can skip dirtying the document on a stale delete.
 */
export function removeDrawingFromDoc(
  doc: AxisChartDocV1,
  id: string,
): AxisChartDocV1 | null {
  const target = String(id ?? '').trim();
  if (!target) return null;
  const prev = Array.isArray(doc.drawings) ? doc.drawings : [];
  const next = prev.filter((entry) => !(isPlainObject(entry) && entry.id === target));
  if (next.length === prev.length) return null;
  return { ...doc, drawings: next };
}

/** Remove every user drawing. Returns null when the document had none. */
export function clearDrawingsFromDoc(doc: AxisChartDocV1): AxisChartDocV1 | null {
  const prev = Array.isArray(doc.drawings) ? doc.drawings : [];
  if (prev.length === 0) return null;
  return { ...doc, drawings: [] };
}
