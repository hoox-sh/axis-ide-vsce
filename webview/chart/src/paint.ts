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
 * Lightweight Charts paint for the chart webview (KD-10 P0–P1).
 * Bundled locally — CSP connect-src none; no CDN.
 */

import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesPrimitive,
  type SeriesMarker,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  FillBandPrimitive,
  fillBandAnchorPoints,
  fillBandSegments,
  type FillBandSample,
  type FillBandSegment,
} from './fill-band';
import type {
  ChartBar,
  ChartPaneTarget,
  ChartPlotLine,
  ChartViewState,
  StrategyView,
} from './state';
import { applyPlotWindow, plotTimeAt } from './state';

/**
 * Strategy markers and the script-plot rotation. Not price candles.
 * Plot overlays that carry a script color do not read these.
 */
const AXIS_UP = '#aad94c';
const AXIS_DOWN = '#f07178';
const AXIS_ACCENT = '#8b9cff';
const AXIS_WARN = '#ffb454';

/**
 * PWA Classic candle pack (`PRESET_CLASSIC`, id `classic`).
 * Price candles and volume only. `AXIS_ACCENT` stays the plot accent.
 */
export const CLASSIC_PRICE_CANDLE = {
  upColor: '#2f9e90',
  downColor: '#e0706c',
  borderVisible: true,
  borderUpColor: '#2f9e90',
  borderDownColor: '#e0706c',
  wickUpColor: '#288c80',
  wickDownColor: '#c8625e',
} as const;

const CLASSIC_VOLUME_UP = 'rgba(47, 158, 144, 0.40)';
const CLASSIC_VOLUME_DOWN = 'rgba(224, 112, 108, 0.40)';

const PLOT_COLORS = [
  AXIS_ACCENT,
  '#39bae6',
  AXIS_UP,
  AXIS_WARN,
  AXIS_DOWN,
  '#59c2ff',
];

/** Layout options — TradingView attribution logo off (VSIX NOTICE already ships). */
/**
 * Canvas scale text. A `var(...)` string is not a canvas color — LWC would
 * keep the dark default and the axis would disappear on the void chart.
 */
export function chartLayoutOptions(textColor = '#bfbdb6'): {
  background: { type: ColorType; color: string };
  textColor: string;
  attributionLogo: false;
} {
  return {
    background: { type: ColorType.Solid, color: 'transparent' },
    textColor,
    attributionLogo: false,
  };
}

function resolvedTextColor(host: HTMLElement): string {
  try {
    const color = getComputedStyle(host).color.trim();
    if (color && !color.includes('var(') && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
      return color;
    }
  } catch {
    // detached host
  }
  return '#bfbdb6';
}

export interface ChartCrosshairSample {
  bar: ChartBar | null;
  plots: Array<{ id: string; value: number | null }>;
}

export type SubpaneId = 'volume' | 'oscillator';

export interface ChartSubpaneState {
  volume: boolean;
  oscillator: boolean;
  collapsed: Record<SubpaneId, boolean>;
  volumeIndex: number | null;
  oscillatorIndex: number | null;
}

export interface ChartPainter {
  apply(state: ChartViewState): void;
  dispose(): void;
  /** LWC chart API when paint mounted; null on stub path. */
  getChart(): IChartApi | null;
  /** Candlestick series when paint mounted; null on stub path. */
  getSeries(): ISeriesApi<'Candlestick'> | null;
  /** Subscribe to visible-range changes (overlay redraw). Returns disposer. */
  onVisibleRangeChange(cb: () => void): () => void;
  setPlotVisible(id: string, visible: boolean): void;
  lastSample(): ChartCrosshairSample;
  onCrosshair(cb: (sample: ChartCrosshairSample) => void): () => void;
  /** Current volume / oscillator pane presence + collapse flags. */
  subpaneState(): ChartSubpaneState;
  /** Collapse or expand a subpane (stretchFactor). No-op when the pane is absent. */
  setSubpaneCollapsed(id: SubpaneId, collapsed: boolean): void;
  toggleSubpaneCollapsed(id: SubpaneId): void;
}

function toCandleData(bars: ChartBar[]) {
  return bars.map((b) => ({
    time: b.time as UTCTimestamp,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
  }));
}

type OverlaySeries =
  | ISeriesApi<'Line'>
  | ISeriesApi<'Histogram'>
  | ISeriesApi<'Area'>
  | ISeriesApi<'Bar'>
  | ISeriesApi<'Candlestick'>;

function seriesKindKey(plot: ChartPlotLine, suffix = ''): string {
  return suffix ? `${plot.id}::${plot.kind}::${suffix}` : `${plot.id}::${plot.kind}`;
}

/** One `chart.full` study. Callers pass script name + overlay; no extra message type. */
export type StudyPaneContext = {
  scriptName?: string;
  /** `false` puts ordinary plots on the oscillator pane. Omitted keeps today's rule. */
  overlay?: boolean;
  /**
   * Set when some other plot in this study already needs the oscillator pane
   * (title/id match). `hline` follows. Other kinds do not.
   */
  oscillatorPane?: boolean;
};

function matchesOscillatorName(raw: string | undefined): boolean {
  if (!raw) return false;
  return OSC_ID_RE.test(raw.trim());
}

function matchesVolumeName(raw: string | undefined): boolean {
  if (!raw) return false;
  return VOLUME_ID_RE.test(raw.trim());
}

/**
 * Sibling oscillator plots open the oscillator pane so RSI 30/70 hlines follow
 * even when the script name was omitted and the series id is `plot`.
 */
function studyPaneContextFor(
  plots: ChartPlotLine[],
  study?: StudyPaneContext,
): StudyPaneContext | undefined {
  if (!study && plots.length === 0) return study;
  const base: StudyPaneContext = study ?? {};
  if (base.overlay === false || matchesOscillatorName(base.scriptName) || base.oscillatorPane) {
    return study ?? base;
  }
  for (const plot of plots) {
    if (plot.kind === 'bgcolor' || plot.kind === 'barcolor' || plot.kind === 'shape' || plot.kind === 'hline') {
      continue;
    }
    if (plot.id === EQUITY_PLOT_ID) continue;
    if (matchesOscillatorName(plot.id) || matchesOscillatorName(plot.title)) {
      return { ...base, oscillatorPane: true };
    }
  }
  return study;
}

/** Pine `plot.linestyle_*` / `hline.style_*` → LWC LineStyle. */
export function mapPlotLineStyle(
  linestyle?: string,
  fallback: LineStyle = LineStyle.Solid,
): LineStyle {
  const raw = String(linestyle ?? '')
    .toLowerCase()
    .trim();
  if (!raw) return fallback;
  const leaf = raw.replace(/^.*\./, '').replace(/^linestyle_/, '').replace(/^style_/, '');
  if (leaf.includes('sparse')) return LineStyle.SparseDotted;
  if (leaf.includes('large')) return LineStyle.LargeDashed;
  if (leaf.includes('dot')) return LineStyle.Dotted;
  if (leaf.includes('dash')) return LineStyle.Dashed;
  if (leaf.includes('solid')) return LineStyle.Solid;
  return fallback;
}

