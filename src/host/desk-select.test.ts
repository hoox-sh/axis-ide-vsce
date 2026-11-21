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

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DESK_ENGINE_SETUP_COMMAND,
  DESK_PICK_DATA_COMMAND,
  DESK_SELECT_COMMAND,
  DESK_SET_PRO_KEY_COMMAND,
  deskNodeHref,
  deskSelectArg,
  deskSelectHref,
  planDeskSelect,
  type DeskSelectContext,
} from './desk-select';

const ready: DeskSelectContext = {
  localProvisioned: true,
  allowPyodide: true,
  resolvedEngine: 'server',
};

describe('planDeskSelect', () => {
  test('sample sets mock true; coinbase and bybit set the venue; server sets mode', () => {
    expect(planDeskSelect('sample', ready).writes).toEqual([
      { section: 'axis.chart', key: 'useMockBars', value: true },
    ]);
    expect(planDeskSelect('sample', ready).command).toBeUndefined();

    const coinbase = planDeskSelect('coinbase', ready);
    expect(coinbase.command).toBeUndefined();
    expect(coinbase.writes).toEqual([
      { section: 'axis.chart', key: 'useMockBars', value: false },
      { section: 'axis.datafeed', key: 'exchange', value: 'coinbase' },
    ]);

    const bybit = planDeskSelect('bybit', ready);
    expect(bybit.writes).toEqual([
      { section: 'axis.chart', key: 'useMockBars', value: false },
      { section: 'axis.datafeed', key: 'exchange', value: 'bybit' },
    ]);

    expect(planDeskSelect('server', ready)).toEqual({
      writes: [{ section: 'axis.engine', key: 'mode', value: 'server' }],
    });
  });

  test('unknown returns no writes', () => {
    for (const id of ['', 'mock', 'edge', 'sidecar', 'binance', 'auto', 'nope']) {
      const plan = planDeskSelect(id, ready);
      expect(plan.writes).toEqual([]);
      expect(plan.command).toBeUndefined();
    }
  });

  test('local unprovisioned returns the setup command instead of a mode write', () => {
    const plan = planDeskSelect('local', { ...ready, localProvisioned: false });
    expect(plan.writes).toEqual([]);
    expect(plan.command).toBe(DESK_ENGINE_SETUP_COMMAND);
    expect(planDeskSelect('local', ready)).toEqual({
      writes: [{ section: 'axis.engine', key: 'mode', value: 'local' }],
    });
  });

  test('pyodide writes only when allowed; csv and pro are commands', () => {
    expect(planDeskSelect('pyodide', { ...ready, allowPyodide: false })).toEqual({
      writes: [],
    });
    expect(planDeskSelect('pyodide', ready)).toEqual({
      writes: [{ section: 'axis.engine', key: 'mode', value: 'pyodide' }],
    });
    expect(planDeskSelect('csv', ready)).toEqual({
      writes: [],
      command: DESK_PICK_DATA_COMMAND,
    });
    expect(planDeskSelect('pro', ready)).toEqual({
      writes: [],
      command: DESK_SET_PRO_KEY_COMMAND,
    });
    expect(planDeskSelect('pro', { ...ready, resolvedEngine: 'local' })).toEqual({
      writes: [{ section: 'axis.engine', key: 'mode', value: 'server' }],
      command: DESK_SET_PRO_KEY_COMMAND,
    });
    expect(planDeskSelect('pro', { ...ready, resolvedEngine: 'pyodide' }).writes).toEqual([
      { section: 'axis.engine', key: 'mode', value: 'server' },
    ]);
  });
});

describe('desk select hrefs', () => {
  test('query is a JSON array of one closed id', () => {
    const href = deskSelectHref('sample');
    expect(href).toBe(
      `command:${DESK_SELECT_COMMAND}?${encodeURIComponent(JSON.stringify(['sample']))}`,
    );
    expect(href).toBe('command:axis.desk.select?%5B%22sample%22%5D');
    expect(JSON.parse(decodeURIComponent(href.split('?')[1] ?? ''))).toEqual(['sample']);
  });

  test('node hrefs stay on the closed table', () => {
    const open = { localProvisioned: true, allowPyodide: true };
    const shut = { localProvisioned: false, allowPyodide: false };
    expect(deskNodeHref('mock', open)).toBe(deskSelectHref('sample'));
    expect(deskNodeHref('coinbase', open)).toBe(deskSelectHref('coinbase'));
    expect(deskNodeHref('bybit', open)).toBe(deskSelectHref('bybit'));
    expect(deskNodeHref('server', open)).toBe(deskSelectHref('server'));
    expect(deskNodeHref('local', open)).toBe(deskSelectHref('local'));
    expect(deskNodeHref('pro', open)).toBe(deskSelectHref('pro'));
    expect(deskNodeHref('pyodide', open)).toBe(deskSelectHref('pyodide'));
    expect(deskNodeHref('csv', open)).toBe(`command:${DESK_PICK_DATA_COMMAND}`);
    expect(deskNodeHref('local', shut)).toBe(`command:${DESK_ENGINE_SETUP_COMMAND}`);
    expect(deskNodeHref('pyodide', shut)).toBeUndefined();
    expect(deskNodeHref('edge', open)).toBeUndefined();
    expect(deskNodeHref('sample', open)).toBeUndefined();
    expect(deskNodeHref('not-a-node', open)).toBeUndefined();
    expect(deskNodeHref('server?x', open)).toBeUndefined();
    expect(deskSelectArg('bybit')).toBe('bybit');
    expect(deskSelectArg(['coinbase'])).toBe('coinbase');
    expect(deskSelectArg(['coinbase', 'bybit'])).toBe('');
    expect(deskSelectArg(1)).toBe('');
    expect(deskSelectArg(undefined)).toBe('');
    expect(deskSelectArg({ id: 'server' })).toBe('');
  });
});

describe('package.json datafeed source', () => {
  test('package.json does not contribute axis.datafeed.source', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dir, '../../package.json'), 'utf8'),
    ) as {
      contributes?: { configuration?: Array<{ properties?: Record<string, unknown> }> };
    };
    const props = Object.assign(
      {},
      ...(pkg.contributes?.configuration ?? []).map((block) => block.properties ?? {}),
    );
    expect(props['axis.datafeed.source']).toBeUndefined();
    expect(props['axis.chart.useMockBars']).toMatchObject({
      markdownDescription:
        'Default `true`: chart and run use built-in Sample candles (no network). Set `false` to load bars from the CSV at `barsPath` when the chart file sets one, otherwise live public candles from `axis.datafeed.exchange`. Venue failures error the chart/run; they never silently fall back to Sample. Toggle via the sidebar flowchart or Pick Data.',
    });
    expect(props['axis.datafeed.exchange']).toMatchObject({
      markdownDescription:
        'Venue for live bars, used when `axis.chart.useMockBars` is `false` and the chart file sets no `barsPath` CSV. `bybit` (default): Bybit v5 public spot klines (`BTC/USDT` → `BTCUSDT`). `coinbase`: Coinbase Exchange public candles (`BTC/USD` → `BTC-USD`); 4h is not offered. Pair-form symbols. The sidebar flowchart sets this.',
    });
  });
});
