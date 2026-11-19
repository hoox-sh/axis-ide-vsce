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
 * Shared data pick (symbol / timeframe / CSV, Sample, Coinbase, or Bybit)
 * applied to `*.axis.json`. CSV path is `barsPath` on the doc. Sample and
 * the venue stay in configuration (`useMockBars`, `axis.datafeed.exchange`).
 */

import type { AxisChartDocV1 } from '../editors/chart-document';
import type { VenueExchangeId } from './venue-exchange';

/** Timeframe quick-pick rows. `label` is the stored interval. */
export const DATA_TIMEFRAME_CHOICES = [
  { label: '1m', description: '1 minute' },
  { label: '5m', description: '5 minutes' },
  { label: '15m', description: '15 minutes' },
  { label: '1h', description: '1 hour' },
  { label: '4h', description: '4 hours' },
  { label: '1d', description: '1 day' },
] as const;

export const DATA_TIMEFRAMES = DATA_TIMEFRAME_CHOICES.map((item) => item.label);
export type DataTimeframe = (typeof DATA_TIMEFRAME_CHOICES)[number]['label'];

/** Quick-pick copy. Labels are the words a person sees — not setting names. */
export const DATA_PICK_COPY = {
  symbolTitle: 'Symbol',
  symbolPrompt: 'Symbol, such as BTC/USDT (pair form)',
  timeframeTitle: 'Timeframe',
  timeframePlaceholder: 'Choose a timeframe',
  sourceTitle: 'Bars',
  sourcePlaceholder: 'CSV, Sample, Coinbase, or Bybit',
  csvTitle: 'CSV',
  csvBrowseLabel: 'Browse for a CSV…',
  csvBrowseDescription: 'Pick a .csv file of candles',
} as const;

export type DataSourceId = 'csv' | 'mock' | 'coinbase' | 'bybit';

export interface DataSourceChoice {
  id: DataSourceId;
  label: string;
  description: string;
  detail?: string;
}

/** Bars source rows: CSV, Sample, Coinbase, Bybit. Pair form stays on the symbol step. */
export function dataSourceChoices(opts?: { barsPath?: string }): DataSourceChoice[] {
  const barsPath = opts?.barsPath?.trim() ?? '';
  return [
    {
      id: 'csv',
      label: 'CSV',
      description: barsPath ? barsPath : 'OHLCV file (time, open, high, low, close)',
    },
    { id: 'mock', label: 'Sample candles', description: 'Built-in sample bars' },
    {
      id: 'coinbase',
      label: 'Coinbase',
      description: 'Public candles. BTC/USD maps to BTC-USD.',
    },
    {
      id: 'bybit',
      label: 'Bybit',
      description: 'Public spot klines. BTC/USDT maps to BTCUSDT.',
    },
  ];
}

/** One source phrase for the confirmation line. */
export function dataSourceLabel(id: DataSourceId, barsPath?: string): string {
  if (id === 'csv') {
    const path = barsPath?.trim();
    return path ? `CSV ${path}` : 'CSV';
  }
  if (id === 'mock') return 'sample candles';
  if (id === 'coinbase') return 'Coinbase';
  return 'Bybit';
}

/** Venue id written when Pick Data chooses Coinbase or Bybit. */
export function venueIdForSource(id: DataSourceId): VenueExchangeId | undefined {
  if (id === 'coinbase' || id === 'bybit') return id;
  return undefined;
}

export function formatDataPickSummary(symbol: string, interval: string, source: string): string {
  return `${symbol} · ${interval} · ${source}`;
}

export interface DataPickFields {
  symbol?: string;
  exchange?: string;
  interval?: string;
  /** Set to a `.csv` path; empty string clears file bars. */
  barsPath?: string;
}

export function isDataTimeframe(value: string): value is DataTimeframe {
  return (DATA_TIMEFRAMES as readonly string[]).includes(value);
}

/** Merge picker fields onto a chart document. Empty strings are ignored. */
export function applyDataPickToDoc(
  doc: AxisChartDocV1,
  pick: DataPickFields,
): AxisChartDocV1 {
  const next: AxisChartDocV1 = { ...doc };
  if (typeof pick.symbol === 'string') {
    const symbol = pick.symbol.trim();
    if (symbol) next.symbol = symbol;
  }
  if (typeof pick.exchange === 'string') {
    const exchange = pick.exchange.trim().toLowerCase();
    if (exchange) next.exchange = exchange;
  }
  if (typeof pick.interval === 'string') {
    const interval = pick.interval.trim();
    if (interval) next.interval = interval;
  }
  if (typeof pick.barsPath === 'string') {
    next.barsPath = pick.barsPath.trim();
  }
  return next;
}