const EQUITY_PLOT_ID = '__equity';
const EQUITY_SCALE = 'equity';
const VOLUME_BARS_ID = '__volume_bars';
/** Legacy overlay scale id — kept for unit helpers; live paint uses real panes. */
const OSC_SCALE = 'osc';

const PRICE_STRETCH = 3;
const SUBPANE_STRETCH = 1;
const COLLAPSED_STRETCH = 0.02;

const VOLUME_ID_RE = /(^|[_.\s-])(vol|volume)([_.\s-]|$)/i;
const OSC_ID_RE =
  /(^|[_.\s-])(rsi|macd|stoch|stochrsi|cci|atr|adx|dmi|mfi|obv|willr|williams|mom|roc|ao|cmf|tsi|uo|ultosc)([_.\s-]|$)/i;

export type ChartSubpaneLayout = {
  volumeIndex: number | null;
  oscillatorIndex: number | null;
};

function channelHex(color: string): [number, number, number] | null {
  const hex = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(hex)) {
    return [
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
    ];
  }
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return [
      Number.parseInt(hex[1] + hex[1], 16),
      Number.parseInt(hex[2] + hex[2], 16),
      Number.parseInt(hex[3] + hex[3], 16),
    ];
  }
  return null;
}

function colorWithAlpha(color: string, alpha: number): string {
  const rgb = channelHex(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

function luma(color: string): number | null {
  const rgb = channelHex(color);
  if (!rgb) return null;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

/** Near-black strokes vanish on the void chart. Non-hex colors pass through. */
function readableOnDark(color: string, fallback: string): string {
  const y = luma(color);
  if (y === null) return color;
  return y < 0.18 ? fallback : color;
}

function mapChannels(color: string, fn: (channel: number) => number): string | null {
  const rgb = channelHex(color);
  if (!rgb) return null;
  const next = rgb.map((ch) => Math.max(0, Math.min(255, Math.round(fn(ch)))));
  return `rgb(${next[0]},${next[1]},${next[2]})`;
}

function downBodyColor(color: string): string {
  return mapChannels(color, (ch) => ch * 0.62) ?? color;
}

function liftColor(color: string): string {
  return mapChannels(color, (ch) => ch + (255 - ch) * 0.42) ?? color;
}

const PAINT_RANK: Record<string, number> = {
  bgcolor: 0,
  fill: 1,
  histogram: 2,
  area: 3,
  plotbar: 4,
  plotcandle: 5,
  step: 6,
  line: 7,
  hline: 8,
  barcolor: 9,
  shape: 10,
};

function paintRank(plot: ChartPlotLine): number {
  if (plot.id === EQUITY_PLOT_ID) return 30;
  return PAINT_RANK[plot.kind] ?? 6;
}

function plotLineStyle(plot: ChartPlotLine): LineStyle {
  if (plot.id === EQUITY_PLOT_ID) return mapPlotLineStyle(plot.linestyle, LineStyle.LargeDashed);
  if (plot.kind === 'hline') return mapPlotLineStyle(plot.linestyle, LineStyle.Dashed);
  return mapPlotLineStyle(plot.linestyle);
}

/** True when histogram values sit outside the candle range (off-price). */
export function histogramLooksOffPrice(plot: ChartPlotLine, bars: ChartBar[]): boolean {
  if (plot.kind !== 'histogram') return false;
  let priceMin = Number.POSITIVE_INFINITY;
  let priceMax = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    if (Number.isFinite(bar.low)) priceMin = Math.min(priceMin, bar.low);
    if (Number.isFinite(bar.high)) priceMax = Math.max(priceMax, bar.high);
  }
  if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax)) return false;
  const nums = plot.values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (nums.length === 0) return false;
  const base = plot.histbase ?? 0;
  let hMin = base;
  let hMax = base;
  for (const value of nums) {
    hMin = Math.min(hMin, value);
    hMax = Math.max(hMax, value);
  }
  const priceSpan = Math.max(priceMax - priceMin, Math.abs(priceMax) * 0.02, 1e-9);
  const overlaps = hMax >= priceMin - priceSpan && hMin <= priceMax + priceSpan;
  const wide = hMax - hMin > priceSpan * 3;
  return !overlaps || wide;
}

/**
 * Scale id for overlays that share the **price** pane.
 * Equity keeps a dedicated overlay scale. Off-price histograms no longer use
 * an `osc` margin hack — they target a real subpane via {@link resolvePlotPaneTarget}.
 */
export function overlayPriceScaleId(plot: ChartPlotLine, bars: ChartBar[]): string | undefined {
  if (plot.id === EQUITY_PLOT_ID) return EQUITY_SCALE;
  // Legacy helper: callers that still key off `osc` get it when the plot is
  // off-price and would land on volume/oscillator (tests + diagnostics).
  if (resolvePlotPaneTarget(plot, bars) !== 'price' && plot.kind === 'histogram') {
    return OSC_SCALE;
  }
  return undefined;
}

/**
 * Pane targeting rule (one study per chart.full):
 *
 * 1. Explicit `plot.pane` from `plot_meta.pane` / `paneHint` wins
 *    (over `overlay: false` and over an RSI title).
 * 2. Equity (`__equity`) stays on the price pane.
 * 3. bgcolor, barcolor, and shape stay on price.
 * 4. Volume id or title stays on the volume pane (before oscillator names).
 * 5. Script name, plot id, or plot title in the oscillator set (RSI/MACD/…)
 *    → oscillator, even when `overlay` is true and the id is `plot`.
 * 6. Script `overlay: false` → oscillator for remaining plots, including hline.
 * 7. hline follows when this study already has an oscillator pane; otherwise price.
 * 8. Off-price histograms → oscillator.
 * 9. Everything else (SMA with `overlay: true` or omitted) → price.
 *
 * Omitted `overlay` does not move plots that are not oscillator-named.
 * Bar `volume` (OHLCV) paints into the volume pane separately from plot_meta.
 */
export function resolvePlotPaneTarget(
  plot: ChartPlotLine,
  bars: ChartBar[],
  study?: StudyPaneContext,
): ChartPaneTarget {
  if (plot.id === EQUITY_PLOT_ID) return 'price';
  if (plot.pane === 'price' || plot.pane === 'volume' || plot.pane === 'oscillator') {
    return plot.pane;
  }
  if (plot.kind === 'bgcolor' || plot.kind === 'barcolor' || plot.kind === 'shape') {
    return 'price';
  }
  if (matchesVolumeName(plot.id) || matchesVolumeName(plot.title)) return 'volume';
  if (
    matchesOscillatorName(plot.id) ||
    matchesOscillatorName(plot.title) ||
    matchesOscillatorName(study?.scriptName)
  ) {
    return 'oscillator';
  }
  if (study?.overlay === false) return 'oscillator';
  if (plot.kind === 'hline') return study?.oscillatorPane ? 'oscillator' : 'price';
  if (histogramLooksOffPrice(plot, bars)) return 'oscillator';
  return 'price';
}

export function barsHaveVolume(bars: ChartBar[]): boolean {
  return bars.some((b) => typeof b.volume === 'number' && Number.isFinite(b.volume));
}

/**
 * Ensure LWC panes match desired volume/oscillator presence.
 * Order is always: price (0), volume?, oscillator?.
 * Resize uses built-in pane separators (`layout.panes.enableResize`).
 */
