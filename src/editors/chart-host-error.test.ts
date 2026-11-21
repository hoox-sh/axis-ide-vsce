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
 * F1 regression: the chart host posts `host.error` (e.g. HISTORY_FETCH when
 * venue bars fail). The webview must keep the reason in state so main.ts can
 * render it on the shared status chip instead of leaving a silent blank chart.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { applyChartHostMessage, initialChartState } from '../../webview/chart/src/state';

const CHART_MAIN_TS = readFileSync(
  join(import.meta.dir, '../../webview/chart/src/main.ts'),
  'utf8',
);
const CHART_STATE_TS = readFileSync(
  join(import.meta.dir, '../../webview/chart/src/state.ts'),
  'utf8',
);
const ORB_FIXTURE = JSON.parse(
  readFileSync(join(import.meta.dir, '../../fixtures/orb.axis.json'), 'utf8'),
) as { exchange?: string };

describe('webview host.error handling (F1)', () => {
  test('HISTORY_FETCH sets hostError on state', () => {
    const s0 = initialChartState();
    const { state: s1, requestReload } = applyChartHostMessage(s0, 'host.error', {
      code: 'HISTORY_FETCH',
      message: 'AXIS bybit: no candles.',
    });
    expect(requestReload).toBe(false);
    expect(s1.hostError).toEqual({ code: 'HISTORY_FETCH', message: 'AXIS bybit: no candles.' });
  });

  test('malformed host.error leaves state unchanged', () => {
    const s0 = initialChartState();
    for (const payload of [
      {},
      { code: 'HISTORY_FETCH' },
      { message: 'x' },
      { code: 42, message: 'x' },
      { code: ' ', message: 'x' },
      { code: 'HISTORY_FETCH', message: 7 },
    ]) {
      const { state, requestReload } = applyChartHostMessage(s0, 'host.error', payload);
      expect(state).toBe(s0);
      expect(requestReload).toBe(false);
    }
  });

  test('chart.full clears a prior hostError (recovery repaint)', () => {
    const failed = applyChartHostMessage(initialChartState(), 'host.error', {
      code: 'HISTORY_FETCH',
      message: 'AXIS coinbase: HTTP 451',
    }).state;
    expect(failed.hostError).toBeDefined();
    const { state: healed } = applyChartHostMessage(failed, 'chart.full', {
      bars: [],
      seq: 2,
    });
    expect(healed.hostError).toBeUndefined();
  });

  test('chart.init clears a prior hostError', () => {
    const failed = applyChartHostMessage(initialChartState(), 'host.error', {
      code: 'HISTORY_FETCH',
      message: 'AXIS bybit: request failed',
    }).state;
    const { state: fresh } = applyChartHostMessage(failed, 'chart.init', {});
    expect(fresh.hostError).toBeUndefined();
  });

  test('webview wires host.error onto the shared status chip', () => {
    // Reducer owns the wire type; main.ts renders state.hostError on the chip.
    expect(CHART_STATE_TS).toContain("type === 'host.error'");
    expect(CHART_MAIN_TS).toContain('syncHostErrorChip');
    expect(CHART_MAIN_TS).toContain('state.hostError');
    expect(CHART_MAIN_TS).toContain('Bars unavailable');
    expect(CHART_MAIN_TS).toContain("'HISTORY_FETCH'");
  });
});

describe('fixture venue ids (F5)', () => {
  test('fixtures/orb.axis.json uses a live venue id (coinbase | bybit)', () => {
    expect(['coinbase', 'bybit']).toContain(ORB_FIXTURE.exchange);
  });
});
