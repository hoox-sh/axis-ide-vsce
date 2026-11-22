// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import {
  LOADING_LABEL_BARS,
  dataWindowPlotValue,
  engineDrawingsForView,
  loadingOverlayState,
} from './loading';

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

  test('a run does not cover the stage once bars are ready', () => {
    expect(loadingOverlayState(true, true)).toEqual({ visible: false, label: '' });
  });

  test('first bars still cover the stage when a run is also in flight', () => {
    expect(loadingOverlayState(false, true)).toEqual({
      visible: true,
      label: LOADING_LABEL_BARS,
    });
  });
});

describe('data window plot window', () => {
  test('offset 1 shows the shifted value, not the raw slot', () => {
    expect(dataWindowPlotValue([10, 20], 1, 1)).toBe(10);
    expect(dataWindowPlotValue([10, 20], 0, 1)).toBe(null);
  });

  test('show_last blanks bars outside the kept tail', () => {
    expect(dataWindowPlotValue([10, 20, 30, 40], 1, 0, 2)).toBe(null);
    expect(dataWindowPlotValue([10, 20, 30, 40], 3, 0, 2)).toBe(40);
  });
});

describe('live-safe engine drawings', () => {
  test('tainted live-safe passes no engine drawings', () => {
    expect(engineDrawingsForView(true, true, [{ type: 'line' }])).toEqual([]);
  });

  test('keeps engine drawings when live-safe is off or the script is clean', () => {
    const drawings = [{ type: 'label' }];
    expect(engineDrawingsForView(false, true, drawings)).toEqual(drawings);
    expect(engineDrawingsForView(true, false, drawings)).toEqual(drawings);
  });
});