export function syncChartSubpanes(
  chart: IChartApi,
  needVolume: boolean,
  needOscillator: boolean,
  collapsed: Record<SubpaneId, boolean>,
  bag?: Map<string, OverlaySeries>,
): ChartSubpaneLayout {
  const desired = 1 + (needVolume ? 1 : 0) + (needOscillator ? 1 : 0);
  try {
    let panes = chart.panes();
    while (panes.length < desired) {
      chart.addPane(true);
      panes = chart.panes();
    }
    // LWC removePane splices the pane and leaves series with paneForSource === null.
    // Drop those series first so the next addSeries can recreate them.
    if (bag && panes.length > desired) dropSeriesBeyondPane(chart, bag, desired);
    while (panes.length > desired) {
      chart.removePane(panes.length - 1);
      panes = chart.panes();
    }
    const layout: ChartSubpaneLayout = { volumeIndex: null, oscillatorIndex: null };
    let next = 1;
    if (needVolume) {
      layout.volumeIndex = next++;
    }
    if (needOscillator) {
      layout.oscillatorIndex = next;
    }
    try {
      panes[0]?.setStretchFactor(PRICE_STRETCH);
    } catch {
      // stub
    }
    if (layout.volumeIndex !== null) {
      const stretch = collapsed.volume ? COLLAPSED_STRETCH : SUBPANE_STRETCH;
      try {
        panes[layout.volumeIndex]?.setStretchFactor(stretch);
      } catch {
        // stub
      }
    }
    if (layout.oscillatorIndex !== null) {
      const stretch = collapsed.oscillator ? COLLAPSED_STRETCH : SUBPANE_STRETCH;
      try {
        panes[layout.oscillatorIndex]?.setStretchFactor(stretch);
      } catch {
        // stub
      }
    }
    return layout;
  } catch {
    return { volumeIndex: null, oscillatorIndex: null };
  }
}

function paneIndexFor(
  layout: ChartSubpaneLayout,
  target: ChartPaneTarget,
): number {
  if (target === 'volume' && layout.volumeIndex !== null) return layout.volumeIndex;
  if (target === 'oscillator' && layout.oscillatorIndex !== null) return layout.oscillatorIndex;
  return 0;
}

function moveSeriesToPane(series: OverlaySeries, paneIndex: number): void {
  try {
    const current = series.getPane?.()?.paneIndex?.();
    if (typeof current === 'number' && current === paneIndex) return;
    series.moveToPane?.(paneIndex);
  } catch {
    // stub / older bag entry
  }
}

/**
 * Pane index, `null` when LWC can no longer see the series, `undefined` when
 * the stub has no `getPane` (tests reuse the series).
 */
function seriesPaneIndex(series: OverlaySeries): number | null | undefined {
  if (typeof series.getPane !== 'function') return undefined;
  try {
    const pane = series.getPane();
    if (!pane || typeof pane.paneIndex !== 'function') return null;
    const idx = pane.paneIndex();
    return typeof idx === 'number' && Number.isFinite(idx) ? idx : null;
  } catch {
    return null;
  }
}

function dropBagSeries(chart: IChartApi, bag: Map<string, OverlaySeries>, key: string): void {
  const series = bag.get(key);
  if (!series) return;
  bag.delete(key);
  try {
    chart.removeSeries(series);
  } catch {
    // pane already gone
  }
}

function dropSeriesBeyondPane(
  chart: IChartApi,
  bag: Map<string, OverlaySeries>,
  firstDoomed: number,
): void {
  for (const [id, series] of [...bag]) {
    const idx = seriesPaneIndex(series);
    if (idx === null || (typeof idx === 'number' && idx >= firstDoomed)) {
      dropBagSeries(chart, bag, id);
    }
  }
}

/** Bag hit whose pane still exists. A removed pane must not block addSeries. */
function reusableSeries(
  chart: IChartApi,
  bag: Map<string, OverlaySeries>,
  key: string,
): OverlaySeries | undefined {
  const series = bag.get(key);
  if (!series) return undefined;
  if (seriesPaneIndex(series) === null) {
    dropBagSeries(chart, bag, key);
    return undefined;
  }
  return series;
}

function applyOverlayOptions(
  series: OverlaySeries,
  plot: ChartPlotLine,
  color: string,
  width: 1 | 2 | 3 | 4,
  lineStyle: LineStyle,
): void {
  const title = plot.id === EQUITY_PLOT_ID ? '' : plot.id;
  let options: Record<string, unknown>;
  if (plot.kind === 'histogram' || plot.kind === 'bgcolor') {
    const histScale = plot.kind === 'bgcolor' ? 'bg' : undefined;
    const tint = plot.kind === 'bgcolor' ? 0.2 : 0.82;
    options = {
      color: colorWithAlpha(color, tint),
      priceLineVisible: false,
      lastValueVisible: plot.kind !== 'bgcolor',
      title: plot.id,
      base: plot.histbase ?? 0,
      ...(histScale ? { priceScaleId: histScale } : {}),
    };
  } else if (plot.kind === 'area') {
    options = {
      lineColor: color,
      topColor: colorWithAlpha(color, 0.32),
      bottomColor: colorWithAlpha(color, 0.04),
      relativeGradient: true,
      lineWidth: width,
      lineStyle,
      priceLineVisible: false,
      lastValueVisible: true,
      title: plot.id,
    };
  } else if (plot.kind === 'plotbar') {
    options = {
      upColor: color,
      downColor: downBodyColor(color),
      thinBars: false,
      openVisible: true,
      priceLineVisible: false,
      lastValueVisible: true,
      title: plot.id,
    };
  } else if (plot.kind === 'plotcandle') {
    const wick = plot.wickcolor ? readableOnDark(plot.wickcolor, liftColor(color)) : liftColor(color);
    const border = plot.bordercolor ? readableOnDark(plot.bordercolor, color) : color;
    options = {
      upColor: color,
      downColor: downBodyColor(color),
      borderVisible: true,
      borderUpColor: border,
      borderDownColor: downBodyColor(border),
      wickUpColor: wick,
      wickDownColor: wick,
      priceLineVisible: false,
      lastValueVisible: true,
      title: plot.id,
    };
  } else if (plot.kind === 'hline') {
    options = {
      color,
      lineWidth: width,
      lineStyle,
      priceLineVisible: false,
      lastValueVisible: true,
      title: plot.id,
    };
  } else {
    const scaleId = plot.id === EQUITY_PLOT_ID ? EQUITY_SCALE : undefined;
    options = {
      color,
      lineWidth: width,
      lineStyle,
      priceLineVisible: false,
      lastValueVisible: plot.id !== EQUITY_PLOT_ID,
      title,
      ...(scaleId ? { priceScaleId: scaleId } : {}),
      lineType: plot.kind === 'step' ? LineType.WithSteps : LineType.Simple,
    };
  }
  try {
    series.applyOptions(options as never);
  } catch {
    // stub
  }
}

export function volumeBarsFromState(bars: ChartBar[]): Array<{
  time: UTCTimestamp;
  value: number;
  color: string;
}> {
  const out: Array<{ time: UTCTimestamp; value: number; color: string }> = [];
  for (const bar of bars) {
    if (typeof bar.volume !== 'number' || !Number.isFinite(bar.volume)) continue;
    out.push({
      time: bar.time as UTCTimestamp,
      value: bar.volume,
      color: bar.close >= bar.open ? CLASSIC_VOLUME_UP : CLASSIC_VOLUME_DOWN,
    });
  }
  return out;
}

