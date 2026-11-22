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
 * Host-side run-results store for the standalone AXIS panes (Strategy,
 * Logs). `chart-bus` stays the transport; this module derives the pane
 * views' state from it so the panes share the chart's `chart.full` payload
 * instead of re-running anything or duplicating the strategy model.
 *
 * - `full` — latest `chart.full` per series (owned by `chart-bus`).
 * - `logs` — per-series `RunLogLine[]` capped at `MAX_LOG_LINES`. A
 *   `chart.full` that carries `logs` (including `[]`) replaces the series'
 *   lines; a payload without `logs` leaves them untouched.
 * - `strategy` — `strategy` read straight out of the retained `chart.full`
 *   payload (normalized on read; never copied into a second store).
 *
 * Views subscribe via {@link subscribeRunResults}; the listener fires after
 * every `chart.full`. `getLatestRunResults` returns the most recently
 * updated series — that is what the panes paint (single-chart workflow).
 */

import {
  getLastChartFull,
  subscribeChartNotify,
  type ChartFullNotify,
} from './chart-bus';
import { normalizeRunLogs, MAX_LOG_LINES, type RunLogLine } from './run-logs';
import { normalizeStrategy, type StrategyView } from '../shared/strategy-view';

export { MAX_LOG_LINES };
export type { RunLogLine };

export interface RunResultsSnapshot {
  /** Series the snapshot describes; `undefined` before the first run. */
  seriesKey: string | undefined;
  /** Latest retained `chart.full` for that series, if any. */
  full: ChartFullNotify | undefined;
  /** Log lines for the series (max `MAX_LOG_LINES`). */
  logs: RunLogLine[];
  /** Normalized strategy report, if the last paint carried one. */
  strategy: StrategyView | undefined;
}

const logsBySeries = new Map<string, RunLogLine[]>();
const listeners = new Set<() => void>();
let latestSeriesKey: string | undefined;
let unsubscribe: { dispose(): void } | undefined;

function emit(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A broken view must not take down the bus or sibling views.
    }
  }
}

function ensureStarted(): void {
  if (unsubscribe) return;
  unsubscribe = subscribeChartNotify((message) => {
    if (message.type !== 'chart.full') return;
    const key = message.seriesKey;
    if (!key) return;
    latestSeriesKey = key;
    const raw = (message.payload as { logs?: unknown }).logs;
    if (raw !== undefined) {
      logsBySeries.set(key, normalizeRunLogs(raw) ?? []);
    }
    emit();
  });
}

/**
 * Start collecting `chart.full` into the store. Idempotent. Called once at
 * extension activation so runs that finish before any pane is opened are
 * retained for when the user opens one.
 */
export function startRunResultsStore(): void {
  ensureStarted();
}

/**
 * Subscribe to run-result changes (any series). The listener fires on every
 * `chart.full`; pull current state with {@link getLatestRunResults}.
 */
export function subscribeRunResults(listener: () => void): { dispose(): void } {
  ensureStarted();
  listeners.add(listener);
  return {
    dispose() {
      listeners.delete(listener);
    },
  };
}

/** Latest snapshot across all series (most recently painted wins). */
export function getLatestRunResults(): RunResultsSnapshot {
  ensureStarted();
  const key = latestSeriesKey;
  const full = key ? getLastChartFull(key) : undefined;
  const logs = key ? (logsBySeries.get(key) ?? []) : [];
  const strategy = full ? normalizeStrategy(full.payload.strategy) : undefined;
  return { seriesKey: key, full, logs, strategy };
}

/** Log lines for one series (defaults to the latest series). */
export function getRunLogs(seriesKey?: string): RunLogLine[] {
  ensureStarted();
  const key = seriesKey ?? latestSeriesKey;
  if (!key) return [];
  return logsBySeries.get(key) ?? [];
}

/**
 * Drop retained log lines (all series when `seriesKey` is omitted) and
 * notify subscribers so open panes repaint empty. Does not touch the
 * chart's retained `chart.full`.
 */
export function clearRunResultLogs(seriesKey?: string): void {
  if (seriesKey) {
    logsBySeries.set(seriesKey, []);
  } else if (latestSeriesKey) {
    logsBySeries.set(latestSeriesKey, []);
  } else {
    for (const key of [...logsBySeries.keys()]) logsBySeries.set(key, []);
  }
  emit();
}

/** Test helper — detaches from the bus and clears all retained state. */
export function resetRunResultsForTests(): void {
  unsubscribe?.dispose();
  unsubscribe = undefined;
  logsBySeries.clear();
  listeners.clear();
  latestSeriesKey = undefined;
}
