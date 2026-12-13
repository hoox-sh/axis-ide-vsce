// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { hostErrorHint } from './host-error';

describe('hostErrorHint', () => {
  test('HISTORY_FETCH gets a generic connection / Sample hint, not a venue', () => {
    const hint = hostErrorHint('HISTORY_FETCH');
    expect(hint).toContain('Bars unavailable');
    expect(hint).toContain('check the connection');
    expect(hint).toContain('Sample candles');
    expect(hint).not.toMatch(/Coinbase|Bybit|Pick Data/);
  });

  test('unknown codes have no hint', () => {
    expect(hostErrorHint('RUN_FAILED')).toBeUndefined();
    expect(hostErrorHint(undefined)).toBeUndefined();
  });
});