function windowedColumn(
  values: (number | null)[] | undefined,
  plot: ChartPlotLine,
): (number | null)[] {
  return applyPlotWindow(values ?? [], plot.offset, plot.showLast);
}

export type UtcPlotPoint =
  | { time: UTCTimestamp; value: number; color?: string }
  | { time: UTCTimestamp };

/** Line/area/histogram/step points. `breakNa` emits a whitespace time for an internal `na`. */
export function toUtcPoints(
  bars: ChartBar[],
  plot: ChartPlotLine,
  times?: number[],
  values?: (number | null)[],
): UtcPlotPoint[] {
  const cols = windowedColumn(values ?? plot.values, plot);
  const colors = plot.colors ? applyPlotWindow(plot.colors, plot.offset, plot.showLast) : undefined;
  const out: UtcPlotPoint[] = [];
  const breakOnNa = plot.breakNa === true;
  let emitted = false;
  const pending: UTCTimestamp[] = [];
  for (let i = 0; i < cols.length; i++) {
    const value = cols[i];
    const missing = value === null || !Number.isFinite(value);
    if (missing) {
      if (breakOnNa && emitted) {
        const gap = plotTimeAt(i, bars, times);
        if (gap !== null) pending.push(gap as UTCTimestamp);
      }
      continue;
    }
    const time = plotTimeAt(i, bars, times);
    if (time === null) continue;
    if (pending.length > 0) {
      for (const gap of pending) out.push({ time: gap });
      pending.length = 0;
    }
    const row: { time: UTCTimestamp; value: number; color?: string } = {
      time: time as UTCTimestamp,
      value: value as number,
    };
    const color = colors?.[i];
    if (color) row.color = color;
    out.push(row);
    emitted = true;
  }
  return out;
}

export type OhlcOverlayPoint = {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  color?: string;
};

/** OHLC points for `plotbar` / `plotcandle` (siblings + window). */
export function toOhlcOverlayPoints(
  bars: ChartBar[],
  plot: ChartPlotLine,
  times?: number[],
): OhlcOverlayPoint[] {
  const close = windowedColumn(plot.values, plot);
  const open = windowedColumn(plot.open ?? plot.values, plot);
  const high = windowedColumn(plot.high ?? plot.values, plot);
  const low = windowedColumn(plot.low ?? plot.values, plot);
  const colors = plot.colors ? applyPlotWindow(plot.colors, plot.offset, plot.showLast) : undefined;
  const n = Math.max(close.length, open.length, high.length, low.length);
  const out: OhlcOverlayPoint[] = [];
  for (let i = 0; i < n; i++) {
    const c = close[i];
    const o = open[i] ?? c;
    const h = high[i] ?? c;
    const l = low[i] ?? c;
    if (c === null || o === null || h === null || l === null) continue;
    if (![c, o, h, l].every((v) => Number.isFinite(v))) continue;
    const time = plotTimeAt(i, bars, times);
    if (time === null) continue;
    const row: OhlcOverlayPoint = {
      time: time as UTCTimestamp,
      open: o,
      high: Math.max(h, o, c, l),
      low: Math.min(l, o, c, h),
      close: c,
    };
    const color = colors?.[i];
    if (color) row.color = color;
    out.push(row);
  }
  return out;
}

/**
 * Fill band after `offset` / `show_last`. A null on either edge is a gap.
 * A sign change includes the crossing so the ribbon pinches instead of bowtie-holing.
 */
export function toFillBandPoints(
  bars: ChartBar[],
  plot: ChartPlotLine,
  times?: number[],
): FillBandSegment[] {
  const upper = windowedColumn(plot.values, plot);
  const lower = windowedColumn(plot.fillLower ?? [], plot);
  const colors = plot.colors ? applyPlotWindow(plot.colors, plot.offset, plot.showLast) : undefined;
  const n = Math.min(upper.length, lower.length);
  const fallback = plot.color ?? '';
  const samples: FillBandSample[] = [];
  for (let i = 0; i < n; i++) {
    const a = upper[i];
    const b = lower[i];
    const time = plotTimeAt(i, bars, times);
    const raw = colors?.[i];
    const color = typeof raw === 'string' && raw ? raw : fallback;
    samples.push({
      index: i,
      time: time ?? Number.NaN,
      a: a === null || a === undefined ? Number.NaN : a,
      b: b === null || b === undefined ? Number.NaN : b,
      color,
    });
  }
  return fillBandSegments(samples);
}

/** Unix seconds; engines sometimes emit milliseconds. */
function toSeconds(t: number): number {
  return t > 1e11 ? Math.round(t / 1000) : t;
}

/**
 * Strategy entry/exit markers for the candle series.
 * Falls back to `barIndex` → `bars[i].time` (via `times` when present) when a
 * trade carries no time, mirroring {@link divergenceMarkersFromState}.
 */
export function strategyMarkersFromTrades(
  strategy: StrategyView | undefined,
  bars: readonly ChartBar[] = [],
  times?: number[],
): SeriesMarker<UTCTimestamp>[] {
  if (!strategy) return [];
  const out: SeriesMarker<UTCTimestamp>[] = [];
  for (const t of strategy.trades) {
    let time: number | undefined;
    if (typeof t.time === 'number' && Number.isFinite(t.time)) {
      time = toSeconds(t.time);
    } else if (typeof t.barIndex === 'number' && Number.isFinite(t.barIndex)) {
      const idx = Math.trunc(t.barIndex);
      const resolved = plotTimeAt(idx, bars as ChartBar[], times);
      if (resolved !== null) time = resolved;
    }
    if (time === undefined) continue;
    const isEntry = t.kind === 'entry';
    const isShort = t.direction === 'short';
    out.push({
      time: time as UTCTimestamp,
      position: isEntry ? (isShort ? 'aboveBar' : 'belowBar') : isShort ? 'belowBar' : 'aboveBar',
      color: isEntry ? (isShort ? AXIS_DOWN : AXIS_UP) : AXIS_WARN,
      shape: isEntry ? (isShort ? 'arrowDown' : 'arrowUp') : 'circle',
      text: t.id,
    });
  }
  return out;
}

/** Multi-engine divergence markers (price pane). Uses point.time or bar index. */
export function divergenceMarkersFromState(
  bars: ChartBar[],
  divergence: { points: Array<{ barIndex: number; time?: number; kind: string; key: string }> } | undefined,
  times?: number[],
): SeriesMarker<UTCTimestamp>[] {
  if (!divergence?.points?.length) return [];
  const out: SeriesMarker<UTCTimestamp>[] = [];
  for (const p of divergence.points) {
    let time: number | undefined =
      typeof p.time === 'number' && Number.isFinite(p.time) ? p.time : undefined;
    if (time === undefined) {
      const idx = Math.trunc(p.barIndex);
      if (times && typeof times[idx] === 'number' && Number.isFinite(times[idx]!)) {
        time = times[idx]!;
      } else if (bars[idx] && Number.isFinite(bars[idx]!.time)) {
        time = bars[idx]!.time;
      }
    }
    if (time === undefined || !Number.isFinite(time)) continue;
    if (time > 1e11) time = Math.round(time / 1000);
    out.push({
      time: time as UTCTimestamp,
      position: p.kind === 'event' ? 'aboveBar' : 'belowBar',
      color: AXIS_WARN,
      shape: 'square',
      text: p.kind === 'event' ? 'Evt' : '≠',
    });
  }
  return out;
}

