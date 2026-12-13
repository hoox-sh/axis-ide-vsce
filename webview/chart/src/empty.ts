// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Empty-chart hint view model.
 *
 * A fresh chart paints sample candles but has no plots. Until the first run
 * paints something, show a short "run a script" hint over the stage. The hint
 * must never cover content (plots, engine drawings, a strategy, divergence
 * markers) or a run/error state. Pure so it is testable without a DOM.
 */

export interface EmptyHintInput {
  /** True once the first chart.full / host.error settled the bars. */
  barsReady: boolean;
  plotCount: number;
  /** Engine line/label/box/table drawings count as content. */
  engineDrawingCount: number;
  hasStrategy: boolean;
  hasDivergence: boolean;
  runBusy: boolean;
  hostError: boolean;
}

export interface EmptyHintState {
  visible: boolean;
}

export function emptyHintState(input: EmptyHintInput): EmptyHintState {
  const hasContent =
    input.plotCount > 0 ||
    input.engineDrawingCount > 0 ||
    input.hasStrategy ||
    input.hasDivergence;
  return {
    visible: input.barsReady && !hasContent && !input.runBusy && !input.hostError,
  };
}
