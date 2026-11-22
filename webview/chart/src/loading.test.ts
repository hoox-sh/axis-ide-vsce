// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { LOADING_LABEL_BARS, LOADING_LABEL_RUN, loadingOverlayState } from './loading';

describe('loadingOverlayState', () => {
  test('hidden once bars are ready and no run is in flight', () => {
    expect(loadingOverlayState(true, false)).toEqual({ visible: false, label: '' });
  });

  test('visible while the first bars have not painted yet', () => {
    expect(loadingOverlayState(false, false)).toEqual({
      visible: true,
      label: LOADING_LABEL_BARS,
    });
  });

  test('visible while a run is in flight even with bars ready', () => {
    expect(loadingOverlayState(true, true)).toEqual({
      visible: true,
      label: LOADING_LABEL_RUN,
    });
  });

  test('run label wins over the bars label when both apply', () => {
    expect(loadingOverlayState(false, true)).toEqual({
      visible: true,
      label: LOADING_LABEL_RUN,
    });
  });
});
