// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Loading-overlay view model for the chart webview.
 *
 * The overlay covers the chart stage while (a) the first bars paint has not
 * completed after a handshake, or (b) a run is in flight. Pure decision logic
 * lives here so it is unit-testable without a DOM; main.ts applies the result
 * to #chart-loading.
 */

export interface LoadingOverlayState {
  /** True while the overlay should cover the chart stage. */
  visible: boolean;
  /** Short status text for assistive tech; empty string when hidden. */
  label: string;
}

export const LOADING_LABEL_BARS = 'Loading chart';
export const LOADING_LABEL_RUN = 'Running script';

/**
 * Decide overlay visibility. A run in flight wins the label (the user cares
 * about the run, not the bars). Bars loading only matters until the first
 * chart.full / host.error clears the flag.
 */
export function loadingOverlayState(barsReady: boolean, runBusy: boolean): LoadingOverlayState {
  if (runBusy) return { visible: true, label: LOADING_LABEL_RUN };
  if (!barsReady) return { visible: true, label: LOADING_LABEL_BARS };
  return { visible: false, label: '' };
}
