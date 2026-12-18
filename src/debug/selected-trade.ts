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
 * Last strategy-table selection for Trust-the-trade (seek + Copilot inspect).
 * Snapshots are scrubbed: no secrets, no full plot/series arrays.
 */

import { scrubSecrets } from '../run/scrub';
import { lastBarDebugLaunch, resolveTradeBarIndex } from './snapshot';

/** Cap series columns returned to Copilot / inspect. */
export const INSPECT_SERIES_CAP = 24;

export type ScrubbedTradeSummary = {
  id?: string;
  kind?: string;
  side?: string;
  qty?: number;
  price?: number;
  time?: number;
  comment?: string;
  barIndex?: number;
};

export type SelectedTrade = {
  barIndex: number;
  selectedAt: number;
  trade?: ScrubbedTradeSummary;
};

export type InspectTradePayload = {
  available: boolean;
  adapterHint: 'inline' | 'executable-weak-seek';
  barIndex?: number;
  barTime?: number | null;
  bar?: { open?: number | null; high?: number | null; low?: number | null; close?: number | null };
  selectedAt?: number;
  trade?: ScrubbedTradeSummary;
  seriesSnapshot?: Record<string, number | null>;
  seriesTruncated?: boolean;
  lookaheadStatic?: { tainted?: boolean; hitCount?: number; kinds?: string[] };
  status?: string;
};

let last: SelectedTrade | undefined;

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return undefined;
}

function scrubComment(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = scrubSecrets(value).trim();
  return text ? text.slice(0, 160) : undefined;
}

/** Normalize one strategy trade into a scrubbed summary. */
export function scrubTradeSummary(raw: unknown): ScrubbedTradeSummary | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>;
  const out: ScrubbedTradeSummary = {};
  if (typeof t.id === 'string' && t.id.trim()) out.id = scrubSecrets(t.id.trim()).slice(0, 64);
  if (typeof t.kind === 'string' && t.kind.trim()) out.kind = t.kind.trim().slice(0, 32);
  const side =
    typeof t.side === 'string'
      ? t.side
      : typeof t.direction === 'string'
        ? t.direction
        : undefined;
  if (side?.trim()) out.side = side.trim().slice(0, 16);
  const qty = finiteNumber(t.qty);
  if (qty !== undefined) out.qty = qty;
  const price = finiteNumber(t.price);
  if (price !== undefined) out.price = price;
  const time = finiteNumber(t.time);
  if (time !== undefined) out.time = time;
  const barIndex = finiteNumber(t.barIndex);
  if (barIndex !== undefined) out.barIndex = Math.trunc(barIndex);
  const comment = scrubComment(t.comment);
  if (comment) out.comment = comment;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Find a trade whose resolved bar matches `barIndex`. */
export function matchTradeAtBar(
  strategy: unknown,
  barIndex: number,
  bars: Array<{ time?: number }>,
): ScrubbedTradeSummary | undefined {
  if (!strategy || typeof strategy !== 'object') return undefined;
  const trades = (strategy as { trades?: unknown }).trades;
  if (!Array.isArray(trades)) return undefined;
  const target = Math.trunc(barIndex);
  for (const entry of trades) {
    const summary = scrubTradeSummary(entry);
    if (!summary) continue;
    const resolved = resolveTradeBarIndex(
      { barIndex: summary.barIndex, time: summary.time },
      bars,
    );
    if (resolved === target) {
      return { ...summary, barIndex: target };
    }
  }
  return undefined;
}

export function rememberSelectedTrade(next: SelectedTrade): void {
  const barIndex = finiteNumber(next.barIndex);
  if (barIndex === undefined) return;
  last = {
    barIndex: Math.trunc(barIndex),
    selectedAt: finiteNumber(next.selectedAt) ?? Date.now(),
    trade: scrubTradeSummary(next.trade),
  };
}

/**
 * Remember a bar selection; optionally attach a matching strategy trade.
 * Bars come from the last bar-debug launch when available.
 */
