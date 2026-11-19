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
 * Live candle venues for `axis.datafeed.exchange`.
 * Chart symbols stay pair-form. Each venue module maps that to its own id.
 *
 * A saved removed value (anything other than coinbase or bybit, including an
 * old exchange id) does not fetch. An empty setting means bybit.
 */

export const DEFAULT_VENUE_EXCHANGE = 'bybit';

/** Settings order. Desk nodes use CSV, Sample, Coinbase, Bybit. */
export const VENUE_EXCHANGE_CHOICES = [
  {
    id: 'coinbase',
    label: 'Coinbase',
    description: 'Public Exchange candles. BTC/USD maps to BTC-USD.',
  },
  {
    id: 'bybit',
    label: 'Bybit',
    description: 'Public spot klines. BTC/USDT maps to BTCUSDT.',
  },
] as const;

export type VenueExchangeId = (typeof VENUE_EXCHANGE_CHOICES)[number]['id'];

export const VENUE_EXCHANGE_IDS: readonly VenueExchangeId[] = VENUE_EXCHANGE_CHOICES.map(
  (row) => row.id,
);

export function isVenueExchangeId(id: string): id is VenueExchangeId {
  return (VENUE_EXCHANGE_IDS as readonly string[]).includes(id);
}

/**
 * Lowercase + trim. Empty → {@link DEFAULT_VENUE_EXCHANGE}.
 * Removed ids pass through so the caller can refuse to fetch them.
 */
export function normalizeVenueExchange(
  id: string | undefined | null,
  fallback: string = DEFAULT_VENUE_EXCHANGE,
): string {
  const raw = String(id ?? '')
    .trim()
    .toLowerCase();
  if (raw) return raw;
  const fb = String(fallback ?? '')
    .trim()
    .toLowerCase();
  return fb || DEFAULT_VENUE_EXCHANGE;
}

/**
 * `axis.datafeed.source` is not a setting. A leftover saved value is empty,
 * so live candles follow `axis.datafeed.exchange`. Does not revive sidecar.
 */
export function legacyDatafeedSource(_value: unknown): '' {
  return '';
}

export type NativeVenueChoice =
  | { kind: 'venue'; id: VenueExchangeId }
  | { kind: 'sample' };

/**
 * Live venue after CSV and Sample are already ruled out.
 * The exchange **setting** decides. A chart document's exchange field is a
 * series label and is not read here.
 * Saved source other than empty or the old `venue` flag does not fetch.
 */
export function selectNativeVenue(input: {
  settingExchange?: string | null;
  datafeedSource?: string | null;
}): NativeVenueChoice {
  const source = String(input.datafeedSource ?? '')
    .trim()
    .toLowerCase();
  if (source && source !== 'venue') return { kind: 'sample' };
  const setting = String(input.settingExchange ?? '')
    .trim()
    .toLowerCase();
  if (!setting) return { kind: 'venue', id: DEFAULT_VENUE_EXCHANGE };
  if (setting === 'coinbase' || setting === 'bybit') return { kind: 'venue', id: setting };
  return { kind: 'sample' };
}
