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
import { defaultChartDocument } from '../editors/chart-document';
import {
  DATA_TIMEFRAMES,
  DATA_TIMEFRAME_CHOICES,
  applyDataPickToDoc,
  dataSourceChoices,
  dataSourceLabel,
  formatDataPickSummary,
  isDataTimeframe,
  venueIdForSource,
} from './data-pick';

describe('data pick', () => {
  test('timeframe catalog matches common bars', () => {
    expect([...DATA_TIMEFRAMES]).toEqual(['1m', '5m', '15m', '1h', '4h', '1d']);
    expect(DATA_TIMEFRAME_CHOICES.map((item) => item.label)).toEqual([...DATA_TIMEFRAMES]);
    expect(DATA_TIMEFRAME_CHOICES.find((item) => item.label === '1d')?.description).toBe('1 day');
    expect(isDataTimeframe('1h')).toBe(true);
    expect(isDataTimeframe('2h')).toBe(false);
    expect(isDataTimeframe('')).toBe(false);
  });

  test('source choices are CSV, Sample, Coinbase, and Bybit', () => {
    const choices = dataSourceChoices({ barsPath: 'fixtures/sample-bars.csv' });
    expect(choices.map((item) => item.label)).toEqual([
      'CSV',
      'Sample candles',
      'Coinbase',
      'Bybit',
    ]);
    expect(choices.map((item) => item.id)).toEqual(['csv', 'mock', 'coinbase', 'bybit']);
    expect(choices[0]?.description).toBe('fixtures/sample-bars.csv');
    expect(choices[2]?.description).toContain('BTC/USD');
    expect(choices[3]?.description).toContain('BTCUSDT');
    const empty = dataSourceChoices();
    expect(empty[0]?.description).toContain('OHLCV');
    expect(dataSourceLabel('mock')).toBe('sample candles');
    expect(dataSourceLabel('coinbase')).toBe('Coinbase');
    expect(dataSourceLabel('bybit')).toBe('Bybit');
    expect(dataSourceLabel('csv', ' fixtures/sample-bars.csv ')).toBe('CSV fixtures/sample-bars.csv');
    expect(dataSourceLabel('csv', '  ')).toBe('CSV');
    expect(venueIdForSource('coinbase')).toBe('coinbase');
    expect(venueIdForSource('bybit')).toBe('bybit');
    expect(venueIdForSource('csv')).toBeUndefined();
    expect(venueIdForSource('mock')).toBeUndefined();
    expect(formatDataPickSummary('BTC/USDT', '1h', 'sample candles')).toBe(
      'BTC/USDT · 1h · sample candles',
    );
    const blob = JSON.stringify(choices);
    expect(blob.toLowerCase()).not.toMatch(/ccxt|sidecar|binance|local feed/);
  });

  test('applyDataPickToDoc merges non-empty fields and lowercases exchange', () => {
    const base = defaultChartDocument();
    const next = applyDataPickToDoc(base, {
      symbol: ' ETH/USDT ',
      exchange: 'OKX',
      interval: '5m',
    });
    expect(next.symbol).toBe('ETH/USDT');
    expect(next.exchange).toBe('okx');
    expect(next.interval).toBe('5m');
    expect(base.symbol).toBe('');
  });

  test('applyDataPickToDoc ignores empty / missing fields', () => {
    const base = { ...defaultChartDocument(), symbol: 'BTC/USDT', interval: '1m' };
    const next = applyDataPickToDoc(base, { symbol: '  ', exchange: '', interval: undefined });
    expect(next.symbol).toBe('BTC/USDT');
    expect(next.exchange).toBe(base.exchange);
    expect(next.interval).toBe('1m');
  });

  test('applyDataPickToDoc writes and clears barsPath', () => {
    const withPath = applyDataPickToDoc(defaultChartDocument(), { barsPath: ' fixtures/sample-bars.csv ' });
    expect(withPath.barsPath).toBe('fixtures/sample-bars.csv');
    const cleared = applyDataPickToDoc(withPath, { barsPath: '' });
    expect(cleared.barsPath).toBe('');
  });
});
