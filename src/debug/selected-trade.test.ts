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

import { afterEach, describe, expect, test } from 'bun:test';
import { rememberBarDebugLaunch, resetBarDebugLaunchForTests } from './snapshot';
import {
  INSPECT_SERIES_CAP,
  buildInspectTradePayload,
  lastSelectedTrade,
  matchTradeAtBar,
  rememberSelectedBar,
  rememberSelectedTrade,
  resetSelectedTradeForTests,
  scrubTradeSummary,
  seriesSnapshotAtBar,
} from './selected-trade';

afterEach(() => {
  resetSelectedTradeForTests();
  resetBarDebugLaunchForTests();
});

describe('selected trade / inspect snapshot', () => {
  test('scrubTradeSummary keeps finite fields and scrubs comment', () => {
    expect(scrubTradeSummary(undefined)).toBeUndefined();
    const s = scrubTradeSummary({
      id: 't1',
      kind: 'entry',
      direction: 'long',
      qty: 1,
      price: 100,
      time: 50,
      barIndex: 2,
      comment: 'ok',
    });
    expect(s).toEqual({
      id: 't1',
      kind: 'entry',
      side: 'long',
      qty: 1,
      price: 100,
      time: 50,
      barIndex: 2,
      comment: 'ok',
    });
  });

  test('matchTradeAtBar resolves by barIndex then time', () => {
    const bars = [{ time: 10 }, { time: 20 }, { time: 30 }];
    const strategy = {
      trades: [
        { id: 'a', kind: 'entry', time: 20, price: 1 },
        { id: 'b', kind: 'exit', barIndex: 2, price: 2 },
      ],
    };
    expect(matchTradeAtBar(strategy, 1, bars)?.id).toBe('a');
    expect(matchTradeAtBar(strategy, 2, bars)?.id).toBe('b');
    expect(matchTradeAtBar(strategy, 9, bars)).toBeUndefined();
  });

  test('rememberSelectedBar attaches matching trade from launch bars', () => {
    rememberBarDebugLaunch({
      bars: [
        { time: 1, open: 1, high: 1, low: 1, close: 1 },
        { time: 2, open: 2, high: 2, low: 2, close: 2 },
      ],
      series: { close: [1, 2], rsi: [null, 55] },
      stopOnEntry: true,
    });
    const sel = rememberSelectedBar(1, {
      strategy: { trades: [{ id: 'e1', kind: 'entry', time: 2, direction: 'long' }] },
      selectedAt: 42,
    });
    expect(sel.barIndex).toBe(1);
    expect(sel.selectedAt).toBe(42);
    expect(sel.trade?.id).toBe('e1');
    expect(lastSelectedTrade()?.trade?.side).toBe('long');
  });

  test('seriesSnapshotAtBar maps na to null and caps columns', () => {
    const series: Record<string, (number | null)[]> = {};
    for (let i = 0; i < INSPECT_SERIES_CAP + 3; i += 1) {
      series[`s${String(i).padStart(2, '0')}`] = [i, null];
    }
    const { snapshot, truncated } = seriesSnapshotAtBar(series, 1, INSPECT_SERIES_CAP);
    expect(truncated).toBe(true);
    expect(Object.keys(snapshot)).toHaveLength(INSPECT_SERIES_CAP);
    expect(snapshot.s00).toBeNull();
  });

  test('buildInspectTradePayload is scrubbed and marks missing selection', () => {
    expect(buildInspectTradePayload().available).toBe(false);
    rememberBarDebugLaunch({
      bars: [
        { time: 10, open: 1, high: 2, low: 0.5, close: 1.5 },
        { time: 20, open: 2, high: 3, low: 1, close: 2.5 },
      ],
      series: { close: [1.5, 2.5], secretish: [1, null] },
      stopOnEntry: true,
    });
    rememberSelectedTrade({
      barIndex: 1,
      selectedAt: 99,
      trade: { id: 't', kind: 'entry', barIndex: 1 },
    });
    const payload = buildInspectTradePayload({
      adapter: 'inline',
      lookahead: {
        tainted: true,
        static: true,
        hits: [{ kind: 'lookahead_on' }, { kind: 'security' }],
      },
    });
    expect(payload.available).toBe(true);
    expect(payload.barIndex).toBe(1);
    expect(payload.barTime).toBe(20);
    expect(payload.bar?.close).toBe(2.5);
    expect(payload.seriesSnapshot?.close).toBe(2.5);
    expect(payload.seriesSnapshot?.secretish).toBeNull();
    expect(payload.lookaheadStatic).toEqual({
      tainted: true,
      hitCount: 2,
      kinds: ['lookahead_on', 'security'],
    });
    expect(buildInspectTradePayload({ adapter: 'executable' }).adapterHint).toBe(
      'executable-weak-seek',
    );
  });
});
