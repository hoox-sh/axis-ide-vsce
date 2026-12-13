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
  classifyPickDataEditor,
  dataSourceChoices,
  dataSourceLabel,
  formatDataPickSummary,
  isDataTimeframe,
  planDataPickPersist,
  resolvePickDataTarget,
  timeframeSupportedByExchange,
  venueIdForSource,
} from './data-pick';

describe('data pick', () => {
  test('timeframe catalog matches common bars', () => {
    expect([...DATA_TIMEFRAMES]).toEqual(['1m', '5m', '15m', '1h', '4h', '1d']);
    expect(DATA_TIMEFRAME_CHOICES.map((item) => item.label)).toEqual([...DATA_TIMEFRAMES]);
    expect(DATA_TIMEFRAME_CHOICES.find((item) => item.label === '1d')?.description).toBe('1 day');
    expect(isDataTimeframe('1h')).toBe(true);
    expect(isDataTimeframe('2h')).toBe(false);
    expect(timeframeSupportedByExchange('coinbase', '4h')).toBe(false);
    expect(timeframeSupportedByExchange('coinbase', '1h')).toBe(true);
    expect(timeframeSupportedByExchange('bybit', '4h')).toBe(true);
    expect(timeframeSupportedByExchange('mock', '4h')).toBe(true);
    expect(timeframeSupportedByExchange('csv', '4h')).toBe(true);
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

describe('planDataPickPersist', () => {
  test('no editor is defaults; markdown and untitled editors are not charts', () => {
    expect(classifyPickDataEditor(null)).toEqual({ kind: 'defaults' });
    expect(classifyPickDataEditor(undefined)).toEqual({ kind: 'defaults' });
    expect(classifyPickDataEditor({ scheme: 'untitled', fsPath: 'a.pyne', languageId: 'pinescript' })).toEqual({
      kind: 'defaults',
    });
    expect(classifyPickDataEditor({ scheme: 'file', fsPath: '/w/readme.md', languageId: 'markdown' })).toEqual({
      kind: 'defaults',
    });
    expect(classifyPickDataEditor({ scheme: 'file', fsPath: '', languageId: 'pinescript' })).toEqual({
      kind: 'defaults',
    });
    expect(classifyPickDataEditor({ scheme: 'file', fsPath: '/w/rsi.pyne', languageId: 'pinescript' })).toEqual({
      kind: 'pine',
      pinePath: '/w/rsi.pyne',
    });
    expect(
      classifyPickDataEditor({ scheme: 'file', fsPath: '/w/notes.txt', languageId: 'pinescript' }),
    ).toEqual({ kind: 'pine', pinePath: '/w/notes.txt' });
    expect(classifyPickDataEditor({ scheme: 'file', fsPath: '/w/rsi.PINE' })).toEqual({
      kind: 'pine',
      pinePath: '/w/rsi.PINE',
    });
    expect(classifyPickDataEditor({ scheme: 'file', fsPath: '/w/rsi.axis.json', languageId: 'json' })).toEqual({
      kind: 'chart',
      chartPath: '/w/rsi.axis.json',
    });
  });

  test('resolvePickDataTarget prefers the editor, then the focused chart, then defaults', () => {
    const pine = { scheme: 'file', fsPath: '/w/rsi.pyne', languageId: 'pinescript' };
    const chart = { scheme: 'file', fsPath: '/w/rsi.axis.json' };
    expect(resolvePickDataTarget({ activeEditor: pine, activeChart: chart })).toEqual({
      kind: 'pine',
      pinePath: '/w/rsi.pyne',
    });
    expect(resolvePickDataTarget({ activeChart: chart })).toEqual({
      kind: 'chart',
      chartPath: '/w/rsi.axis.json',
    });
    expect(resolvePickDataTarget({})).toEqual({ kind: 'defaults' });
    expect(resolvePickDataTarget({ activeEditor: null, activeChart: null })).toEqual({
      kind: 'defaults',
    });
    expect(
      resolvePickDataTarget({
        activeEditor: { scheme: 'untitled', fsPath: 'Untitled-1', languageId: 'pinescript' },
      }),
    ).toEqual({ kind: 'defaults' });
    expect(
      resolvePickDataTarget({ activeChart: { scheme: 'untitled', fsPath: 'chart.axis.json' } }),
    ).toEqual({ kind: 'defaults' });
    expect(
      resolvePickDataTarget({ activeChart: { scheme: 'file', fsPath: '/w/notes.md' } }),
    ).toEqual({ kind: 'defaults' });
  });

  test('no editor + Sample writes mock and clears bars path', () => {
    const plan = planDataPickPersist({
      source: 'mock',
      symbol: 'ETH/USDT',
      interval: '5m',
      barsPath: 'old.csv',
    });
    expect(plan.chart).toBeUndefined();
    expect(plan.settings).toEqual([
      { section: 'axis.chart', key: 'symbol', value: 'ETH/USDT' },
      { section: 'axis.chart', key: 'interval', value: '5m' },
      { section: 'axis.chart', key: 'useMockBars', value: true },
      { section: 'axis.chart', key: 'barsPath', value: '' },
    ]);
    expect(plan.settings.some((write) => write.key === 'exchange')).toBe(false);
  });

  test('no editor + Bybit writes exchange and useMockBars false', () => {
    const plan = planDataPickPersist({
      source: 'bybit',
      symbol: '  ',
      interval: '',
      barsPath: 'stale.csv',
    });
    expect(plan.chart).toBeUndefined();
    expect(plan.settings).toContainEqual({ section: 'axis.chart', key: 'symbol', value: 'BTC/USDT' });
    expect(plan.settings).toContainEqual({ section: 'axis.chart', key: 'interval', value: '1m' });
    expect(plan.settings).toContainEqual({ section: 'axis.chart', key: 'useMockBars', value: false });
    expect(plan.settings).toContainEqual({ section: 'axis.datafeed', key: 'exchange', value: 'bybit' });
    expect(plan.settings).toContainEqual({ section: 'axis.chart', key: 'barsPath', value: '' });
    const coinbase = planDataPickPersist({ source: 'coinbase', symbol: 'BTC/USD', interval: '1h' });
    expect(coinbase.settings).toContainEqual({
      section: 'axis.datafeed',
      key: 'exchange',
      value: 'coinbase',
    });
    expect(coinbase.settings).toContainEqual({ section: 'axis.chart', key: 'barsPath', value: '' });
  });

  test('no editor + CSV stores the path and does not write a venue', () => {
    const plan = planDataPickPersist({
      source: 'csv',
      symbol: 'BTC/USDT',
      interval: '1m',
      barsPath: ' fixtures/sample-bars.csv ',
    });
    expect(plan.chart).toBeUndefined();
    expect(plan.settings).toContainEqual({
      section: 'axis.chart',
      key: 'barsPath',
      value: 'fixtures/sample-bars.csv',
    });
    expect(plan.settings.some((write) => write.section === 'axis.datafeed')).toBe(false);
    expect(plan.settings.some((write) => write.key === 'useMockBars')).toBe(false);
  });

  test('cancel writes nothing', () => {
    const plan = planDataPickPersist({
      cancelled: true,
      chartPath: '/w/rsi.axis.json',
      source: 'bybit',
      symbol: 'ETH/USDT',
      interval: '5m',
      barsPath: 'x.csv',
    });
    expect(plan.settings).toEqual([]);
    expect(plan.chart).toBeUndefined();
  });

  test('an active chart still updates that document', () => {
    const plan = planDataPickPersist({
      chartPath: ' /w/rsi.axis.json ',
      source: 'mock',
      symbol: 'ETH/USDT',
      interval: '15m',
      barsPath: 'old.csv',
    });
    expect(plan.chart?.path).toBe('/w/rsi.axis.json');
    const doc = applyDataPickToDoc(
      { ...defaultChartDocument(), symbol: 'BTC/USDT', interval: '1m', exchange: 'bybit', barsPath: 'old.csv' },
      plan.chart?.fields ?? {},
    );
    expect(doc.symbol).toBe('ETH/USDT');
    expect(doc.interval).toBe('15m');
    expect(doc.barsPath).toBe('');
    expect(doc.exchange).toBe('bybit');
    const csv = planDataPickPersist({
      chartPath: '/w/rsi.axis.json',
      source: 'csv',
      symbol: 'BTC/USDT',
      interval: '1h',
      barsPath: 'fixtures/sample-bars.csv',
    });
    expect(csv.chart?.fields).toEqual({
      symbol: 'BTC/USDT',
      interval: '1h',
      barsPath: 'fixtures/sample-bars.csv',
    });
    expect(csv.chart?.fields.exchange).toBeUndefined();
  });

  test('a missing source stores symbol and an explicit bars path only', () => {
    const bare = planDataPickPersist({ symbol: 'ETH/USDT', interval: '5m' });
    expect(bare.settings.map((write) => write.key)).toEqual(['symbol', 'interval']);
    expect(bare.chart).toBeUndefined();
    const pathOnly = planDataPickPersist({
      chartPath: '/w/a.axis.json',
      symbol: 'ETH/USDT',
      interval: '5m',
      barsPath: ' only.csv ',
    });
    expect(pathOnly.chart?.fields).toEqual({
      symbol: 'ETH/USDT',
      interval: '5m',
      barsPath: 'only.csv',
    });
    expect(pathOnly.settings.some((write) => write.key === 'useMockBars')).toBe(false);
    const emptyCsv = planDataPickPersist({ source: 'csv', symbol: 'BTC/USDT', interval: '1m' });
    expect(emptyCsv.settings).toContainEqual({ section: 'axis.chart', key: 'barsPath', value: '' });
  });

  test('a blank chart path does not invent a file', () => {
    const plan = planDataPickPersist({
      chartPath: '   ',
      source: 'mock',
      symbol: 'ETH/USDT',
      interval: '1m',
    });
    expect(plan.chart).toBeUndefined();
    expect(plan.settings.some((write) => write.key === 'useMockBars' && write.value === true)).toBe(true);
  });
});