export function shapeMarkersFromPlots(
  bars: ChartBar[],
  plots: ChartPlotLine[],
  times?: number[],
): SeriesMarker<UTCTimestamp>[] {
  const out: SeriesMarker<UTCTimestamp>[] = [];
  for (const plot of plots) {
    if (plot.kind !== 'shape') continue;
    const cols = windowedColumn(plot.values, plot);
    const colors = plot.colors ? applyPlotWindow(plot.colors, plot.offset, plot.showLast) : undefined;
    for (let i = 0; i < cols.length; i++) {
      const value = cols[i];
      if (value === null || !Number.isFinite(value) || value === 0) continue;
      const time = plotTimeAt(i, bars, times);
      if (time === null) continue;
      const loc = String(plot.location ?? 'abovebar').toLowerCase();
      const absolute = loc.includes('absolute');
      const barPosition = loc.includes('below')
        ? 'belowBar'
        : loc.includes('inbar')
          ? 'inBar'
          : 'aboveBar';
      const shape =
        plot.char === '↓' || String(plot.id).includes('arrowdown')
          ? 'arrowDown'
          : plot.char === '↑' || String(plot.id).includes('arrowup')
            ? 'arrowUp'
            : 'circle';
      const rawColor = colors?.[i] || plot.color || AXIS_ACCENT;
      const marker: SeriesMarker<UTCTimestamp> = absolute
        ? {
            time: time as UTCTimestamp,
            position: 'atPriceMiddle',
            price: value,
            color: readableOnDark(rawColor, AXIS_ACCENT),
            shape,
            text: plot.text ?? plot.char ?? '',
          }
        : {
            time: time as UTCTimestamp,
            position: barPosition,
            color: readableOnDark(rawColor, AXIS_ACCENT),
            shape,
            text: plot.text ?? plot.char ?? '',
          };
      out.push(marker);
    }
  }
  return out;
}

function applyBarColors(bars: ChartBar[], plots: ChartPlotLine[]): ReturnType<typeof toCandleData> {
  const barcolor = plots.find((p) => p.kind === 'barcolor');
  const base = toCandleData(bars);
  if (!barcolor) return base;
  const colors = applyPlotWindow(barcolor.colors ?? [], barcolor.offset, barcolor.showLast);
  return base.map((row, i) => {
    const hex = colors[i];
    if (!hex) return row;
    return { ...row, color: hex, wickColor: hex, borderColor: hex };
  });
}

const FILL_ANCHOR_SUFFIX = '::fill::anchor';

function isFillAnchorKey(key: string): boolean {
  return key.endsWith(FILL_ANCHOR_SUFFIX);
}

type PrimitiveHost = {
  attachPrimitive?(primitive: ISeriesPrimitive): void;
  detachPrimitive?(primitive: ISeriesPrimitive): void;
};

type FillSlot = {
  primitive: FillBandPrimitive;
  host: PrimitiveHost;
  attached: boolean;
};

const fillSlotsByChart = new WeakMap<object, Map<string, FillSlot>>();

function fillSlotsFor(chart: object): Map<string, FillSlot> {
  let slots = fillSlotsByChart.get(chart);
  if (!slots) {
    slots = new Map();
    fillSlotsByChart.set(chart, slots);
  }
  return slots;
}

function detachFillSlot(slot: FillSlot): void {
  if (!slot.attached) return;
  try {
    slot.host.detachPrimitive?.(slot.primitive);
  } catch {
    // series already gone
  }
  slot.attached = false;
}

function tryAttachFill(host: PrimitiveHost, primitive: FillBandPrimitive): boolean {
  if (typeof host.attachPrimitive !== 'function') return false;
  try {
    host.attachPrimitive(primitive);
    return true;
  } catch {
    return false;
  }
}

function releaseFillBands(chart: object | null): void {
  if (!chart) return;
  const slots = fillSlotsByChart.get(chart);
  if (!slots) return;
  for (const slot of slots.values()) detachFillSlot(slot);
  fillSlotsByChart.delete(chart);
}

function setFillBandVisible(chart: object, id: string, visible: boolean): void {
  const slots = fillSlotsByChart.get(chart);
  if (!slots) return;
  const prefix = `${id}::`;
  for (const [key, slot] of slots) {
    if (key !== id && !key.startsWith(prefix)) continue;
    slot.primitive.setVisible(visible);
  }
}

function seriesOnPane(bag: Map<string, OverlaySeries>, paneIndex: number): OverlaySeries | undefined {
  for (const [key, series] of bag) {
    if (isFillAnchorKey(key)) continue;
    if (seriesPaneIndex(series) === paneIndex) return series;
  }
  return undefined;
}

/**
 * One primitive per fill, on the pane the plot already targets.
 * Price-pane fills attach to the candle series (no extra series).
 * Another pane reuses a series already there, or one invisible line as a scale anchor.
 */
function paintFillBands(
  chart: IChartApi,
  candle: ISeriesApi<'Candlestick'>,
  bag: Map<string, OverlaySeries>,
  bars: ChartBar[],
  plots: ChartPlotLine[],
  times: number[] | undefined,
  layout: ChartSubpaneLayout,
  paneStudy: StudyPaneContext | undefined,
  slots: Map<string, FillSlot>,
): Set<string> {
  const usedAnchors = new Set<string>();
  for (const plot of plots) {
    if (plot.kind !== 'fill') continue;
    const key = seriesKindKey(plot);
    const target = resolvePlotPaneTarget(plot, bars, paneStudy);
    const paneIndex = paneIndexFor(layout, target);
    const segments = toFillBandPoints(bars, plot, times);
    let host: PrimitiveHost = candle;
    if (paneIndex !== 0) {
      const existing = seriesOnPane(bag, paneIndex);
      if (existing) {
        host = existing;
      } else {
        const anchorKey = seriesKindKey(plot, 'anchor');
        usedAnchors.add(anchorKey);
        let anchor = reusableSeries(chart, bag, anchorKey);
        if (!anchor) {
          try {
            anchor = chart.addSeries(
              LineSeries,
              {
                color: 'transparent',
                lineVisible: false,
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
                pointMarkersVisible: false,
                title: '',
              },
              paneIndex,
            );
            bag.set(anchorKey, anchor);
          } catch {
            anchor = undefined;
          }
        } else {
          moveSeriesToPane(anchor, paneIndex);
        }
        if (anchor) {
          try {
            anchor.setData(fillBandAnchorPoints(segments) as never);
          } catch {
            // stub / duplicate time
          }
          host = anchor;
        }
      }
    }
    let slot = slots.get(key);
    if (!slot) {
      slot = { primitive: new FillBandPrimitive(), host, attached: false };
      slots.set(key, slot);
    }
    if (!slot.attached || slot.host !== host) {
      if (slot.attached) detachFillSlot(slot);
      slot.host = host;
      slot.attached = tryAttachFill(host, slot.primitive);
    }
    slot.primitive.setSegments(segments);
  }
  return usedAnchors;
}

