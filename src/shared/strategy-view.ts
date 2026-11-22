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
 * Wire normalization for the strategy report carried on `chart.full`.
 *
 * Shared by the chart webview (trade markers) and the host-side strategy
 * view (`src/views/run-views.ts`) so both read the same shape. Pure data —
 * no DOM, no VS Code, no imports beyond the shared guards.
 */

import { isPlainObject } from './guards';

/** One trade row as normalized from the engine payload. */
export interface StrategyTradeView {
  id: string;
  kind: string;
  direction?: string;
  qty?: number;
  time?: number;
  barIndex?: number;
  price?: number;
  comment?: string;
}

/** Normalized strategy report: trades + equity curve + event counters. */
export interface StrategyView {
  trades: StrategyTradeView[];
  equity?: (number | null)[];
  stats: { trades: number; entries: number; exits: number; netProfit?: number };
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sampleToNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (isPlainObject(raw)) {
    return num(raw.value) ?? num(raw.v) ?? num(raw.close);
  }
  return null;
}

function numericColumn(raw: unknown): (number | null)[] | null {
  if (!Array.isArray(raw)) return null;
  const values = raw.map(sampleToNumber);
  if (!values.some((v) => v !== null)) return null;
  return values;
}

/** Normalize `chart.full.strategy`. Returns undefined when there is no usable report. */
export function normalizeStrategy(raw: unknown): StrategyView | undefined {
  try {
    if (!isPlainObject(raw)) return undefined;
    const tradesRaw = Array.isArray(raw.trades) ? raw.trades : [];
    const trades: StrategyTradeView[] = [];
    for (const entry of tradesRaw) {
      if (!isPlainObject(entry)) continue;
      const id = typeof entry.id === 'string' ? entry.id : `t${trades.length}`;
      const kind = typeof entry.kind === 'string' ? entry.kind : '';
      if (!kind) continue;
      const t: StrategyTradeView = { id, kind };
      if (typeof entry.direction === 'string') t.direction = entry.direction;
      const qty = num(entry.qty);
      if (qty !== null) t.qty = qty;
      const time = num(entry.time);
      // Engines sometimes emit milliseconds; bars and LWC use seconds.
      if (time !== null) t.time = time > 1e11 ? Math.round(time / 1000) : time;
      const barIndex = num(entry.barIndex) ?? num(entry.bar_index);
      if (barIndex !== null) t.barIndex = barIndex;
      const price = num(entry.price);
      if (price !== null) t.price = price;
      if (typeof entry.comment === 'string') t.comment = entry.comment;
      trades.push(t);
    }
    const equity = numericColumn(raw.equity);
    const statsRaw = isPlainObject(raw.stats) ? raw.stats : {};
    const stats = {
      trades: num(statsRaw.trades) ?? trades.length,
      entries: num(statsRaw.entries) ?? trades.filter((t) => t.kind === 'entry').length,
      exits:
        num(statsRaw.exits) ??
        trades.filter((t) => t.kind === 'exit' || t.kind === 'close' || t.kind === 'close_all').length,
      netProfit: num(statsRaw.netProfit) ?? undefined,
    };
    if (trades.length === 0 && !equity) return undefined;
    const view: StrategyView = { trades, stats };
    if (equity) view.equity = equity;
    return view;
  } catch {
    return undefined;
  }
}
