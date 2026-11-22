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

import { beforeEach, describe, expect, test } from 'bun:test';
import { notifyChart, resetChartBusForTests } from './chart-bus';
import {
  clearRunResultLogs,
  getLatestRunResults,
  getRunLogs,
  MAX_LOG_LINES,
  resetRunResultsForTests,
  startRunResultsStore,
  subscribeRunResults,
} from './run-results';

function fullMessage(
  seriesKey: string,
  payload: Record<string, unknown> = {},
): { type: 'chart.full'; seriesKey: string; payload: Record<string, unknown> } {
  return { type: 'chart.full', seriesKey, payload: { bars: [], seq: 1, ...payload } };
}

const LOG_A = [{ level: 'info' as const, message: 'hello' }];
const LOG_B = [
  { level: 'warn' as const, message: 'careful', bar: 3, time: 1700000000000 },
  { level: 'error' as const, message: 'boom' },
];

beforeEach(() => {
  resetRunResultsForTests();
  resetChartBusForTests();
  resetRunResultsForTests();
  startRunResultsStore(); // activation starts the store; mirrors registerRunPanes()
});

describe('getLatestRunResults', () => {
  test('is empty before any chart.full', () => {
    const snap = getLatestRunResults();
    expect(snap.seriesKey).toBeUndefined();
    expect(snap.full).toBeUndefined();
    expect(snap.logs).toEqual([]);
    expect(snap.strategy).toBeUndefined();
    expect(getRunLogs()).toEqual([]);
  });

  test('replays the retained chart.full for a late subscriber', () => {
    notifyChart(
      fullMessage('s1', {
        logs: LOG_A,
        strategy: { trades: [{ id: 't1', kind: 'entry', direction: 'long' }], stats: {} },
      }),
    );

    // Simulate a view that resolves after the run finished: subscribe now,
    // then read — the retained full must be visible without a new chart.full.
    let fired = 0;
    const sub = subscribeRunResults(() => {
      fired += 1;
    });
    const snap = getLatestRunResults();
    expect(snap.seriesKey).toBe('s1');
    expect(snap.full?.seriesKey).toBe('s1');
    expect(snap.logs).toEqual(LOG_A);
    expect(snap.strategy).toBeDefined();
    expect(fired).toBe(0); // subscribe does not replay; reads do
    sub.dispose();
  });

  test('returns empty strategy when the full carries none', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    expect(getLatestRunResults().strategy).toBeUndefined();
  });

  test('normalizes the strategy payload from the retained full', () => {
    notifyChart(
      fullMessage('s1', {
        strategy: {
          trades: [
            { id: 't1', kind: 'entry', direction: 'long', qty: 1, price: 100, barIndex: 2 },
            { id: 't2', kind: 'exit', direction: 'long', qty: 1, price: 110, barIndex: 9 },
          ],
          stats: { trades: 2, entries: 1, exits: 1, netProfit: 10 },
        },
      }),
    );
    const snap = getLatestRunResults();
    expect(snap.strategy?.trades).toHaveLength(2);
    expect(snap.strategy?.stats.netProfit).toBe(10);
  });

  test('a malformed strategy payload normalizes to undefined', () => {
    notifyChart(fullMessage('s1', { strategy: 42 }));
    expect(getLatestRunResults().strategy).toBeUndefined();
  });

  test('tracks the most recently painted series across series', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s2', { logs: LOG_B }));
    const snap = getLatestRunResults();
    expect(snap.seriesKey).toBe('s2');
    expect(snap.logs).toEqual(LOG_B);
    expect(getRunLogs('s1')).toEqual(LOG_A);
  });
});

describe('logs handling', () => {
  test('chart.full with logs replaces the series lines', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s1', { logs: LOG_B }));
    expect(getRunLogs('s1')).toEqual(LOG_B);
  });

  test('chart.full without a logs key leaves prior lines untouched', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s1', { plots: [] }));
    expect(getRunLogs('s1')).toEqual(LOG_A);
  });

  test('chart.full with an explicit empty logs array clears the lines', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s1', { logs: [] }));
    expect(getRunLogs('s1')).toEqual([]);
  });

  test('non-array logs normalize to an empty list instead of stale lines', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s1', { logs: 'not-an-array' }));
    expect(getRunLogs('s1')).toEqual([]);
  });

  test('caps retained lines at MAX_LOG_LINES', () => {
    const many = Array.from({ length: MAX_LOG_LINES + 50 }, (_, i) => ({
      level: 'info',
      message: `line ${i}`,
    }));
    notifyChart(fullMessage('s1', { logs: many }));
    expect(getRunLogs('s1')).toHaveLength(MAX_LOG_LINES);
  });

  test('getRunLogs with an unknown or empty key returns empty', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    expect(getRunLogs('nope')).toEqual([]);
    expect(getRunLogs('')).toEqual([]);
  });
});