export function applyPlotOverlays(
  chart: IChartApi,
  candle: ISeriesApi<'Candlestick'>,
  bag: Map<string, OverlaySeries>,
  priceLines: IPriceLine[],
  bars: ChartBar[],
  plots: ChartPlotLine[],
  times?: number[],
  layout: ChartSubpaneLayout = { volumeIndex: null, oscillatorIndex: null },
  study?: StudyPaneContext,
): void {
  const paneStudy = studyPaneContextFor(plots, study) ?? study;
  while (priceLines.length) {
    const line = priceLines.pop();
    if (!line) break;
    try {
      candle.removePriceLine(line);
    } catch {
      // gone
    }
  }
  const keep = new Set<string>();
  const keepFill = new Set<string>();
  for (const plot of plots) {
    if (plot.kind === 'barcolor' || plot.kind === 'shape') continue;
    if (plot.kind === 'fill') {
      keepFill.add(seriesKindKey(plot));
      continue;
    }
    const clipHline =
      plot.kind === 'hline' &&
      typeof plot.showLast === 'number' &&
      Number.isFinite(plot.showLast) &&
      plot.showLast > 0;
    if (
      plot.kind === 'hline' &&
      !clipHline &&
      resolvePlotPaneTarget(plot, bars, paneStudy) === 'price'
    ) {
      continue;
    }
    keep.add(seriesKindKey(plot));
  }
  const slots = fillSlotsFor(chart);
  for (const [id, slot] of [...slots]) {
    if (keepFill.has(id)) continue;
    detachFillSlot(slot);
    slots.delete(id);
  }
  for (const [id, series] of [...bag]) {
    if (keep.has(id) || id === VOLUME_BARS_ID || isFillAnchorKey(id)) continue;
    try {
      chart.removeSeries(series);
    } catch {
      // already gone
    }
    bag.delete(id);
  }
  const paintOrder = plots
    .map((plot, index) => ({ plot, index }))
    .sort((a, b) => paintRank(a.plot) - paintRank(b.plot) || a.index - b.index);
  for (const { plot, index } of paintOrder) {
    if (plot.kind === 'fill') continue;
    const fallback = PLOT_COLORS[index % PLOT_COLORS.length] ?? AXIS_ACCENT;
    const color = readableOnDark(plot.color ?? fallback, fallback);
    const width = (
      plot.linewidth && plot.linewidth > 0 ? Math.min(4, plot.linewidth) : plot.id === EQUITY_PLOT_ID ? 1 : 2
    ) as 1 | 2 | 3 | 4;
    const lineStyle = plotLineStyle(plot);
    const target = resolvePlotPaneTarget(plot, bars, paneStudy);
    const paneIndex = paneIndexFor(layout, target);
    if (plot.kind === 'hline') {
      const windowed = windowedColumn(plot.values, plot);
      const price =
        windowed.find((v) => v !== null && Number.isFinite(v)) ??
        (typeof plot.histbase === 'number' ? plot.histbase : null);
      if (price === null) continue;
      const clipHline =
        typeof plot.showLast === 'number' && Number.isFinite(plot.showLast) && plot.showLast > 0;
      if (target === 'price' && !clipHline) {
        try {
          priceLines.push(
            candle.createPriceLine({
              price,
              color,
              lineWidth: width,
              lineStyle,
              axisLabelVisible: true,
              title: plot.id,
            }),
          );
        } catch {
          // stub
        }
        continue;
      }
      const flat = windowed.some((v) => v !== null && Number.isFinite(v)) ? windowed : bars.map(() => price);
      const key = seriesKindKey(plot);
      let series = reusableSeries(chart, bag, key);
      if (!series) {
        try {
          series = chart.addSeries(
            LineSeries,
            {
              color,
              lineWidth: width,
              lineStyle,
              priceLineVisible: false,
              lastValueVisible: true,
              title: plot.id,
            },
            paneIndex,
          );
          bag.set(key, series);
        } catch {
          continue;
        }
      } else {
        moveSeriesToPane(series, paneIndex);
        applyOverlayOptions(series, plot, color, width, lineStyle);
      }
      try {
        series.setData(toUtcPoints(bars, { ...plot, values: flat }, times));
      } catch {
        // hostile
      }
      continue;
    }
    if (plot.kind === 'barcolor' || plot.kind === 'shape') continue;
    const key = seriesKindKey(plot);
    let series = reusableSeries(chart, bag, key);
    if (!series) {
      try {
        if (plot.kind === 'histogram' || plot.kind === 'bgcolor') {
          const histScale = plot.kind === 'bgcolor' ? 'bg' : undefined;
          const tint = plot.kind === 'bgcolor' ? 0.2 : 0.82;
          series = chart.addSeries(
            HistogramSeries,
            {
              color: colorWithAlpha(color, tint),
              priceLineVisible: false,
              lastValueVisible: plot.kind !== 'bgcolor',
              title: plot.id,
              base: plot.histbase ?? 0,
              ...(histScale ? { priceScaleId: histScale } : {}),
            },
            paneIndex,
          );
          if (plot.kind === 'bgcolor') {
            try {
              chart.priceScale('bg').applyOptions({ visible: false, borderVisible: false });
            } catch {
              // ignore
            }
          }
        } else if (plot.kind === 'area') {
          series = chart.addSeries(
            AreaSeries,
            {
              lineColor: color,
              topColor: colorWithAlpha(color, 0.32),
              bottomColor: colorWithAlpha(color, 0.04),
              relativeGradient: true,
              lineWidth: width,
              lineStyle,
              priceLineVisible: false,
              lastValueVisible: true,
              title: plot.id,
            },
            paneIndex,
          );
        } else if (plot.kind === 'plotbar') {
          series = chart.addSeries(
            BarSeries,
            {
              upColor: color,
              downColor: downBodyColor(color),
              thinBars: false,
              openVisible: true,
              priceLineVisible: false,
              lastValueVisible: true,
              title: plot.id,
            },
            paneIndex,
          );
        } else if (plot.kind === 'plotcandle') {
          const wick = plot.wickcolor ? readableOnDark(plot.wickcolor, liftColor(color)) : liftColor(color);
          const border = plot.bordercolor ? readableOnDark(plot.bordercolor, color) : color;
          series = chart.addSeries(
            CandlestickSeries,
            {
              upColor: color,
              downColor: downBodyColor(color),
              borderVisible: true,
              borderUpColor: border,
              borderDownColor: downBodyColor(border),
              wickUpColor: wick,
              wickDownColor: wick,
              priceLineVisible: false,
              lastValueVisible: true,
              title: plot.id,
            },
            paneIndex,
          );
        } else {
          const scaleId = plot.id === EQUITY_PLOT_ID ? EQUITY_SCALE : undefined;
          series = chart.addSeries(
            LineSeries,
            {
              color,
              lineWidth: width,
              lineStyle,
              priceLineVisible: false,
              lastValueVisible: plot.id !== EQUITY_PLOT_ID,
              title: plot.id === EQUITY_PLOT_ID ? '' : plot.id,
              ...(scaleId ? { priceScaleId: scaleId } : {}),
              lineType: plot.kind === 'step' ? LineType.WithSteps : LineType.Simple,
            },
            paneIndex,
          );
        }
        bag.set(key, series);
      } catch {
        continue;
      }
    } else {
      moveSeriesToPane(series, paneIndex);
      applyOverlayOptions(series, plot, color, width, lineStyle);
    }
    if (!series) continue;
    try {
      if (plot.kind === 'plotbar' || plot.kind === 'plotcandle') {
        series.setData(toOhlcOverlayPoints(bars, plot, times));
      } else {
        const points = toUtcPoints(bars, plot, times);
        if (plot.kind === 'bgcolor' || plot.kind === 'histogram') {
          const alpha = plot.kind === 'bgcolor' ? 0.2 : 0.82;
          series.setData(
            points.map((p) =>
              'color' in p && p.color ? { ...p, color: colorWithAlpha(p.color, alpha) } : p,
            ),
          );
        } else {
          series.setData(points);
        }
      }
    } catch {
      // hostile
    }
    try {
      if (plot.kind === 'line' || plot.kind === 'step' || plot.kind === 'area') {
        series.applyOptions({ lineStyle } as { lineStyle: LineStyle });
      }
    } catch {
      // options not supported on this series type
    }
  }
  const usedAnchors = paintFillBands(chart, candle, bag, bars, plots, times, layout, paneStudy, slots);
  for (const [id] of [...bag]) {
    if (!isFillAnchorKey(id) || usedAnchors.has(id)) continue;
    dropBagSeries(chart, bag, id);
  }
  try {
    chart.priceScale(EQUITY_SCALE).applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } });
  } catch {
    // equity scale absent
  }
}