export function rememberSelectedBar(
  barIndex: number,
  opts?: { strategy?: unknown; selectedAt?: number },
): SelectedTrade {
  const launch = lastBarDebugLaunch();
  const bars = launch?.bars ?? [];
  const trade = matchTradeAtBar(opts?.strategy, barIndex, bars);
  const next: SelectedTrade = {
    barIndex: Math.trunc(barIndex),
    selectedAt: opts?.selectedAt ?? Date.now(),
    trade,
  };
  rememberSelectedTrade(next);
  return next;
}

export function lastSelectedTrade(): SelectedTrade | undefined {
  return last;
}

export function resetSelectedTradeForTests(): void {
  last = undefined;
}

/** Series values at one bar — `null` means Pine `na`. Cap column count. */
export function seriesSnapshotAtBar(
  series: Record<string, (number | null)[]> | undefined,
  barIndex: number,
  cap = INSPECT_SERIES_CAP,
): { snapshot: Record<string, number | null>; truncated: boolean } {
  const snapshot: Record<string, number | null> = {};
  if (!series) return { snapshot, truncated: false };
  const keys = Object.keys(series).sort();
  const truncated = keys.length > cap;
  const i = Math.trunc(barIndex);
  for (const key of keys.slice(0, Math.max(0, cap))) {
    const col = series[key];
    if (!Array.isArray(col)) continue;
    const raw = col[i];
    const safeKey = scrubSecrets(key).slice(0, 64);
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    if (safeKey === '__proto__') {
      Object.defineProperty(snapshot, safeKey, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      snapshot[safeKey] = value;
    }
  }
  return { snapshot, truncated };
}

function scrubLookahead(raw: unknown): InspectTradePayload['lookaheadStatic'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const look = raw as { tainted?: unknown; hits?: unknown; static?: unknown };
  const hits = Array.isArray(look.hits) ? look.hits : [];
  const kinds = new Set<string>();
  for (const hit of hits) {
    if (hit && typeof hit === 'object' && typeof (hit as { kind?: unknown }).kind === 'string') {
      kinds.add(String((hit as { kind: string }).kind).slice(0, 32));
    }
  }
  return {
    tainted: look.tainted === true,
    hitCount: hits.length,
    kinds: [...kinds].sort(),
  };
}

export type InspectTradeInput = {
  /** Prefer inline for seek/Variables; executable cannot command-seek. */
  adapter?: 'inline' | 'executable';
  strategy?: unknown;
  lookahead?: unknown;
};

/** Build a scrubbed inspect payload for Copilot / axis.inspectTrade. */
export function buildInspectTradePayload(input?: InspectTradeInput): InspectTradePayload {
  const adapter = input?.adapter === 'executable' ? 'executable' : 'inline';
  const selected = last;
  if (!selected) {
    return {
      available: false,
      adapterHint: adapter === 'inline' ? 'inline' : 'executable-weak-seek',
      status: 'No trade selected. Click a strategy row after a run, or pass barIndex to axis.inspectTrade.',
    };
  }
  const launch = lastBarDebugLaunch();
  const bar = launch?.bars?.[selected.barIndex];
  const series = seriesSnapshotAtBar(launch?.series, selected.barIndex);
  const trade =
    selected.trade ??
    matchTradeAtBar(input?.strategy, selected.barIndex, launch?.bars ?? []);
  const payload: InspectTradePayload = {
    available: true,
    adapterHint: adapter === 'inline' ? 'inline' : 'executable-weak-seek',
    barIndex: selected.barIndex,
    barTime: bar && typeof bar.time === 'number' ? bar.time : trade?.time ?? null,
    selectedAt: selected.selectedAt,
    status: 'ok',
  };
  if (bar) {
    payload.bar = {
      open: finiteNumber(bar.open) ?? null,
      high: finiteNumber(bar.high) ?? null,
      low: finiteNumber(bar.low) ?? null,
      close: finiteNumber(bar.close) ?? null,
    };
  }
  if (trade) payload.trade = trade;
  if (Object.keys(series.snapshot).length > 0) {
    payload.seriesSnapshot = series.snapshot;
    payload.seriesTruncated = series.truncated;
  }
  const look = scrubLookahead(input?.lookahead);
  if (look) payload.lookaheadStatic = look;
  return payload;
}
