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

type ConfigProps = Record<
  string,
  { default?: unknown; markdownDescription?: string; enum?: string[] }
>;

function packageConfigProps(): ConfigProps {
  const pkg = JSON.parse(
    readFileSync(join(import.meta.dir, '../../package.json'), 'utf8'),
  ) as {
    contributes?: { configuration?: Array<{ properties?: ConfigProps }> };
  };
  const blocks = pkg.contributes?.configuration ?? [];
  const out: ConfigProps = {};
  for (const block of blocks) {
    Object.assign(out, block.properties ?? {});
  }
  return out;
}

describe('first-plot packaged defaults', () => {
  test('useMockBars defaults true; exchange enum is coinbase | bybit; source is not contributed', () => {
    const props = packageConfigProps();
    expect(props['axis.chart.useMockBars']?.default).toBe(true);
    expect(props['axis.datafeed.source']).toBeUndefined();
    expect(props['axis.datafeed.exchange']?.default).toBe('bybit');
    expect(props['axis.datafeed.exchange']?.enum).toEqual(['coinbase', 'bybit']);
    expect(props['axis.datafeed.url']).toBeUndefined();
  });

  test('settings copy states the default and the effect of each toggle', () => {
    const props = packageConfigProps();
    const mockMd = props['axis.chart.useMockBars']?.markdownDescription ?? '';
    const exchangeMd = props['axis.datafeed.exchange']?.markdownDescription ?? '';
    expect(mockMd).toBe(
      'Default `true`: chart and run use built-in Sample candles (no network). Set `false` to load bars from the CSV at `barsPath` when the chart file sets one, otherwise live public candles from `axis.datafeed.exchange`. Venue failures error the chart/run; they never silently fall back to Sample. Toggle via the sidebar flowchart or Pick Data.',
    );
    expect(exchangeMd).toBe(
      'Venue for live bars, used when `axis.chart.useMockBars` is `false` and the chart file sets no `barsPath` CSV. `bybit` (default): Bybit v5 public spot klines (`BTC/USDT` → `BTCUSDT`). `coinbase`: Coinbase Exchange public candles (`BTC/USD` → `BTC-USD`); 4h is not offered. Pair-form symbols. The sidebar flowchart sets this.',
    );
    expect(mockMd).not.toMatch(/ccxt|sidecar|binance|local feed/i);
    expect(exchangeMd).not.toMatch(/ccxt|sidecar|binance|local feed/i);
  });
});
