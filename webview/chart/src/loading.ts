// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Loading-overlay view model for the chart webview.
 *
 * The overlay covers the chart stage only until the first bars paint.
 * A run in flight uses the status chip, not this veil. Pure decision logic
 * lives here so it is unit-testable without a DOM; main.ts applies the result
 * to #chart-loading.
 */

import { applyPlotWindow } from './state';

export interface LoadingOverlayState {
  /** True while the overlay should cover the chart stage. */
  visible: boolean;
  /** Short status text for assistive tech; empty string when hidden. */
  label: string;
}

export const LOADING_LABEL_BARS = 'Loading chart';
/** Kept for callers that name the run. The overlay does not use it. */
export const LOADING_LABEL_RUN = 'Running script';

/**
 * Decide overlay visibility. A run must not cover the plot (`runBusy` is
 * ignored here). Bars loading only matters until the first chart.full /
 * host.error clears the flag.
 */
export function loadingOverlayState(barsReady: boolean, _runBusy: boolean): LoadingOverlayState {
  if (!barsReady) return { visible: true, label: LOADING_LABEL_BARS };
  return { visible: false, label: '' };
}

/**
 * Value the data window shows at `index`. Same window the line uses
 * (`applyPlotWindow`: positive offset moves a value to a later index).
 * `[10, 20]` with `offset` 1 is `[null, 10]`, so bar 1 is 10, not the raw 20.
 */
export function dataWindowPlotValue(
  values: readonly (number | null)[],
  index: number,
  offset?: number,
  showLast?: number,
): number | null {
  const windowed = applyPlotWindow(values, offset, showLast);
  if (!Number.isFinite(index) || index < 0 || index >= windowed.length) return null;
  const value = windowed[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Live-safe drops engine drawings. User drawings are not this list. */
export function engineDrawingsForView<T>(
  liveSafe: boolean,
  tainted: boolean,
  drawings: readonly T[],
): T[] {
  if (liveSafe && tainted) return [];
  return [...drawings];
}