/**
 * Host resize. LWC `autoSize` already resizes the canvas.
 * Must not call `fitContent` — that snaps zoom on every panel drag.
 */
export function onChartHostResize(
  _chart: { timeScale(): { fitContent(): void } } | null,
): void {
  void _chart;
}

/**
 * Mount an LWC candlestick chart on `host`. Safe to call once per webview life.
 * Falls back to a data-attribute stub when createChart throws (tests / no canvas).
 */
export function createChartPainter(host: HTMLElement): ChartPainter {
  let disposed = false;
  let chart: IChartApi | null = null;
  let series: ISeriesApi<'Candlestick'> | null = null;
  const plotSeries = new Map<string, OverlaySeries>();
  const priceLines: IPriceLine[] = [];
  let markersApi: { setMarkers(markers: SeriesMarker<UTCTimestamp>[]): void } | null = null;
  let lastSeq = -1;
  /** Bar count last accepted by candle `setData`. -1 until the first success. */
  let paintedBarCount = -1;
  let lastBars: ChartBar[] = [];
  let lastPlots: ChartPlotLine[] = [];
  let lastIndex = -1;
  let layout: ChartSubpaneLayout = { volumeIndex: null, oscillatorIndex: null };
  const collapsed: Record<SubpaneId, boolean> = { volume: false, oscillator: false };
  let needVolume = false;
  let needOscillator = false;

  const placeholder = host.querySelector('.chart-host__placeholder');

  try {
    const layoutOpts = chartLayoutOptions(resolvedTextColor(host));
    chart = createChart(host, {
      autoSize: true,
      layout: {
        ...layoutOpts,
        panes: {
          enableResize: true,
          separatorColor: 'rgba(128,128,128,0.35)',
          separatorHoverColor: 'rgba(139,156,255,0.25)',
        },
      },
      grid: {
        vertLines: { color: 'rgba(128,128,128,0.15)' },
        horzLines: { color: 'rgba(128,128,128,0.15)' },
      },
      leftPriceScale: { borderVisible: false, visible: false },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
    });
    series = chart.addSeries(CandlestickSeries, CLASSIC_PRICE_CANDLE);
    if (placeholder) placeholder.remove();
    host.setAttribute('data-axis-paint', 'lwc');
    // One LWC chart ⇒ shared time scale + crosshair across panes (no rewrite).
    host.setAttribute('data-axis-crosshair-sync', '1');
    onChartHostResize(chart);
  } catch {
    chart = null;
    series = null;
    host.setAttribute('data-axis-paint', 'stub');
  }

  function writePaneAttrs(): void {
    const parts = ['price'];
    if (layout.volumeIndex !== null) parts.push('volume');
    if (layout.oscillatorIndex !== null) parts.push('oscillator');
    host.setAttribute('data-axis-panes', parts.join(','));
    host.setAttribute('data-axis-pane-volume', layout.volumeIndex !== null ? '1' : '0');
    host.setAttribute('data-axis-pane-oscillator', layout.oscillatorIndex !== null ? '1' : '0');
    host.setAttribute('data-axis-pane-volume-collapsed', collapsed.volume ? '1' : '0');
    host.setAttribute('data-axis-pane-oscillator-collapsed', collapsed.oscillator ? '1' : '0');
  }

  function applyVolumeBars(): void {
    if (!chart || layout.volumeIndex === null) {
      const existing = plotSeries.get(VOLUME_BARS_ID);
      if (existing) {
        try {
          chart?.removeSeries(existing);
        } catch {
          // gone
        }
        plotSeries.delete(VOLUME_BARS_ID);
      }
      return;
    }
    const points = volumeBarsFromState(lastBars);
    if (points.length === 0) {
      const existing = plotSeries.get(VOLUME_BARS_ID);
      if (existing) {
        try {
          chart.removeSeries(existing);
        } catch {
          // gone
        }
        plotSeries.delete(VOLUME_BARS_ID);
      }
      return;
    }
    let vol = plotSeries.get(VOLUME_BARS_ID);
    if (!vol) {
      try {
        vol = chart.addSeries(
          HistogramSeries,
          {
            color: colorWithAlpha(AXIS_ACCENT, 0.55),
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'Volume',
            base: 0,
          },
          layout.volumeIndex,
        );
        plotSeries.set(VOLUME_BARS_ID, vol);
      } catch {
        return;
      }
    } else {
      moveSeriesToPane(vol, layout.volumeIndex);
    }
    try {
      vol.setData(points);
    } catch {
      // hostile
    }
  }

  function resyncPanes(plots: ChartPlotLine[], study?: StudyPaneContext): void {
    if (!chart) {
      layout = { volumeIndex: null, oscillatorIndex: null };
      writePaneAttrs();
      return;
    }
    needVolume =
      barsHaveVolume(lastBars) ||
      plots.some((p) => resolvePlotPaneTarget(p, lastBars, study) === 'volume');
    needOscillator = plots.some((p) => resolvePlotPaneTarget(p, lastBars, study) === 'oscillator');
    layout = syncChartSubpanes(chart, needVolume, needOscillator, collapsed, plotSeries);
    writePaneAttrs();
  }

  function sampleAt(index: number): ChartCrosshairSample {
    const bar = index >= 0 && index < lastBars.length ? (lastBars[index] ?? null) : null;
    const plots = lastPlots.map((plot) => ({
      id: plot.id,
      value: index >= 0 && index < plot.values.length ? (plot.values[index] ?? null) : null,
    }));
    return { bar, plots };
  }

  const rangeListeners = new Set<() => void>();
  const crosshairListeners = new Set<(sample: ChartCrosshairSample) => void>();
  const onRange = (): void => {
    for (const cb of [...rangeListeners]) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  };
  if (chart) {
    try {
      chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    } catch {
      // stub / hostile
    }
    try {
      chart.subscribeCrosshairMove((param) => {
        const time = param?.time;
        if (typeof time !== 'number') {
          lastIndex = lastBars.length - 1;
        } else {
          lastIndex = lastBars.findIndex((b) => b.time === time);
        }
        const sample = sampleAt(lastIndex);
        for (const cb of [...crosshairListeners]) {
          try {
            cb(sample);
          } catch {
            // ignore
          }
        }
      });
    } catch {
      // stub / hostile
    }
  }

  return {
    apply(state: ChartViewState): void {
      if (disposed) return;
      host.setAttribute('data-axis-init', state.ready ? '1' : '0');
      if (state.theme) host.setAttribute('data-axis-theme', state.theme);
      if (state.seriesKey) host.setAttribute('data-axis-series', state.seriesKey);
      host.setAttribute('data-axis-bar-count', String(state.bars.length));
      host.setAttribute('data-axis-seq', String(state.seq));
      host.setAttribute('data-axis-drawing-count', String(state.drawings.length));
      host.setAttribute('data-axis-plot-count', String(state.plots.length));
      host.setAttribute(
        'data-axis-plot-kinds',
        state.plots.map((p) => p.kind).join(','),
      );
      host.setAttribute('data-axis-engine-drawings', String(state.engineDrawings.length));
      host.setAttribute('data-axis-strategy-trades', String(state.strategy?.trades.length ?? 0));
      host.setAttribute(
        'data-axis-debug-bar',
        state.debugBarIndex === null ? '' : String(state.debugBarIndex),
      );
      lastBars = state.bars;
      lastPlots = state.plots;
      if (lastIndex < 0 || lastIndex >= lastBars.length) {
        lastIndex = lastBars.length - 1;
      }

      const overlayPlots = [...state.plots];
      const equity = state.strategy?.equity;
      if (equity?.some((v) => v !== null)) {
        overlayPlots.push({
          id: EQUITY_PLOT_ID,
          values: equity,
          kind: 'line',
          color: AXIS_ACCENT,
          linewidth: 1,
        });
      }
      const study = studyPaneContextFor(overlayPlots, {
        scriptName: state.scriptName,
        overlay: state.overlay,
      });
      if (!series || !chart) {
        // Stub path — reducer already applied; attributes prove the round-trip.
        needVolume =
          barsHaveVolume(state.bars) ||
          overlayPlots.some((p) => resolvePlotPaneTarget(p, state.bars, study) === 'volume');
        needOscillator = overlayPlots.some(
          (p) => resolvePlotPaneTarget(p, state.bars, study) === 'oscillator',
        );
        layout = {
          volumeIndex: needVolume ? 1 : null,
          oscillatorIndex: needOscillator ? (needVolume ? 2 : 1) : null,
        };
        writePaneAttrs();
        if (placeholder) {
          placeholder.textContent =
            state.bars.length > 0
              ? `AXIS chart · ${state.bars.length} bars`
              : 'AXIS chart host';
        }
        return;
      }
      const seqChanged = state.seq !== lastSeq;
      const replaceCandles = seqChanged || state.bars.length !== paintedBarCount;
      lastSeq = state.seq;
      try {
        if (replaceCandles) {
          series.setData(applyBarColors(state.bars, state.plots));
          paintedBarCount = state.bars.length;
          host.setAttribute('data-axis-bar-count', String(paintedBarCount));
        }
        resyncPanes(overlayPlots, study);
        applyPlotOverlays(
          chart,
          series,
          plotSeries,
          priceLines,
          state.bars,
          overlayPlots,
          state.times,
          layout,
          study,
        );
        applyVolumeBars();
        if (state.debugBarIndex !== null) {
          const bar = state.bars[state.debugBarIndex];
          if (bar && Number.isFinite(bar.time) && Number.isFinite(bar.close)) {
            try {
              chart.setCrosshairPosition(bar.close, bar.time as UTCTimestamp, series);
            } catch {
              // LWC stub / detached
            }
          }
        }
        const markers = [
          ...strategyMarkersFromTrades(state.strategy, state.bars, state.times),
          ...shapeMarkersFromPlots(state.bars, state.plots, state.times),
          ...divergenceMarkersFromState(state.bars, state.divergence, state.times),
        ];
        if (!markersApi) {
          try {
            markersApi = createSeriesMarkers(series, markers) as {
              setMarkers(markers: SeriesMarker<UTCTimestamp>[]): void;
            };
          } catch {
            markersApi = null;
          }
        } else {
          try {
            markersApi.setMarkers(markers);
          } catch {
            // ignore
          }
        }
        if (state.bars.length > 0 && seqChanged) {
          chart.timeScale().fitContent();
        }
      } catch {
        // setData rejected (duplicate times) — do not advertise the new count.
        host.setAttribute(
          'data-axis-bar-count',
          String(paintedBarCount < 0 ? 0 : paintedBarCount),
        );
      }
    },
    getChart(): IChartApi | null {
      return disposed ? null : chart;
    },
    getSeries(): ISeriesApi<'Candlestick'> | null {
      return disposed ? null : series;
    },
    onVisibleRangeChange(cb: () => void): () => void {
      rangeListeners.add(cb);
      return () => {
        rangeListeners.delete(cb);
      };
    },
    setPlotVisible(id: string, visible: boolean): void {
      if (disposed) return;
      const prefix = `${id}::`;
      for (const [key, line] of plotSeries) {
        if (key !== id && !key.startsWith(prefix)) continue;
        try {
          line.applyOptions({ visible });
        } catch {
          // stub / hostile
        }
      }
      if (chart) setFillBandVisible(chart, id, visible);
    },
    lastSample(): ChartCrosshairSample {
      return sampleAt(lastIndex >= 0 ? lastIndex : lastBars.length - 1);
    },
    onCrosshair(cb: (sample: ChartCrosshairSample) => void): () => void {
      crosshairListeners.add(cb);
      return () => {
        crosshairListeners.delete(cb);
      };
    },
    subpaneState(): ChartSubpaneState {
      return {
        volume: layout.volumeIndex !== null,
        oscillator: layout.oscillatorIndex !== null,
        collapsed: { ...collapsed },
        volumeIndex: layout.volumeIndex,
        oscillatorIndex: layout.oscillatorIndex,
      };
    },
    setSubpaneCollapsed(id: SubpaneId, next: boolean): void {
      if (disposed) return;
      collapsed[id] = next;
      if (!chart) {
        writePaneAttrs();
        return;
      }
      layout = syncChartSubpanes(chart, needVolume, needOscillator, collapsed);
      writePaneAttrs();
    },
    toggleSubpaneCollapsed(id: SubpaneId): void {
      this.setSubpaneCollapsed(id, !collapsed[id]);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      rangeListeners.clear();
      crosshairListeners.clear();
      try {
        chart?.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      } catch {
        // ignore
      }
      plotSeries.clear();
      releaseFillBands(chart);
      try {
        chart?.remove();
      } catch {
        // ignore
      }
      chart = null;
      series = null;
    },
  };
}
