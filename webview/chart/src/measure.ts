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

/** Non-persistent two-point chart measure (price / percent / time / bars). */

import type { ChartBar } from './state';

export type MeasurePoint = { time: number; price: number };

export type MeasureOverlayState = {
  start: MeasurePoint;
  end: MeasurePoint | null;
  bars: readonly ChartBar[];
};

export type MeasureMetrics = {
  priceDelta: number;
  percentDelta: number;
  seconds: number;
  bars: number;
};

/** Compute signed price/percent change, absolute duration, and bars touched. */
export function measureMetrics(
  start: MeasurePoint,
  end: MeasurePoint,
  bars: readonly ChartBar[],
): MeasureMetrics {
  const priceDelta = end.price - start.price;
  const percentDelta =
    Number.isFinite(start.price) && start.price !== 0
      ? (priceDelta / Math.abs(start.price)) * 100
      : 0;
  const seconds = Math.abs(end.time - start.time);
  const lo = Math.min(start.time, end.time);
  const hi = Math.max(start.time, end.time);
  let count = 0;
  for (const bar of bars) {
    const t = bar.time;
    if (typeof t === 'number' && Number.isFinite(t) && t >= lo && t <= hi) count += 1;
  }
  return {
    priceDelta: Number.isFinite(priceDelta) ? priceDelta : 0,
    percentDelta: Number.isFinite(percentDelta) ? percentDelta : 0,
    seconds: Number.isFinite(seconds) ? seconds : 0,
    bars: count,
  };
}

/** Compact duration copy for the measure label. */
export function formatMeasureDuration(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rem = minutes % 60;
    return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function formatPriceDelta(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${abs.toFixed(digits)}`;
}

/** One-line label: `+1.2500 (+2.50%) · 2h · 5 bars`. */
export function formatMeasureLabel(metrics: MeasureMetrics): string {
  const pct = `${metrics.percentDelta > 0 ? '+' : ''}${metrics.percentDelta.toFixed(2)}%`;
  const bars = `${metrics.bars} bar${metrics.bars === 1 ? '' : 's'}`;
  return `${formatPriceDelta(metrics.priceDelta)} (${pct}) · ${formatMeasureDuration(metrics.seconds)} · ${bars}`;
}
