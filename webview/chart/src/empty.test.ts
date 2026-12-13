// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { emptyHintState, type EmptyHintInput } from './empty';

const base: EmptyHintInput = {
  barsReady: true,
  plotCount: 0,
  engineDrawingCount: 0,
  hasStrategy: false,
  hasDivergence: false,
  runBusy: false,
  hostError: false,
};

describe('emptyHintState', () => {
  test('shows on a settled chart with no content', () => {
    expect(emptyHintState(base).visible).toBe(true);
  });

  test('hides before bars settle', () => {
    expect(emptyHintState({ ...base, barsReady: false }).visible).toBe(false);
  });

  test('hides when any run content exists', () => {
    expect(emptyHintState({ ...base, plotCount: 1 }).visible).toBe(false);
    expect(emptyHintState({ ...base, engineDrawingCount: 1 }).visible).toBe(false);
    expect(emptyHintState({ ...base, hasStrategy: true }).visible).toBe(false);
    expect(emptyHintState({ ...base, hasDivergence: true }).visible).toBe(false);
  });

  test('hides while a run is in flight or an error is showing', () => {
    expect(emptyHintState({ ...base, runBusy: true }).visible).toBe(false);
    expect(emptyHintState({ ...base, hostError: true }).visible).toBe(false);
  });
});
