// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Host-error hint copy.
 *
 * The in-chart error chip must not assume a venue: `HISTORY_FETCH` fires for
 * Coinbase, Bybit, CSV, and transient connection failures alike. Return a
 * generic recovery hint instead of naming an exchange. Pure so it is testable
 * without a DOM.
 */

/** Recovery hint for `host.error.code`; undefined when the code has no hint. */
export function hostErrorHint(code: string | undefined): string | undefined {
  if (code === 'HISTORY_FETCH') {
    return 'Bars unavailable — check the connection, or use Sample candles.';
  }
  return undefined;
}