describe('subscribeRunResults', () => {
  test('fires on every chart.full and not for other messages', () => {
    const seen: string[] = [];
    const sub = subscribeRunResults(() => seen.push('fired'));
    notifyChart({ type: 'host.run.status', payload: { state: 'running' }, seriesKey: 's1' });
    notifyChart({ type: 'chart.delta', payload: { baseIndex: 0, tail: [], seq: 2 }, seriesKey: 's1' });
    expect(seen).toEqual([]);
    notifyChart(fullMessage('s1', {}));
    expect(seen).toEqual(['fired']);
    sub.dispose();
    notifyChart(fullMessage('s1', {}));
    expect(seen).toEqual(['fired']);
  });

  test('ignores chart.full messages without a series key', () => {
    const seen: string[] = [];
    subscribeRunResults(() => seen.push('fired'));
    notifyChart({ type: 'chart.full', payload: { bars: [], seq: 1 } } as never);
    expect(seen).toEqual([]);
    expect(getLatestRunResults().seriesKey).toBeUndefined();
  });

  test('a throwing listener does not break siblings or emit', () => {
    const seen: string[] = [];
    subscribeRunResults(() => {
      throw new Error('boom');
    });
    subscribeRunResults(() => seen.push('ok'));
    expect(() => notifyChart(fullMessage('s1', {}))).not.toThrow();
    expect(seen).toEqual(['ok']);
  });
});

describe('clearRunResultLogs', () => {
  test('clears the latest series and notifies subscribers', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    const seen: string[] = [];
    subscribeRunResults(() => seen.push('fired'));
    clearRunResultLogs();
    expect(getRunLogs('s1')).toEqual([]);
    expect(seen).toEqual(['fired']);
  });

  test('targets the latest series only when no key is given', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s2')); // becomes latest, carries no logs
    clearRunResultLogs();
    expect(getRunLogs('s1')).toEqual(LOG_A);
    expect(getRunLogs()).toEqual([]);
  });

  test('clears an explicitly named series', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    notifyChart(fullMessage('s2', { logs: LOG_B }));
    clearRunResultLogs('s1');
    expect(getRunLogs('s1')).toEqual([]);
    expect(getRunLogs('s2')).toEqual(LOG_B);
  });

  test('works when only non-latest keys exist (no latest series yet)', () => {
    clearRunResultLogs('ghost'); // seeds the map without a latest series
    const seen: string[] = [];
    subscribeRunResults(() => seen.push('fired'));
    expect(() => clearRunResultLogs()).not.toThrow();
    expect(seen).toEqual(['fired']);
  });

  test('does not touch the chart bus retained full', () => {
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    clearRunResultLogs('s1');
    expect(getLatestRunResults().full?.seriesKey).toBe('s1');
  });
});

describe('resetRunResultsForTests', () => {
  test('detaches from the bus and drops all retained state', () => {
    const seen: string[] = [];
    subscribeRunResults(() => seen.push('fired'));
    notifyChart(fullMessage('s1', { logs: LOG_A }));
    expect(seen).toEqual(['fired']);

    resetRunResultsForTests();

    notifyChart(fullMessage('s2', { logs: LOG_B }));
    expect(seen).toEqual(['fired']); // no longer subscribed
    const snap = getLatestRunResults();
    expect(snap.seriesKey).toBeUndefined(); // in-memory series cursor was cleared
    expect(snap.full).toBeUndefined();
    expect(snap.logs).toEqual([]);
    // A fresh subscription after the reset observes new chart.full messages.
    const seen2: string[] = [];
    subscribeRunResults(() => seen2.push('fired'));
    notifyChart(fullMessage('s3', { logs: LOG_B }));
    expect(seen2).toEqual(['fired']);
    expect(getLatestRunResults().seriesKey).toBe('s3');
  });

  test('is idempotent', () => {
    resetRunResultsForTests();
    expect(() => resetRunResultsForTests()).not.toThrow();
    expect(getLatestRunResults().seriesKey).toBeUndefined();
    expect(getRunLogs()).toEqual([]);
  });
});
