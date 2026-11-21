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
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_VENUE_EXCHANGE,
  VENUE_EXCHANGE_CHOICES,
  VENUE_EXCHANGE_IDS,
  isVenueExchangeId,
  legacyDatafeedSource,
  normalizeVenueExchange,
  selectNativeVenue,
} from './venue-exchange';

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...tsFiles(path));
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path);
  }
  return out;
}

describe('venue-exchange catalog', () => {
  test('defaults to bybit and lists coinbase + bybit', () => {
    expect(DEFAULT_VENUE_EXCHANGE).toBe('bybit');
    expect([...VENUE_EXCHANGE_IDS]).toEqual(['coinbase', 'bybit']);
    expect(VENUE_EXCHANGE_CHOICES.map((r) => r.id)).toEqual(['coinbase', 'bybit']);
    expect(isVenueExchangeId('coinbase')).toBe(true);
    expect(isVenueExchangeId('bybit')).toBe(true);
    expect(isVenueExchangeId('binance')).toBe(false);
    expect(isVenueExchangeId('okx')).toBe(false);
  });

  test('normalizeVenueExchange lowercases, trims, and falls back without rewriting removed ids', () => {
    expect(normalizeVenueExchange(' Bybit ')).toBe('bybit');
    expect(normalizeVenueExchange('')).toBe('bybit');
    expect(normalizeVenueExchange(undefined)).toBe('bybit');
    expect(normalizeVenueExchange(null, 'coinbase')).toBe('coinbase');
    expect(normalizeVenueExchange('  ', 'COINBASE')).toBe('coinbase');
    expect(normalizeVenueExchange('binance')).toBe('binance');
    expect(normalizeVenueExchange('  ', '  ')).toBe('bybit');
  });

  test('a leftover datafeed source is empty', () => {
    expect(legacyDatafeedSource('sidecar')).toBe('');
    expect(legacyDatafeedSource('venue')).toBe('');
    expect(legacyDatafeedSource('')).toBe('');
    expect(legacyDatafeedSource(undefined)).toBe('');
    expect(legacyDatafeedSource(1)).toBe('');
  });

  test('removed settings resolve to Sample; empty exchange is bybit', () => {
    expect(selectNativeVenue({ settingExchange: 'bybit' })).toEqual({ kind: 'venue', id: 'bybit' });
    expect(selectNativeVenue({ settingExchange: ' Coinbase ' })).toEqual({
      kind: 'venue',
      id: 'coinbase',
    });
    expect(selectNativeVenue({ datafeedSource: 'venue', settingExchange: 'bybit' })).toEqual({
      kind: 'venue',
      id: 'bybit',
    });
    expect(selectNativeVenue({})).toEqual({ kind: 'venue', id: 'bybit' });
    expect(selectNativeVenue({ datafeedSource: 'sidecar', settingExchange: 'bybit' })).toEqual({
      kind: 'sample',
    });
    expect(selectNativeVenue({ settingExchange: 'binance' })).toEqual({ kind: 'sample' });
    expect(selectNativeVenue({ settingExchange: 'okx' })).toEqual({ kind: 'sample' });
    expect(selectNativeVenue({ datafeedSource: 'feed', settingExchange: '' })).toEqual({
      kind: 'sample',
    });
  });

  test('package.json axis.datafeed.exchange enum is coinbase | bybit and source is not sidecar', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dir, '../../package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>;
      contributes?: {
        configuration?: Array<{
          properties?: Record<
            string,
            {
              default?: unknown;
              enum?: string[];
              enumDescriptions?: string[];
              markdownDescription?: string;
            }
          >;
        }>;
      };
    };
    const props = Object.assign(
      {},
      ...(pkg.contributes?.configuration ?? []).map((b) => b.properties ?? {}),
    );
    const exchange = props['axis.datafeed.exchange'];
    expect(props['axis.datafeed.source']).toBeUndefined();
    expect(exchange?.default).toBe('bybit');
    expect(exchange?.enum).toEqual(['coinbase', 'bybit']);
    expect(exchange?.enum).toEqual([...VENUE_EXCHANGE_IDS]);
    expect(props['axis.datafeed.url']).toBeUndefined();
    expect(pkg.dependencies?.ccxt).toBeUndefined();
    const md = exchange?.markdownDescription ?? '';
    expect(md).toBe(
      'Venue for live bars, used when `axis.chart.useMockBars` is `false` and the chart file sets no `barsPath` CSV. `bybit` (default): Bybit v5 public spot klines (`BTC/USDT` → `BTCUSDT`). `coinbase`: Coinbase Exchange public candles (`BTC/USD` → `BTC-USD`); 4h is not offered. Pair-form symbols. The sidebar flowchart sets this.',
    );
    expect(md).not.toMatch(/ccxt|sidecar|binance|local feed/i);
    const enums = (exchange?.enumDescriptions ?? []).join('\n');
    expect(enums).toMatch(/Coinbase/);
    expect(enums).toMatch(/Bybit/);
    expect(existsSync(join(import.meta.dir, '../ccxt-ambient.d.ts'))).toBe(false);
    const root = join(import.meta.dir, '..');
    for (const file of tsFiles(root)) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/from ['"]ccxt['"]|import\(['"]ccxt['"]\)|fetchHistorical\(/);
    }
  });
});
