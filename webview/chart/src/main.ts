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
 * AXIS chart webview: ready handshake → chart.init / chart.full / chart.delta.
 * Seq gap on delta → post chart.requestReload (host resume stub).
 * Toolbar → drawing tools: trendline/ray/rect (two clicks), hline/vline (one click); click commits via drawing.commit.
 */

import '../../shared/tokens.css';
import './style.css';
import {
  createDrawingOverlay,
  createDrawingPlacer,
  createLwcCoordAdapter,
  nextDrawingId,
  type ChartPoint,
  type DrawingOverlay,
} from './drawings';
import { createChartPainter, type ChartCrosshairSample, type ChartPainter } from './paint';
import { bootPyodideWorker } from './pyodide-boot';
import { decodeHostMessage, PROTOCOL_VERSION } from './protocol';
import {
  applyChartHostMessage,
  alphaHexToTransparency,
  composeColorValue,
  duplicateTitleIndices,
  enumOptionLabels,
  groupInputs,
  inlineRows,
  initialChartState,
  isInvalidDeclaration,
  splitHexColor,
  validateInput,
  type ChartViewState,
  type UserDrawing,
} from './state';
import {
  buildStrategyReport,
  formatPercent,
  formatPlain,
  formatProfitFactor,
  formatResult,
  formatSigned,
  parseSide,
  parseStrategyFilter,
  strategyTradesCsv,
  tradeMatchesFilter,
  type MetricTrade,
  type RoundTrip,
  type StrategyReport,
  type StrategyTableFilter,
} from './strategy-metrics';
import {
  PINE_SYMBOL_CATEGORIES,
  filterPineSymbols,
  type PineSymbolCategory,
} from '../../../src/pine/glyphs';
import { PINE_COLOR_LIST } from '../../../src/pine/colors';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

let disposed = false;
let state: ChartViewState = initialChartState();
let painter: ChartPainter | null = null;
let overlay: DrawingOverlay | null = null;
let apiRef: VsCodeApi | null = null;
let rangeUnsub: (() => void) | null = null;
let crosshairUnsub: (() => void) | null = null;
const placer = createDrawingPlacer();
/** Text tool: point chosen on the chart, waiting for the inline label editor. */
let pendingTextPoint: ChartPoint | null = null;
let textInputEl: HTMLInputElement | null = null;
const hiddenPlots = new Set<string>();
const OPEN_SOURCE_TOOL = 'open-source';
/** Hide overlays when static lookahead grep fired. Not a live-safe proof. */
let liveSafe = false;
/** Table-only filter. Round trips and metric cards stay on the full list. */
let strategyFilter: StrategyTableFilter = 'all';
/** Auto-open the bottom pane once per strategy (re)appearance; user may close freely. */
let hadStrategy = false;
/** Active bottom-pane tab. */
let activeBottomTab: 'strategy' | 'logs' | 'glyphs' = 'strategy';
/** Glyph reference UI state. */
let glyphCategory: PineSymbolCategory | 'all' = 'all';
let glyphQuery = '';
let glyphsRendered = false;
let colorsRendered = false;
/** Skip rebuilding inputs while the host payload is unchanged (keeps typed edits). */
let lastInputsFp = '';
/** Number of fields currently failing validation; gates the Apply button. */
let inputsErrorCount = 0;
/**
 * Which face of the inputs dialog is showing. `'main'` is the normal form;
 * `'confirm'` is the review step shown when at least one declaration carries
 * `confirm: true` and the user clicked Apply. Confirm mode shows only the
 * confirm-gated rows and swaps the footer for Back / Apply and run.
 */
let inputsMode: 'main' | 'confirm' = 'main';

function postReady(api: VsCodeApi): void {
  if (disposed) return;
  api.postMessage({
    v: PROTOCOL_VERSION,
    type: 'webview.ready',
    payload: {
      view: 'chart',
      capabilities: [
        'chart-shell',
        'chart-full',
        'chart-delta',
        'drawing-trendline',
        'plot-kinds',
        'strategy',
        'inputs',
      ],
    },
    ts: Date.now(),
  });
}

function postRequestReload(api: VsCodeApi): void {
  if (disposed) return;
  try {
    api.postMessage({
      v: PROTOCOL_VERSION,
      type: 'chart.requestReload',
      payload: {},
      ts: Date.now(),
    });
  } catch {
    // host may be gone
  }
}

function postSetTool(api: VsCodeApi, tool: string): void {
  if (disposed) return;
  try {
    api.postMessage({
      v: PROTOCOL_VERSION,
      type: 'drawing.setTool',
      payload: { tool },
      ts: Date.now(),
    });
  } catch {
    // host may be gone
  }
}

function postViewport(api: VsCodeApi): void {
  if (disposed) return;
  const chart = painter?.getChart();
  if (!chart) return;
  let range: { from: number; to: number } | null = null;
  try {
    range = chart.timeScale().getVisibleLogicalRange() as { from: number; to: number } | null;
  } catch {
    return;
  }
  if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) return;
  try {
    api.postMessage({
      v: PROTOCOL_VERSION,
      type: 'chart.viewport',
      payload: { from: range.from, to: range.to },
      ts: Date.now(),
    });
  } catch {
    // host may be gone
  }
}

function postCommit(api: VsCodeApi, drawing: UserDrawing): void {
  if (disposed) return;
  try {
    api.postMessage({
      v: PROTOCOL_VERSION,
      type: 'drawing.commit',
      payload: {
        id: drawing.id,
        tool: drawing.tool,
        points: drawing.points.map((p) => ({ time: p.time, price: p.price })),
        ...(drawing.text !== undefined ? { text: drawing.text } : {}),
      },
      ts: Date.now(),
    });
  } catch {
    // host may be gone
  }
}

/** Commit the pending inline text edit (empty text cancels). */
function commitTextInput(): void {
  const input = textInputEl;
  const point = pendingTextPoint;
  textInputEl = null;
  pendingTextPoint = null;
  const stage = document.getElementById('chart-stage');
  if (input) {
    input.removeEventListener('keydown', onTextInputKeydown);
    input.remove();
  }
  if (stage) stage.classList.remove('is-editing-text');
  const text = input?.value.trim() ?? '';
  if (!point || !text) return;
  const drawing: UserDrawing = { id: nextDrawingId(), tool: 'text', points: [point], text };
  state = { ...state, drawings: [...state.drawings.filter((d) => d.id !== drawing.id), drawing] };
  if (apiRef) postCommit(apiRef, drawing);
  redrawOverlay();
}

function cancelTextInput(): void {
  if (textInputEl) {
    textInputEl.removeEventListener('keydown', onTextInputKeydown);
    textInputEl.remove();
    textInputEl = null;
  }
  pendingTextPoint = null;
  const stage = document.getElementById('chart-stage');
  stage?.classList.remove('is-editing-text');
}

function onTextInputKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitTextInput();
  } else if (event.key === 'Escape') {
    event.stopPropagation();
    cancelTextInput();
  }
}

function openTextInput(anchorClient: { x: number; y: number }, point: ChartPoint): void {
  cancelTextInput();
  const stage = document.getElementById('chart-stage');
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  pendingTextPoint = point;
  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'chart-text-input';
  input.className = 'chart-text-input';
  input.maxLength = 256;
  input.placeholder = 'Label…';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.style.left = `${Math.max(4, anchorClient.x - rect.left - 8)}px`;
  input.style.top = `${Math.max(4, anchorClient.y - rect.top - 12)}px`;
  input.addEventListener('keydown', onTextInputKeydown);
  input.addEventListener('blur', () => commitTextInput());
  input.addEventListener('mousedown', (event) => event.stopPropagation());
  input.addEventListener('click', (event) => event.stopPropagation());
  stage.appendChild(input);
  stage.classList.add('is-editing-text');
  textInputEl = input;
  window.setTimeout(() => input.focus(), 0);
}

function redrawOverlay(): void {
  if (disposed || !overlay) return;
  overlay.redraw(state.drawings, placer.getDraft(), state.engineDrawings);
}

function ensurePainter(): ChartPainter | null {
  if (disposed) return null;
  if (painter) return painter;
  const host = document.getElementById('chart-host');
  if (!host) return null;
  painter = createChartPainter(host);
  rangeUnsub = painter.onVisibleRangeChange(() => {
    redrawOverlay();
    renderDebugCursor();
    if (apiRef) postViewport(apiRef);
  });
  crosshairUnsub = painter.onCrosshair((sample) => {
    renderDataWindow(sample);
  });
  return painter;
}

function ensureOverlay(): DrawingOverlay | null {
  if (disposed) return null;
  if (overlay) return overlay;
  const svg = document.getElementById('drawing-overlay');
  if (!svg || !(svg instanceof SVGSVGElement)) return null;
  overlay = createDrawingOverlay(svg, () =>
    createLwcCoordAdapter(painter?.getChart() ?? null, painter?.getSeries() ?? null),
  );
  return overlay;
}

const RUN_STATUS_PULSE = new Set(['ok', 'error', 'plugins', 'running', 'stopped']);

const RUN_STATUS_LABEL: Record<string, string> = {
  running: 'Running…',
  stopped: 'Stopped',
  error: 'Run failed',
};

function renderPlotCount(plots: ChartViewState['plots']): void {
  const el = document.getElementById('chart-plot-count');
  if (!el) return;
  const n = Array.isArray(plots) ? plots.length : 0;
  el.setAttribute('data-plot-count', String(n));
  if (n > 0) {
    el.hidden = false;
    el.textContent = String(n);
    el.title = n === 1 ? '1 plot' : `${n} plots`;
    el.setAttribute('aria-label', el.title);
  } else {
    el.hidden = true;
    el.textContent = '';
    el.removeAttribute('title');
    el.removeAttribute('aria-label');
  }
}

function formatNum(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(4);
}

function legendTitle(seriesKey: string): string {
  const parts = seriesKey.split('|').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]} · ${parts[parts.length - 1]}`;
  }
  return seriesKey || 'AXIS';
}

function renderLegend(): void {
  const title = document.getElementById('chart-legend-title');
  if (title) title.textContent = legendTitle(state.seriesKey);
  const list = document.getElementById('chart-legend-plots');
  if (!list) return;
  list.replaceChildren();
  for (const plot of state.plots) {
    const li = document.createElement('li');
    li.className = 'chart-legend__plot';
    if (hiddenPlots.has(plot.id)) li.classList.add('is-hidden');
    li.textContent = plot.id;
    list.append(li);
  }
}

function renderLayers(): void {
  const list = document.getElementById('chart-layers-list');
  if (!list) return;
  list.replaceChildren();
  if (state.plots.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'chart-layers__item';
    empty.textContent = 'No plots';
    list.append(empty);
    return;
  }
  for (const plot of state.plots) {
    const li = document.createElement('li');
    li.className = 'chart-layers__item';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !hiddenPlots.has(plot.id);
    box.dataset.plotId = plot.id;
    const label = document.createElement('span');
    label.textContent = plot.id;
    li.append(box, label);
    list.append(li);
  }
}

function renderDataWindow(sample: ChartCrosshairSample): void {
  const table = document.getElementById('chart-data-table');
  if (!table) return;
  table.replaceChildren();
  const rows: Array<[string, string]> = [];
  const bar = sample.bar;
  if (bar) {
    rows.push(['Time', String(bar.time)]);
    rows.push(['Open', formatNum(bar.open)]);
    rows.push(['High', formatNum(bar.high)]);
    rows.push(['Low', formatNum(bar.low)]);
    rows.push(['Close', formatNum(bar.close)]);
    if (bar.volume !== undefined) rows.push(['Volume', formatNum(bar.volume)]);
  } else {
    rows.push(['Bar', '—']);
  }
  for (const plot of sample.plots) {
    rows.push([plot.id, formatNum(plot.value)]);
  }
  const body = document.createElement('tbody');
  for (const [k, v] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.textContent = k;
    const td = document.createElement('td');
    td.textContent = v;
    tr.append(th, td);
    body.append(tr);
  }
  table.append(body);
}

function setChromeOpen(which: 'layers' | 'data' | null): void {
  const layers = document.getElementById('chart-layers');
  const data = document.getElementById('chart-data-window');
  if (layers) layers.hidden = which !== 'layers';
  if (data) data.hidden = which !== 'data';
  const layersBtn = document.getElementById('tool-layers');
  const dataBtn = document.getElementById('tool-data');
  layersBtn?.setAttribute('aria-pressed', which === 'layers' ? 'true' : 'false');
  dataBtn?.setAttribute('aria-pressed', which === 'data' ? 'true' : 'false');
  layersBtn?.classList.toggle('is-active', which === 'layers');
  dataBtn?.classList.toggle('is-active', which === 'data');
}

function toggleLegend(): void {
  const legend = document.getElementById('chart-legend');
  if (!legend) return;
  legend.hidden = !legend.hidden;
  const btn = document.getElementById('tool-legend');
  btn?.setAttribute('aria-pressed', legend.hidden ? 'false' : 'true');
  btn?.classList.toggle('is-active', !legend.hidden);
}

function toggleFullscreen(): void {
  const shell = document.getElementById('chart-shell');
  if (!shell) return;
  const doc = shell.ownerDocument;
  try {
    if (doc.fullscreenElement) {
      void doc.exitFullscreen();
      return;
    }
  } catch {
    // fall through to class toggle
  }
  if (typeof shell.requestFullscreen === 'function') {
    void shell.requestFullscreen().catch(() => {
      shell.classList.toggle('is-fullscreen');
    });
    return;
  }
  shell.classList.toggle('is-fullscreen');
}

function applyHiddenPlots(): void {
  if (!painter) return;
  for (const plot of state.plots) {
    painter.setPlotVisible(plot.id, !hiddenPlots.has(plot.id));
  }
}

function viewState(): ChartViewState {
  if (liveSafe && state.lookahead?.tainted) {
    return { ...state, plots: [], strategy: undefined };
  }
  return state;
}

function paintView(): void {
  const p = ensurePainter();
  p?.apply(viewState());
  const host = document.getElementById('chart-host');
  host?.classList.toggle(
    'is-lookahead-tainted',
    Boolean(state.lookahead?.tainted) && !liveSafe,
  );
  syncPaneChrome();
}

function refreshLiveSafeBtn(): void {
  const btn = document.getElementById('tool-live-safe');
  if (!btn) return;
  const tainted = Boolean(state.lookahead?.tainted);
  btn.hidden = !tainted;
  btn.setAttribute('aria-pressed', liveSafe ? 'true' : 'false');
  btn.classList.toggle('is-active', liveSafe);
}

function syncPaneChrome(): void {
  const group = document.getElementById('chart-pane-chrome');
  const volBtn = document.getElementById('chart-toggle-volume-pane');
  const oscBtn = document.getElementById('chart-toggle-oscillator-pane');
  if (!group || !volBtn || !oscBtn) return;
  const sub = painter?.subpaneState();
  const show = Boolean(sub?.volume || sub?.oscillator);
  group.hidden = !show;
  volBtn.hidden = !sub?.volume;
  oscBtn.hidden = !sub?.oscillator;
  const volExpanded = Boolean(sub?.volume) && !sub?.collapsed.volume;
  const oscExpanded = Boolean(sub?.oscillator) && !sub?.collapsed.oscillator;
  volBtn.setAttribute('aria-pressed', volExpanded ? 'true' : 'false');
  oscBtn.setAttribute('aria-pressed', oscExpanded ? 'true' : 'false');
  volBtn.classList.toggle('is-active', volExpanded);
  oscBtn.classList.toggle('is-active', oscExpanded);
}

function refreshChrome(): void {
  renderPlotCount(state.plots);
  renderWindowChip();
  renderAlertsChip();
  renderInputs();
  renderStrategy();
  renderLogs();
  renderEngineTables();
  renderLegend();
  renderLayers();
  applyHiddenPlots();
  refreshLiveSafeBtn();
  syncPaneChrome();
  renderDebugCursor();
  renderDataWindow(painter?.lastSample() ?? { bar: null, plots: [] });
}

function isRunBusy(): boolean {
  return document.getElementById('chart-shell')?.getAttribute('data-run-busy') === '1';
}

function syncApplyBusy(): void {
  const busy = isRunBusy() || inputsErrorCount > 0;
  const btn = document.getElementById('chart-inputs-apply');
  if (btn instanceof HTMLButtonElement) btn.disabled = busy;
  const run = document.getElementById('chart-inputs-confirm-run');
  if (run instanceof HTMLButtonElement) run.disabled = busy;
}

function inputsDialog(): HTMLDialogElement | null {
  const dialog = document.getElementById('chart-inputs');
  return dialog instanceof HTMLDialogElement ? dialog : null;
}

function syncInputsToggle(): void {
  const dialog = inputsDialog();
  const toggle = document.getElementById('chart-toggle-inputs');
  if (!dialog || !toggle) return;
  const open = dialog.open;
  toggle.setAttribute('aria-pressed', open ? 'true' : 'false');
  toggle.classList.toggle('is-active', open);
}

function closeInputsDialog(): void {
  const dialog = inputsDialog();
  if (dialog?.open) dialog.close();
}

const CONFIRM_NOTE_ID = 'chart-inputs-confirm-note';

function confirmGateIndices(): number[] {
  const out: number[] = [];
  (state.inputs ?? []).forEach((def, index) => {
    if (def.confirm === true) out.push(index);
  });
  return out;
}

function hasConfirmInputs(): boolean {
  return (state.inputs ?? []).some((def) => def.confirm === true);
}

function confirmNoteText(): string {
  const confirms = (state.inputs ?? []).filter((def) => def.confirm === true);
  const hasTimeOrPrice = confirms.some((def) => def.type === 'time' || def.type === 'price');
  const base =
    'These inputs are marked to confirm before running. Review the highlighted values, then choose Apply and run — or Back to edit.';
  return hasTimeOrPrice
    ? `${base} Time and price values cannot be picked from the chart; enter them manually.`
    : base;
}

/**
 * Reflect `inputsMode` in the DOM: footer buttons, dialog title, per-row
 * visibility, and the confirm note. Rows/pairs/groups carry `data-confirm`
 * ('true' | 'false'); the hidden attribute removes them from the tab order.
 */
function syncInputsMode(): void {
  // Confirm mode is meaningless without confirm-gated declarations (e.g. the
  // script changed under us) — fall back to main rather than strand the user.
  if (inputsMode === 'confirm' && !hasConfirmInputs()) inputsMode = 'main';
  const confirmMode = inputsMode === 'confirm';
  const setHidden = (id: string, hidden: boolean): void => {
    const el = document.getElementById(id);
    if (el) el.hidden = hidden;
  };
  setHidden('chart-inputs-apply', confirmMode);
  setHidden('chart-inputs-dismiss', confirmMode);
  setHidden('chart-inputs-confirm-cancel', !confirmMode);
  setHidden('chart-inputs-confirm-run', !confirmMode);
  const title = document.getElementById('chart-inputs-title');
  if (title) title.textContent = confirmMode ? 'Confirm inputs' : 'Inputs';
  const fields = document.getElementById('chart-inputs-fields');
  if (fields) {
    for (const el of Array.from(fields.querySelectorAll<HTMLElement>('[data-confirm]'))) {
      el.hidden = confirmMode && el.dataset.confirm !== 'true';
    }
    let note = fields.querySelector<HTMLElement>(`#${CONFIRM_NOTE_ID}`);
    if (confirmMode) {
      if (!note) {
        note = document.createElement('p');
        note.id = CONFIRM_NOTE_ID;
        note.className = 'chart-inputs-confirm-note';
        fields.prepend(note);
      }
      note.textContent = confirmNoteText();
      note.hidden = false;
    } else {
      note?.remove();
    }
  }
  syncApplyBusy();
}

function setInputsMode(mode: 'main' | 'confirm'): void {
  const changed = inputsMode !== mode;
  inputsMode = mode;
  syncInputsMode();
  refreshValidation();
  if (!changed) return;
  if (mode === 'confirm') {
    const fields = document.getElementById('chart-inputs-fields');
    const first = fields?.querySelector<HTMLElement>('[data-confirm="true"] [data-input-index]');
    (first ?? document.getElementById('chart-inputs-confirm-run'))?.focus();
    return;
  }
  // Returning to main: hand focus back to the button that led here.
  document.getElementById('chart-inputs-apply')?.focus();
}

function renderWindowChip(): void {
  const el = document.getElementById('chart-window-chip');
  if (!el) return;
  const w = state.window;
  if (!w) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  const from = w.fromBar ?? '';
  const to = w.toBar ?? '';
  const total = w.totalBars ?? '';
  el.textContent = total !== '' ? `window ${from}–${to} / ${total}` : `window ${from}–${to}`;
}

function renderAlertsChip(): void {
  const el = document.getElementById('chart-alerts-chip');
  if (!el) return;
  if (state.alertsCount > 0) {
    el.hidden = false;
    el.textContent = `alerts ${state.alertsCount}`;
  } else {
    el.hidden = true;
    el.textContent = '';
  }
}

function inputScalar(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

type InputDef = ChartViewState['inputs'][number];

const KNOWN_INPUT_TYPES = new Set([
  'bool',
  'boolean',
  'int',
  'integer',
  'float',
  'double',
  'number',
  'price',
  'string',
  'text_area',
  'source',
  'timeframe',
  'symbol',
  'session',
  'color',
  'colour',
  'enum',
  'options',
]);

function isKnownInputType(type: string): boolean {
  return KNOWN_INPUT_TYPES.has(type.toLowerCase());
}

function controlId(index: number): string {
  return `chart-input-${index}`;
}

/** Accessible name when no visible label exists: `title || varName || id`. */
function controlAccessName(def: InputDef, index: number): string {
  return def.title || def.varName || def.id || `input-${index}`;
}

function stampControl(
  el: HTMLElement,
  def: InputDef,
  index: number,
  part?: string,
  opts?: { label?: string },
): void {
  const base = controlId(index);
  el.id = part ? `${base}-${part}` : base;
  el.dataset.inputType = def.type;
  el.dataset.inputIndex = String(index);
  el.dataset.inputTitle = def.title;
  if (part) el.dataset.part = part;
  if (opts?.label) {
    el.setAttribute('aria-label', opts.label);
    return;
  }
  if (!def.title) el.setAttribute('aria-label', controlAccessName(def, index));
}

function makeTextInput(
  def: InputDef,
  index: number,
  part: string | undefined,
  setup: (el: HTMLInputElement) => void,
  opts?: { label?: string },
): HTMLInputElement {
  const input = document.createElement('input');
  stampControl(input, def, index, part, opts);
  input.classList.add('chart-inputs__value');
  input.autocomplete = 'off';
  input.spellcheck = false;
  setup(input);
  return input;
}

function makeSelect(
  def: InputDef,
  index: number,
  options: readonly string[],
  current: string,
  part?: string,
  labels?: readonly string[],
): HTMLSelectElement {
  const select = document.createElement('select');
  stampControl(select, def, index, part);
  select.classList.add('chart-inputs__value');
  options.forEach((option, i) => {
    const node = document.createElement('option');
    node.value = option;
    node.textContent = labels?.[i] ?? option;
    if (option === current) node.selected = true;
    select.append(node);
  });
  return select;
}

function buildLabel(def: InputDef, forId: string): HTMLLabelElement {
  const label = document.createElement('label');
  label.className = def.title ? 'chart-inputs__label' : 'chart-inputs__label chart-inputs__label--empty';
  label.htmlFor = forId;
  label.textContent = def.title;
  return label;
}

/** Tooltip for one control: `?` button + role=tooltip span. Text only. */
function appendTooltip(field: HTMLElement, def: InputDef, index: number): void {
  const text = (def.tooltip ?? '').trim();
  if (!text) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chart-inputs__info';
  button.textContent = '?';
  const label = def.title.trim();
  button.setAttribute(
    'aria-label',
    label ? `Help for ${label}` : `Help for input ${index + 1}`,
  );
  button.setAttribute('aria-expanded', 'false');
  const tip = document.createElement('span');
  tip.className = 'chart-inputs__tooltip';
  tip.id = `chart-input-tip-${index}`;
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  button.setAttribute('aria-controls', tip.id);
  button.setAttribute('aria-describedby', tip.id);
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') === 'true';
    closeAllTooltips(field.ownerDocument);
    button.setAttribute('aria-expanded', open ? 'false' : 'true');
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      button.setAttribute('aria-expanded', 'false');
      event.preventDefault();
      event.stopPropagation();
    }
  });
  button.addEventListener('blur', () => button.setAttribute('aria-expanded', 'false'));
  field.append(button, tip);
}

function closeAllTooltips(root: ParentNode): void {
  for (const btn of Array.from(root.querySelectorAll('.chart-inputs__info[aria-expanded="true"]'))) {
    btn.setAttribute('aria-expanded', 'false');
  }
}

function addNote(field: HTMLElement, text: string): void {
  const note = document.createElement('p');
  note.className = 'chart-inputs__note';
  note.textContent = text;
  field.append(note);
}

function timePartsFromValue(value: unknown): { date: string; time: string } {
  const ms = typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
  if (!Number.isFinite(ms)) return { date: '', time: '' };
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  };
}

interface BuiltField {
  field: HTMLElement;
  /** id of the control the row label points at. */
  primaryId: string;
}

const SOURCE_FALLBACK = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'volume'] as const;

function buildField(def: InputDef, index: number, tooltip?: string): BuiltField {
  const field = document.createElement('div');
  field.className = 'chart-inputs__control';
  const type = def.type.toLowerCase();
  const base = controlId(index);
  const options = def.options ?? [];
  const invalidDeclaration = isInvalidDeclaration(def);

  if (!isKnownInputType(type)) {
    // Never fall back to an editable control for an unknown declaration.
    const badge = document.createElement('p');
    badge.className = 'chart-inputs__unsupported';
    badge.textContent = `Unsupported input type: ${def.type}`;
    field.append(badge);
    if (tooltip) appendTooltip(field, def, index);
    appendError(field, index);
    return { field, primaryId: base };
  }

  if (invalidDeclaration) {
    const readonly = makeTextInput(def, index, undefined, (el) => {
      el.type = 'text';
      el.value = inputScalar(def.defval ?? def.value);
      el.readOnly = true;
    });
    field.append(readonly);
    appendError(field, index);
    if (tooltip) appendTooltip(field, def, index);
    return { field, primaryId: base };
  }

  let primaryId = base;

  if (type === 'bool' || type === 'boolean') {
    const input = document.createElement('input');
    stampControl(input, def, index);
    input.type = 'checkbox';
    input.className = 'chart-inputs__check';
    input.checked = Boolean(def.value);
    field.append(input);
  } else if (type === 'int' || type === 'integer') {
    if (options.length > 0) {
      field.append(makeSelect(def, index, options, inputScalar(def.value)));
    } else {
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'number';
          el.inputMode = 'numeric';
          el.step = def.step !== undefined && def.step > 0 ? String(def.step) : '1';
          if (def.min !== undefined) el.min = String(def.min);
          if (def.max !== undefined) el.max = String(def.max);
          el.value = inputScalar(def.value);
        }),
      );
    }
  } else if (type === 'float' || type === 'double' || type === 'number' || type === 'price') {
    if (options.length > 0) {
      field.append(makeSelect(def, index, options, inputScalar(def.value)));
    } else {
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'number';
          el.inputMode = 'decimal';
          el.step = def.step !== undefined && def.step > 0 ? String(def.step) : 'any';
          if (def.min !== undefined) el.min = String(def.min);
          if (def.max !== undefined) el.max = String(def.max);
          el.value = inputScalar(def.value);
        }),
      );
    }
  } else if (type === 'string' || type === 'options') {
    if (options.length > 0) {
      field.append(makeSelect(def, index, options, inputScalar(def.value)));
    } else {
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'text';
          el.maxLength = 40960;
          el.value = inputScalar(def.value);
        }),
      );
    }
  } else if (type === 'text_area') {
    const area = document.createElement('textarea');
    stampControl(area, def, index);
    area.classList.add('chart-inputs__value', 'chart-inputs__textarea');
    area.rows = 4;
    area.maxLength = 40960;
    area.spellcheck = false;
    area.value = inputScalar(def.value);
    field.append(area);
  } else if (type === 'source') {
    if (def.options !== undefined && def.options.length === 0) {
      // Engine reported the source list as unavailable — never fake a dropdown.
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'text';
          el.value = inputScalar(def.value);
        }),
      );
      addNote(field, 'source list unavailable');
    } else {
      const merged = [...new Set([...SOURCE_FALLBACK, ...options])];
      field.append(makeSelect(def, index, merged, inputScalar(def.value)));
    }
  } else if (type === 'timeframe') {
    if (options.length > 0) {
      field.append(makeSelect(def, index, options, inputScalar(def.value)));
    } else if (state.timeframeOptions && state.timeframeOptions.length > 0) {
      // Host-provided dropdown (no declared options). Keep the current value
      // selectable even when it is not one of the offered tokens.
      const current = inputScalar(def.value);
      const hostOptions = state.timeframeOptions;
      const merged =
        current && !hostOptions.includes(current) ? [current, ...hostOptions] : hostOptions;
      const labels = state.timeframe
        ? merged.map((option) =>
            option === state.timeframe ? `${option} (current chart)` : option,
          )
        : undefined;
      field.append(makeSelect(def, index, merged, current, undefined, labels));
    } else {
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'text';
          el.placeholder = '1D';
          el.value = inputScalar(def.value);
        }),
      );
    }
  } else if (type === 'symbol') {
    field.append(
      makeTextInput(def, index, undefined, (el) => {
        el.type = 'text';
        el.placeholder = 'Chart symbol';
        el.value = inputScalar(def.value);
      }),
    );
  } else if (type === 'session') {
    const [start = '', end = ''] = inputScalar(def.value).split('-');
    const startInput = makeTextInput(
      def,
      index,
      'start',
      (el) => {
        el.type = 'text';
        el.placeholder = '0600';
        el.maxLength = 4;
        el.inputMode = 'numeric';
        el.autocomplete = 'off';
        el.value = start;
        el.classList.add('chart-inputs__session-part');
      },
    );
    primaryId = startInput.id;
    const sep = document.createElement('span');
    sep.className = 'chart-inputs__session-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '–';
    const endInput = makeTextInput(
      def,
      index,
      'end',
      (el) => {
        el.type = 'text';
        el.placeholder = '1700';
        el.maxLength = 4;
        el.inputMode = 'numeric';
        el.autocomplete = 'off';
        el.value = end;
        el.classList.add('chart-inputs__session-part');
      },
      { label: def.title ? `${def.title} — end (hhmm)` : 'Session end (hhmm)' },
    );
    field.append(startInput, sep, endInput);
  } else if (type === 'time') {
    // No chart-timezone metadata reaches the webview yet — treat fields as UTC.
    const parts = timePartsFromValue(def.value);
    const dateInput = makeTextInput(
      def,
      index,
      'date',
      (el) => {
        el.type = 'date';
        el.value = parts.date;
        el.classList.add('chart-inputs__time-part');
      },
      { label: def.title ? `${def.title} — date` : 'Date (UTC)' },
    );
    primaryId = dateInput.id;
    const timeInput = makeTextInput(
      def,
      index,
      'time',
      (el) => {
        el.type = 'time';
        el.value = parts.time;
        el.classList.add('chart-inputs__time-part');
      },
      { label: def.title ? `${def.title} — time` : 'Time of day (UTC)' },
    );
    const utc = document.createElement('span');
    utc.className = 'chart-inputs__time-note';
    utc.textContent = 'UTC';
    utc.title = 'Values are interpreted as UTC until the host supplies the chart timezone.';
    field.append(dateInput, timeInput, utc);
  } else if (type === 'color' || type === 'colour') {
    const split = splitHexColor(inputScalar(def.value));
    if (split) {
      const color = document.createElement('input');
      stampControl(color, def, index);
      color.type = 'color';
      color.classList.add('chart-inputs__value', 'chart-inputs__color');
      color.value = split.hex;
      const alpha = makeTextInput(
        def,
        index,
        'alpha',
        (el) => {
          el.type = 'number';
          el.min = '0';
          el.max = '100';
          el.step = '1';
          el.inputMode = 'numeric';
          el.value = String(alphaHexToTransparency(split.alpha));
          el.classList.add('chart-inputs__alpha');
        },
        { label: 'Transparency (0–100)' },
      );
      const suffix = document.createElement('span');
      suffix.className = 'chart-inputs__alpha-suffix';
      suffix.setAttribute('aria-hidden', 'true');
      suffix.textContent = '%';
      field.append(color, alpha, suffix);
    } else {
      // Named/unparseable Pine color: text field with a warning, never a fake swatch.
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'text';
          el.value = inputScalar(def.value);
        }),
      );
      addNote(field, 'Unrecognized color value; enter a hex color like #1a2b3c.');
    }
  } else if (type === 'enum') {
    if (options.length > 0) {
      const { labels, titled } = enumOptionLabels(options, def.optionTitles);
      field.append(makeSelect(def, index, options, inputScalar(def.value), undefined, labels));
      if (!titled) addNote(field, 'enum titles unavailable');
    } else {
      field.append(
        makeTextInput(def, index, undefined, (el) => {
          el.type = 'text';
          el.value = inputScalar(def.value);
        }),
      );
    }
  }

  if (tooltip) appendTooltip(field, def, index);
  appendError(field, index);
  return { field, primaryId };
}

function duplicateBadge(): HTMLElement {
  const badge = document.createElement('span');
  badge.className = 'chart-inputs__duplicate';
  badge.textContent = 'duplicate title';
  badge.title = 'Another input uses this title; the engine applies the first declaration.';
  return badge;
}

function appendError(field: HTMLElement, index: number): void {
  const error = document.createElement('p');
  error.className = 'chart-inputs__error';
  error.id = `chart-input-error-${index}`;
  error.setAttribute('role', 'alert');
  error.hidden = true;
  field.append(error);
}

function tooltipFor(def: InputDef): string | undefined {
  const t = def.tooltip?.trim();
  return t ? t : undefined;
}

function buildRow(def: InputDef, index: number, duplicate = false): HTMLElement {
  const row = document.createElement('div');
  row.className = 'chart-inputs__row';
  row.dataset.confirm = def.confirm === true ? 'true' : 'false';
  if (duplicate) row.dataset.duplicate = 'true';
  const { field, primaryId } = buildField(def, index, tooltipFor(def));
  row.append(buildLabel(def, primaryId), field);
  if (duplicate) row.append(duplicateBadge());
  return row;
}

function buildInlineRow(
  rowDefs: InputDef[],
  indexOf: (def: InputDef) => number,
  duplicates: ReadonlySet<number>,
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'chart-inputs__row chart-inputs__row--inline';
  row.dataset.confirm = rowDefs.some((def) => def.confirm === true) ? 'true' : 'false';
  let tooltipIndex = -1;
  rowDefs.forEach((def, i) => {
    if (def.tooltip?.trim()) tooltipIndex = i;
  });
  rowDefs.forEach((def, i) => {
    const index = indexOf(def);
    const duplicate = duplicates.has(index);
    const pair = document.createElement('div');
    pair.className = 'chart-inputs__pair';
    pair.dataset.confirm = def.confirm === true ? 'true' : 'false';
    if (duplicate) pair.dataset.duplicate = 'true';
    const { field, primaryId } = buildField(def, index, i === tooltipIndex ? tooltipFor(def) : undefined);
    pair.append(buildLabel(def, primaryId), field);
    if (duplicate) pair.append(duplicateBadge());
    row.append(pair);
  });
  return row;
}

function buildInputsBody(defs: InputDef[]): HTMLElement[] {
  const indexOf = new Map<InputDef, number>(defs.map((def, i) => [def, i]));
  const at = (def: InputDef): number => indexOf.get(def) ?? 0;
  const duplicates = duplicateTitleIndices(defs);
  const sections = groupInputs(defs);
  const hasGroups = sections.some((section) => section.group !== '');
  const rowsOf = (list: InputDef[]): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    for (const rowDefs of inlineRows(list)) {
      const row = rowDefs[0] as InputDef;
      rows.push(
        rowDefs.length === 1
          ? buildRow(row, at(row), duplicates.has(at(row)))
          : buildInlineRow(rowDefs, at, duplicates),
      );
    }
    return rows;
  };
  const nodes: HTMLElement[] = [];
  for (const section of sections) {
    const rows = rowsOf(section.defs);
    if (!hasGroups) {
      nodes.push(...rows);
      continue;
    }
    const wrapper = document.createElement('section');
    wrapper.className = section.group
      ? 'chart-inputs__group'
      : 'chart-inputs__group chart-inputs__group--ungrouped';
    wrapper.dataset.confirm = section.defs.some((def) => def.confirm === true) ? 'true' : 'false';
    if (section.group) {
      wrapper.dataset.group = section.group;
      const heading = document.createElement('h3');
      heading.className = 'chart-inputs__group-title';
      heading.textContent = section.group;
      wrapper.append(heading);
    }
    wrapper.append(...rows);
    nodes.push(wrapper);
  }
  return nodes;
}


function readDefValue(def: InputDef, parts: Map<string, HTMLElement>): unknown {
  const type = def.type.toLowerCase();
  const main = parts.get('main') ?? parts.values().next().value;
  if (!main) return undefined;
  if (type === 'bool' || type === 'boolean') {
    return main instanceof HTMLInputElement ? main.checked : undefined;
  }
  if (type === 'session') {
    const start = parts.get('start');
    const end = parts.get('end');
    if (!(start instanceof HTMLInputElement) || !(end instanceof HTMLInputElement)) {
      return undefined;
    }
    const s = start.value.trim();
    const e = end.value.trim();
    return s === '' && e === '' ? '' : `${s}-${e}`;
  }
  if (type === 'time') {
    const date = parts.get('date');
    const time = parts.get('time');
    if (!(date instanceof HTMLInputElement) || !(time instanceof HTMLInputElement)) {
      return undefined;
    }
    // UTC until the host supplies the chart timezone (see buildField).
    if (!date.value || !time.value) return Number.NaN;
    const ms = Date.parse(`${date.value}T${time.value}:00Z`);
    return Number.isFinite(ms) ? ms : Number.NaN;
  }
  if (type === 'color' || type === 'colour') {
    if (main instanceof HTMLInputElement && main.type === 'color') {
      const alpha = parts.get('alpha');
      const t = alpha instanceof HTMLInputElement ? Number(alpha.value) : 0;
      return composeColorValue(main.value, Number.isFinite(t) ? t : 0) ?? main.value;
    }
    return main instanceof HTMLInputElement ? main.value : undefined;
  }
  if (main instanceof HTMLSelectElement) {
    const v = main.value;
    if (type === 'int' || type === 'integer') {
      const n = Number(v);
      return Number.isFinite(n) ? Math.trunc(n) : v;
    }
    if (type === 'float' || type === 'double' || type === 'number' || type === 'price') {
      const n = Number(v);
      return Number.isFinite(n) ? n : v;
    }
    return v;
  }
  if (main instanceof HTMLTextAreaElement) return main.value;
  if (main instanceof HTMLInputElement) {
    if (main.type === 'number') {
      const t = main.value.trim();
      if (!t) return '';
      const n = Number(t);
      if (!Number.isFinite(n)) return main.value;
      return type === 'int' || type === 'integer' ? Math.trunc(n) : n;
    }
    return main.value;
  }
  return undefined;
}

function collectPartsByIndex(fields: HTMLElement): Map<number, Map<string, HTMLElement>> {
  const partsByIndex = new Map<number, Map<string, HTMLElement>>();
  for (const el of Array.from(fields.querySelectorAll<HTMLElement>('[data-input-index]'))) {
    const index = Number(el.dataset.inputIndex);
    if (!Number.isFinite(index)) continue;
    const part = el.dataset.part ?? 'main';
    let parts = partsByIndex.get(index);
    if (!parts) {
      parts = new Map();
      partsByIndex.set(index, parts);
    }
    parts.set(part, el);
  }
  return partsByIndex;
}

function validateFieldAt(fields: HTMLElement, index: number): boolean {
  const def = (state.inputs ?? [])[index];
  if (!def) return true;
  const controls = Array.from(fields.querySelectorAll<HTMLElement>(`[data-input-index="${index}"]`));
  const errorEl = fields.querySelector<HTMLElement>(`#chart-input-error-${index}`);
  let valid = true;
  if (controls.length > 0) {
    const parts = new Map<string, HTMLElement>();
    for (const el of controls) parts.set(el.dataset.part ?? 'main', el);
    const error = validateInput(def, readDefValue(def, parts));
    if (error) {
      valid = false;
      if (errorEl) {
        errorEl.textContent = error.message;
        errorEl.hidden = false;
      }
      for (const el of controls) {
        el.setAttribute('aria-invalid', 'true');
        el.setAttribute('aria-describedby', `chart-input-error-${index}`);
      }
    }
  }
  if (valid) {
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
    for (const el of controls) {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
    }
  }
  return valid;
}

/** Re-validate every rendered row; updates the Apply button's disabled state. */
function refreshValidation(opts: { focusFirstInvalid?: boolean } = {}): number {
  const fields = document.getElementById('chart-inputs-fields');
  let invalid = 0;
  if (fields) {
    const count = (state.inputs ?? []).length;
    // In confirm mode only the confirm-gated rows are visible/editable, so
    // only they participate in validation. Hidden rows already passed main mode.
    const scoped = inputsMode === 'confirm' ? new Set(confirmGateIndices()) : null;
    for (let i = 0; i < count; i += 1) {
      if (scoped && !scoped.has(i)) continue;
      if (!validateFieldAt(fields, i)) invalid += 1;
    }
  }
  inputsErrorCount = invalid;
  syncApplyBusy();
  if (opts.focusFirstInvalid && invalid > 0 && fields) {
    fields.querySelector<HTMLElement>('[data-input-index][aria-invalid="true"]')?.focus();
  }
  return invalid;
}

function renderInputs(): void {
  const dialog = inputsDialog();
  const fields = document.getElementById('chart-inputs-fields');
  const toggle = document.getElementById('chart-toggle-inputs');
  if (!dialog || !fields || !toggle) return;
  const defs = state.inputs ?? [];
  if (defs.length === 0) {
    if (dialog.open) dialog.close();
    dialog.hidden = true;
    toggle.hidden = true;
    fields.replaceChildren();
    lastInputsFp = '';
    inputsErrorCount = 0;
    inputsMode = 'main';
    syncInputsMode();
    syncInputsToggle();
    syncApplyBusy();
    return;
  }
  // First reveal: show the toggle, but keep the dialog closed until the user opens it.
  dialog.hidden = false;
  toggle.hidden = false;
  syncInputsToggle();
  const fp = defs
    .map((d) =>
      [
        d.title,
        d.type,
        inputScalar(d.value),
        (d.options ?? []).join(','),
        d.min ?? '',
        d.max ?? '',
        d.step ?? '',
        d.group ?? '',
        d.inline ?? '',
        d.tooltip ?? '',
        d.display ?? '',
        d.confirm ?? '',
        String(d.defval ?? ''),
      ].join('\u0001'),
    )
    .join('\u0002');
  if (fp !== lastInputsFp) {
    lastInputsFp = fp;
    fields.replaceChildren(...buildInputsBody(defs));
  }
  syncInputsMode();
  refreshValidation();
}

function collectInputValues(): Array<{ id: string; value: unknown }> {
  const out: Array<{ id: string; value: unknown }> = [];
  const fields = document.getElementById('chart-inputs-fields');
  if (!fields) return out;
  const partsByIndex = collectPartsByIndex(fields);
  (state.inputs ?? []).forEach((def, index) => {
    const parts = partsByIndex.get(index);
    if (!parts) return; // unsupported-type row: nothing editable to send
    const value = readDefValue(def, parts);
    // Read-only invalid-declaration rows: do not re-send the broken default.
    if (validateInput(def, value)?.code === 'invalid-declaration') return;
    if (value === undefined) return;
    // NaN/Infinity are not JSON; the time row produces NaN when incomplete.
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    out.push({ id: def.id, value });
  });
  return out;
}

function postApplyInputs(): boolean {
  if (disposed || !apiRef) return false;
  if (refreshValidation({ focusFirstInvalid: true }) > 0) return false;
  try {
    apiRef.postMessage({
      v: PROTOCOL_VERSION,
      type: 'chart.applyInputs',
      payload: { inputs: collectInputValues() },
      ts: Date.now(),
    });
    return true;
  } catch {
    // host may be gone
    return false;
  }
}


function tradeBarIndex(t: { barIndex?: number; time?: number }): number | undefined {
  if (typeof t.barIndex === 'number' && Number.isFinite(t.barIndex)) return Math.trunc(t.barIndex);
  if (typeof t.time === 'number' && Number.isFinite(t.time)) {
    const time = t.time > 1e11 ? Math.round(t.time / 1000) : t.time;
    let best = -1;
    let bestDt = Number.POSITIVE_INFINITY;
    for (let i = 0; i < state.bars.length; i++) {
      const bar = state.bars[i];
      if (!bar || !Number.isFinite(bar.time)) continue;
      const dt = Math.abs(bar.time - time);
      if (dt < bestDt) {
        bestDt = dt;
        best = i;
      }
    }
    if (best >= 0) return best;
  }
  return undefined;
}

function postSelectTrade(barIndex: number): void {
  if (disposed || !apiRef) return;
  try {
    apiRef.postMessage({
      v: PROTOCOL_VERSION,
      type: 'chart.selectTrade',
      payload: { barIndex },
      ts: Date.now(),
    });
  } catch {
    // host gone
  }
}

function strategyCsv(): string {
  return strategyTradesCsv(state.strategy?.trades ?? []);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function toneClass(value: number | null, kind: 'signed' | 'drawdown'): string {
  if (value === null || !Number.isFinite(value)) return '';
  if (kind === 'drawdown') return value > 0 ? 'is-down' : '';
  if (value > 0) return 'is-up';
  if (value < 0) return 'is-down';
  return '';
}

function netTitle(source: StrategyReport['netProfitSource']): string {
  if (source === 'stats') return 'Reported net profit';
  if (source === 'trades') return 'Sum of closed trades';
  if (source === 'equity') return 'Last equity minus first';
  return 'No net profit in the run';
}

function formatNet(report: StrategyReport): string {
  if (report.netProfit === null) return '—';
  if (report.netProfitSource === 'trades') return formatResult(report.netProfit, report.resultUnit, true);
  return formatSigned(report.netProfit);
}

function profitFactorTitle(value: number | null): string {
  if (value === null) return 'Needs wins and losses';
  if (!Number.isFinite(value)) return 'No losing trades';
  return 'Gross profit / gross loss';
}

function metricCards(report: StrategyReport): Array<{ label: string; value: string; tone: string; title: string }> {
  const unitNote = report.resultUnit === 'points' ? ' Price points, no quantity.' : '';
  return [
    {
      label: 'Net profit',
      value: formatNet(report),
      tone: toneClass(report.netProfit, 'signed'),
      title: netTitle(report.netProfitSource),
    },
    {
      label: 'Closed trades',
      value: report.closedTrades === null ? '—' : formatPlain(report.closedTrades),
      tone: '',
      title: report.closedTrades === null ? 'Round trips not paired' : 'Closed round trips',
    },
    {
      label: 'Win rate',
      value: formatPercent(report.winRate),
      tone: '',
      title: report.winRate === null ? 'Needs priced round trips' : 'Winning closes / closed trades',
    },
    {
      label: 'Profit factor',
      value: formatProfitFactor(report.profitFactor),
      tone: '',
      title: profitFactorTitle(report.profitFactor),
    },
    {
      label: 'Average trade',
      value: formatResult(report.averageTrade, report.resultUnit, true),
      tone: toneClass(report.averageTrade, 'signed'),
      title: report.averageTrade === null ? 'Needs same-unit round trips' : `Mean closed result.${unitNote}`,
    },
    {
      label: 'Max drawdown',
      value: report.maxDrawdown === null ? '—' : formatPlain(report.maxDrawdown),
      tone: toneClass(report.maxDrawdown, 'drawdown'),
      title:
        report.maxDrawdown === null
          ? 'Needs an equity curve or priced round trips'
          : report.maxDrawdownSource === 'realized'
            ? 'Peak to trough of realized round-trip P&L (engine emits no equity curve)'
            : 'Peak to trough on equity',
    },
    {
      label: 'Gross profit',
      value: formatResult(report.grossProfit, report.resultUnit, true),
      tone: toneClass(report.grossProfit, 'signed'),
      title: report.grossProfit === null ? 'Needs same-unit round trips' : `Sum of winning closes.${unitNote}`,
    },
    {
      label: 'Gross loss',
      value: formatResult(report.grossLoss, report.resultUnit, true),
      tone: toneClass(report.grossLoss, 'signed'),
      title: report.grossLoss === null ? 'Needs same-unit round trips' : `Sum of losing closes.${unitNote}`,
    },
  ];
}

function syncStrategyFilterChips(panel: ParentNode): void {
  const chips = panel.querySelectorAll<HTMLElement>('[data-strategy-filter]');
  for (let i = 0; i < chips.length; i++) {
    const chip = chips.item(i);
    if (!chip) continue;
    const on = chip.dataset.strategyFilter === strategyFilter;
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    chip.classList.toggle('is-active', on);
  }
}

function paintNet(el: HTMLElement, report: StrategyReport): void {
  el.textContent = formatNet(report);
  el.title = netTitle(report.netProfitSource);
  el.classList.remove('is-up', 'is-down');
  const tone = toneClass(report.netProfit, 'signed');
  if (tone) el.classList.add(tone);
}

function clearStrategyReport(
  stats: HTMLElement,
  table: HTMLElement,
  metrics: HTMLElement | null,
  trips: HTMLElement | null,
  equityHost: HTMLElement | null,
): void {
  stats.textContent = '—';
  stats.removeAttribute('title');
  stats.classList.remove('is-up', 'is-down');
  table.replaceChildren();
  metrics?.replaceChildren();
  if (trips) {
    trips.replaceChildren();
    trips.hidden = true;
  }
  if (equityHost) {
    equityHost.hidden = true;
    equityHost.replaceChildren();
    equityHost.classList.remove('is-up', 'is-down');
    equityHost.removeAttribute('aria-label');
  }
}

function equitySparkSvg(points: readonly number[]): SVGSVGElement {
  const width = 240;
  const height = 28;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const first = points[0];
  if (first === undefined) return svg;
  let min = first;
  let max = first;
  for (const value of points) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const lastIndex = Math.max(points.length - 1, 1);
  const coords = points.map((value, index) => {
    const x = (index / lastIndex) * (width - 1);
    const y = span === 0 ? height / 2 : (1 - (value - min) / span) * (height - 2) + 1;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const area = document.createElementNS(SVG_NS, 'polygon');
  area.setAttribute('points', `0,${height} ${coords.join(' ')} ${width - 1},${height}`);
  area.setAttribute('fill', 'currentColor');
  area.setAttribute('opacity', '0.16');
  const line = document.createElementNS(SVG_NS, 'polyline');
  line.setAttribute('points', coords.join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-width', '1.25');
  line.setAttribute('stroke-linejoin', 'round');
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(area, line);
  return svg;
}

function paintStrategyEquity(host: HTMLElement | null, report: StrategyReport): void {
  if (!host) return;
  const pts = report.spark;
  const first = pts?.[0];
  const last = pts && pts.length > 0 ? pts[pts.length - 1] : undefined;
  if (!pts || first === undefined || last === undefined) {
    host.hidden = true;
    host.replaceChildren();
    host.classList.remove('is-up', 'is-down');
    host.removeAttribute('aria-label');
    return;
  }
  host.hidden = false;
  host.classList.toggle('is-up', last > first);
  host.classList.toggle('is-down', last < first);
  let label = 'Equity flat';
  if (last > first) label = 'Equity up';
  else if (last < first) label = 'Equity down';
  host.setAttribute('aria-label', label);
  host.replaceChildren(equitySparkSvg(pts));
}

function paintStrategyMetrics(host: HTMLElement | null, report: StrategyReport): void {
  if (!host) return;
  host.replaceChildren();
  for (const card of metricCards(report)) {
    const el = document.createElement('div');
    el.className = 'chart-strategy__metric';
    const label = document.createElement('span');
    label.className = 'chart-strategy__metric-label';
    label.textContent = card.label;
    label.title = card.label;
    const value = document.createElement('span');
    value.className = 'chart-strategy__metric-value';
    if (card.tone) value.classList.add(card.tone);
    value.textContent = card.value;
    value.title = card.title;
    el.append(label, value);
    host.append(el);
  }
}

function sideMark(direction: string | undefined): HTMLSpanElement {
  const span = document.createElement('span');
  const side = parseSide(direction);
  span.className = 'chart-strategy__mark';
  if (side === 'long') {
    span.classList.add('chart-strategy__mark--long');
    span.textContent = '▲';
    span.title = 'Long';
  } else if (side === 'short') {
    span.classList.add('chart-strategy__mark--short');
    span.textContent = '▼';
    span.title = 'Short';
  } else {
    span.classList.add('chart-strategy__mark--flat');
    span.textContent = '·';
    if (direction) span.title = direction;
  }
  return span;
}

function plainOrDash(value: number | null): string {
  return value === null ? '—' : formatPlain(value);
}

/** Compact local timestamp for a unix time (accepts seconds or ms). */
function formatTradeTime(time: number | undefined): string {
  if (typeof time !== 'number' || !Number.isFinite(time)) return '—';
  const ms = time > 1e11 ? time : time * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function numSpan(text: string, tone = ''): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'chart-strategy__num';
  if (tone) span.classList.add(tone);
  span.textContent = text;
  return span;
}

function fillTrip(el: HTMLElement, trip: RoundTrip): void {
  el.classList.add('chart-strategy__trip');
  el.append(sideMark(trip.direction ?? undefined));
  el.append(numSpan(plainOrDash(trip.entryPrice)));
  const arrow = document.createElement('span');
  arrow.className = 'chart-strategy__arrow';
  arrow.textContent = '→';
  el.append(arrow);
  el.append(numSpan(plainOrDash(trip.exitPrice)));
  el.append(numSpan(formatResult(trip.result, trip.resultUnit, true), toneClass(trip.result, 'signed')));
}

function tripBar(trip: RoundTrip): number | undefined {
  const entry = tradeBarIndex({
    barIndex: trip.entryBar ?? undefined,
    time: trip.entryTime ?? undefined,
  });
  if (entry !== undefined) return entry;
  return tradeBarIndex({
    barIndex: trip.exitBar ?? undefined,
    time: trip.exitTime ?? undefined,
  });
}

function paintStrategyTrips(host: HTMLElement | null, report: StrategyReport, tradeCount: number): void {
  if (!host) return;
  host.replaceChildren();
  if (tradeCount === 0) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  if (report.ambiguous || report.roundTrips.length === 0) {
    const note = document.createElement('p');
    note.className = 'chart-strategy__note';
    if (report.ambiguous) {
      note.textContent = 'Not paired';
      note.title = 'Entry and exit sequence is ambiguous';
    } else {
      note.textContent = 'No closed round trip';
    }
    host.append(note);
    return;
  }
  const list = document.createElement('ul');
  list.className = 'chart-strategy__trips-list';
  for (const trip of report.roundTrips) {
    const item = document.createElement('li');
    const bar = tripBar(trip);
    if (bar === undefined) {
      const el = document.createElement('div');
      if (trip.id) el.title = trip.id;
      fillTrip(el, trip);
      item.append(el);
    } else {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = tradeInspectTitle(bar);
      el.setAttribute('aria-label', `Inspect round trip at bar ${bar}`);
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        postSelectTrade(bar);
      });
      fillTrip(el, trip);
      item.append(el);
    }
    list.append(item);
  }
  host.append(list);
}

function appendTextCell(row: HTMLTableRowElement, text: string, className: string): void {
  const td = document.createElement('td');
  if (className) td.className = className;
  td.textContent = text;
  row.append(td);
}

function appendNumberCell(row: HTMLTableRowElement, value: number | undefined): void {
  const td = document.createElement('td');
  td.className = 'chart-strategy__num';
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    td.textContent = '—';
    td.classList.add('is-missing');
  } else {
    td.textContent = formatPlain(value);
  }
  row.append(td);
}

function renderEmptyRow(table: HTMLElement, text: string): void {
  const note = document.createElement('p');
  note.className = 'chart-strategy__empty';
  note.textContent = text;
  table.replaceChildren(note);
}

function tradeInspectTitle(barIndex: number): string {
  return `Click to inspect bar ${barIndex} — chart cursor + Variables`;
}

function bindTradeRowActivate(tr: HTMLTableRowElement, barIndex: number): void {
  tr.dataset.barIndex = String(barIndex);
  tr.title = tradeInspectTitle(barIndex);
  tr.tabIndex = 0;
  tr.setAttribute('role', 'button');
  tr.setAttribute('aria-label', `Inspect trade at bar ${barIndex}`);
  const activate = () => postSelectTrade(barIndex);
  tr.addEventListener('click', activate);
  tr.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    activate();
  });
}

function paintStrategyTable(table: HTMLElement, trades: readonly MetricTrade[]): void {
  const shown = trades.filter((trade) => tradeMatchesFilter(trade.kind, strategyFilter));
  if (trades.length === 0) {
    renderEmptyRow(table, 'No trades — run a strategy, then click a row to inspect');
    return;
  }
  if (shown.length === 0) {
    renderEmptyRow(table, strategyFilter === 'entries' ? 'No entries' : 'No exits');
    return;
  }
  const tbl = document.createElement('table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  const columns: Array<{ label: string; className: string }> = [
    { label: 'Id', className: 'chart-strategy__id' },
    { label: 'Kind', className: '' },
    { label: 'Side', className: 'chart-strategy__side' },
    { label: 'Qty', className: 'chart-strategy__num' },
    { label: 'Price', className: 'chart-strategy__num' },
    { label: 'Time', className: 'chart-strategy__num' },
    { label: 'Comment', className: 'chart-strategy__comment' },
  ];
  for (const column of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = column.label;
    if (column.className) th.className = column.className;
    hr.append(th);
  }
  thead.append(hr);
  const body = document.createElement('tbody');
  for (const trade of shown) {
    const tr = document.createElement('tr');
    const barIndex = tradeBarIndex(trade);
    if (barIndex !== undefined) {
      bindTradeRowActivate(tr, barIndex);
    }
    appendTextCell(tr, trade.id, 'chart-strategy__id');
    appendTextCell(tr, trade.kind, '');
    const side = document.createElement('td');
    side.className = 'chart-strategy__side';
    side.append(sideMark(trade.direction));
    tr.append(side);
    appendNumberCell(tr, trade.qty);
    appendNumberCell(tr, trade.price);
    appendTextCell(tr, formatTradeTime(trade.time), 'chart-strategy__num');
    const comment = document.createElement('td');
    comment.className = 'chart-strategy__comment';
    if (trade.comment) {
      comment.textContent = trade.comment;
      comment.title = trade.comment;
    }
    tr.append(comment);
    body.append(tr);
  }
  tbl.append(thead, body);
  table.replaceChildren(tbl);
}

function renderStrategy(): void {
  const panel = document.getElementById('chart-strategy');
  const stats = document.getElementById('chart-strategy-stats');
  const table = document.getElementById('chart-strategy-table');
  const toggle = document.getElementById('chart-toggle-strategy');
  if (!panel || !stats || !table || !toggle) return;
  syncStrategyFilterChips(panel);
  const metrics = document.getElementById('chart-strategy-metrics');
  const trips = document.getElementById('chart-strategy-trips');
  const equityHost = document.getElementById('chart-strategy-equity');
  const strat = state.strategy;
  const has = Boolean(strat && (strat.trades.length > 0 || strat.equity));
  if (!has || !strat) {
    // No strategy in this paint: keep whatever pane the user left open (it may
    // be showing Logs/Glyphs); the toggle stays available either way.
    hadStrategy = false;
    clearStrategyReport(stats, table, metrics, trips, equityHost);
    return;
  }
  if (!hadStrategy && panel.hidden) {
    // A strategy report just landed and the pane is closed: reveal it on the
    // Strategy tab (same auto-open the old dedicated toggle had).
    panel.hidden = false;
    selectBottomTab('strategy');
  }
  hadStrategy = true;
  const pressed = String(!panel.hidden);
  toggle.setAttribute('aria-pressed', pressed);
  toggle.classList.toggle('is-active', !panel.hidden);
  const report = buildStrategyReport({
    trades: strat.trades,
    equity: strat.equity,
    stats: strat.stats,
  });
  paintNet(stats, report);
  paintStrategyEquity(equityHost, report);
  paintStrategyMetrics(metrics, report);
  paintStrategyTrips(trips, report, strat.trades.length);
  paintStrategyTable(table, strat.trades);
}

function renderEngineTables(): void {
  const host = document.getElementById('chart-engine-tables');
  if (!host) return;
  const tables = (state.engineDrawings ?? []).filter((d) => d.type === 'table');
  if (tables.length === 0) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  host.hidden = false;
  host.replaceChildren();
  for (const t of tables) {
    const tbl = document.createElement('table');
    const cells = t.cells ?? [];
    const rows = Math.max(t.rows ?? 0, ...cells.map((c) => Number(c.row ?? 0) + 1), 0);
    const cols = Math.max(t.columns ?? 0, ...cells.map((c) => Number(c.col ?? 0) + 1), 0);
    const grid: Array<Array<Record<string, unknown> | undefined>> = [];
    for (let r = 0; r < rows; r++) grid.push(Array.from({ length: cols }));
    for (const c of cells) {
      const r = Number(c.row ?? 0);
      const col = Number(c.col ?? 0);
      if (grid[r]) grid[r][col] = c;
    }
    for (let r = 0; r < rows; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < cols; c++) {
        const td = document.createElement('td');
        const cell = grid[r]?.[c];
        td.textContent = cell ? String(cell.text ?? '') : '';
        if (cell && typeof cell.bgcolor === 'string') td.style.background = cell.bgcolor;
        if (cell && typeof cell.text_color === 'string') td.style.color = cell.text_color;
        tr.append(td);
      }
      tbl.append(tr);
    }
    host.append(tbl);
  }
}

/* ---- Bottom tab pane (Strategy / Logs / Glyphs) -------------------------- */

const BOTTOM_TABS = ['strategy', 'logs', 'glyphs'] as const;
type BottomTab = (typeof BOTTOM_TABS)[number];

function selectBottomTab(tab: BottomTab, options?: { focus?: boolean }): void {
  activeBottomTab = tab;
  for (const name of BOTTOM_TABS) {
    const tabEl = document.getElementById(`chart-tab-${name}`);
    const panel = document.getElementById(`chart-panel-${name}`);
    const selected = name === tab;
    if (tabEl) {
      tabEl.setAttribute('aria-selected', selected ? 'true' : 'false');
      tabEl.tabIndex = selected ? 0 : -1;
      if (selected && options?.focus) tabEl.focus();
    }
    if (panel) panel.hidden = !selected;
  }
}

function toggleBottomPane(): void {
  const panel = document.getElementById('chart-strategy');
  if (!panel) return;
  panel.hidden = !panel.hidden;
  const toggle = document.getElementById('chart-toggle-strategy');
  const pressed = String(!panel.hidden);
  toggle?.setAttribute('aria-pressed', pressed);
  toggle?.classList.toggle('is-active', !panel.hidden);
}

function onBottomTabKeydown(event: KeyboardEvent): void {
  if (
    event.key !== 'ArrowLeft' &&
    event.key !== 'ArrowRight' &&
    event.key !== 'Home' &&
    event.key !== 'End'
  ) {
    return;
  }
  const current = BOTTOM_TABS.indexOf(activeBottomTab);
  let next = current;
  if (event.key === 'ArrowLeft') next = (current - 1 + BOTTOM_TABS.length) % BOTTOM_TABS.length;
  else if (event.key === 'ArrowRight') next = (current + 1) % BOTTOM_TABS.length;
  else if (event.key === 'Home') next = 0;
  else next = BOTTOM_TABS.length - 1;
  event.preventDefault();
  selectBottomTab(BOTTOM_TABS[next] ?? 'strategy', { focus: true });
}

function formatLogTime(time: number): string {
  const ms = time > 1e11 ? time : time * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function renderLogs(): void {
  const list = document.getElementById('chart-logs-list');
  if (!list) return;
  const lines = state.logs;
  const badge = document.getElementById('chart-logs-badge');
  const summary = document.getElementById('chart-logs-summary');
  const empty = document.getElementById('chart-logs-empty');
  const clear = document.getElementById('chart-logs-clear');
  if (badge) {
    badge.hidden = lines.length === 0;
    badge.textContent = String(lines.length);
  }
  if (summary) {
    summary.textContent =
      lines.length === 0 ? 'No log lines' : `${lines.length} log line${lines.length === 1 ? '' : 's'}`;
  }
  if (empty) empty.hidden = lines.length > 0;
  if (clear instanceof HTMLButtonElement) clear.disabled = lines.length === 0;
  const rows = lines.map((line) => {
    const li = document.createElement('li');
    li.className = `chart-logs__row chart-logs__row--${line.level}`;
    const level = document.createElement('span');
    level.className = 'chart-logs__level';
    level.textContent = line.level;
    const msg = document.createElement('span');
    msg.className = 'chart-logs__msg';
    msg.textContent = line.message;
    li.append(level, msg);
    const meta: string[] = [];
    if (typeof line.bar === 'number') meta.push(`bar ${line.bar}`);
    if (typeof line.time === 'number') {
      const t = formatLogTime(line.time);
      if (t) meta.push(t);
    }
    if (meta.length > 0) {
      const metaEl = document.createElement('span');
      metaEl.className = 'chart-logs__meta';
      metaEl.textContent = meta.join(' · ');
      li.append(metaEl);
    }
    return li;
  });
  list.replaceChildren(...rows);
}

function setGlyphsStatus(message: string): void {
  const status = document.getElementById('chart-glyphs-status');
  if (status) status.textContent = message;
}

function renderGlyphCategories(): void {
  const host = document.getElementById('chart-glyphs-cats');
  if (!host) return;
  const cats: Array<{ id: PineSymbolCategory | 'all'; label: string; hint: string }> = [
    { id: 'all', label: 'All', hint: 'Every glyph' },
    ...PINE_SYMBOL_CATEGORIES,
  ];
  const buttons = cats.map((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chart-glyphs__chip';
    btn.textContent = cat.label;
    btn.title = cat.hint;
    const active = glyphCategory === cat.id;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('is-active', active);
    btn.addEventListener('click', () => {
      if (glyphCategory === cat.id) return;
      glyphCategory = cat.id;
      renderGlyphCategories();
      renderGlyphGrid();
    });
    return btn;
  });
  host.replaceChildren(...buttons);
}

function renderGlyphGrid(): void {
  const host = document.getElementById('chart-glyphs-grid');
  if (!host) return;
  const empty = document.getElementById('chart-glyphs-empty');
  const matches = filterPineSymbols(glyphQuery, { category: glyphCategory });
  if (empty) empty.hidden = matches.length > 0;
  const cells = matches.map((sym) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chart-glyphs__cell';
    const label = sym.hex ? `${sym.name} (${sym.hex})` : sym.name;
    btn.title = `${label} — click to copy`;
    btn.setAttribute('aria-label', `Copy ${label}`);
    const glyph = document.createElement('span');
    glyph.className = 'chart-glyphs__cell-char';
    glyph.textContent = sym.char;
    const hex = document.createElement('span');
    hex.className = 'chart-glyphs__cell-hex';
    hex.textContent = sym.hex ?? '';
    btn.append(glyph, hex);
    btn.addEventListener('click', () => {
      void copyText(sym.char).then((ok) => {
        setGlyphsStatus(ok ? `Copied ${sym.char} (${sym.hex ?? sym.name})` : 'Copy failed');
      });
    });
    return btn;
  });
  host.replaceChildren(...cells);
}

function renderColorGrid(): void {
  const host = document.getElementById('chart-colors-grid');
  if (!host || colorsRendered) return;
  const cells = PINE_COLOR_LIST.map((entry) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chart-colors__swatch';
    btn.title = `Copy color.${entry.name}`;
    btn.setAttribute('aria-label', `Copy color.${entry.name}`);
    const chip = document.createElement('span');
    chip.className = 'chart-colors__chip';
    chip.style.background = entry.hex;
    const name = document.createElement('span');
    name.className = 'chart-colors__name';
    name.textContent = `color.${entry.name}`;
    btn.append(chip, name);
    btn.addEventListener('click', () => {
      void copyText(`color.${entry.name}`).then((ok) => {
        setGlyphsStatus(ok ? `Copied color.${entry.name}` : 'Copy failed');
      });
    });
    return btn;
  });
  host.replaceChildren(...cells);
  colorsRendered = true;
}

function renderGlyphs(): void {
  if (!glyphsRendered) {
    renderGlyphCategories();
    glyphsRendered = true;
  }
  renderGlyphGrid();
  renderColorGrid();
}

/** Clipboard copy with legacy fallback. Resolves false when both paths fail. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', 'true');
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function copyCsv(): void {
  void copyText(strategyCsv());
}

// plugin chips removed in lightweight core (no plugins studio)

function applyRunStatus(raw: unknown, message?: unknown): void {
  const shell = document.getElementById('chart-shell');
  if (!shell) return;
  const status = typeof raw === 'string' ? raw.trim() : '';
  const fromHost = typeof message === 'string' ? message.trim() : '';
  const label = fromHost || RUN_STATUS_LABEL[status] || '';
  const busy = status === 'running';
  shell.setAttribute('data-run-busy', busy ? '1' : '0');
  shell.setAttribute('aria-busy', busy ? 'true' : 'false');
  const chip = document.getElementById('chart-run-status');
  if (chip) {
    if (!label) {
      chip.hidden = true;
      chip.textContent = '';
      chip.removeAttribute('data-state');
    } else {
      chip.hidden = false;
      chip.textContent = label;
      chip.setAttribute('data-state', status);
    }
  }
  syncApplyBusy();
  if (!RUN_STATUS_PULSE.has(status)) return;
  try {
    // Retrigger the 300ms pulse when the same status repeats.
    shell.removeAttribute('data-run-status');
    void shell.getBoundingClientRect();
    shell.setAttribute('data-run-status', status);
  } catch {
    // detached / hostile DOM
  }
}

/** True while the shared status chip is showing a host.error (not a run status). */
let hostErrorChipShown = false;

/**
 * Surface `host.error` (e.g. HISTORY_FETCH when venue bars fail) on the
 * shared in-chart status chip (role="status"), so a blank chart always shows
 * a reason. Cleared when a chart.full / chart.init repaint arrives (reducer
 * drops state.hostError) or when a run status takes the chip over.
 */
function syncHostErrorChip(): void {
  const chip = document.getElementById('chart-run-status');
  const shell = document.getElementById('chart-shell');
  const err = state.hostError;
  if (err) {
    const isHistoryFetch = err.code === 'HISTORY_FETCH';
    const hint = 'Check Pick Data / venue (axis.datafeed.exchange).';
    if (chip) {
      chip.hidden = false;
      chip.textContent = isHistoryFetch ? `Bars unavailable — ${err.message}` : err.message;
      chip.setAttribute('data-state', 'error');
      chip.title = isHistoryFetch ? `${err.message} — ${hint}` : err.message;
    }
    if (shell) shell.setAttribute('data-run-status', 'error');
    hostErrorChipShown = true;
    return;
  }
  if (!hostErrorChipShown) return;
  hostErrorChipShown = false;
  if (chip) {
    chip.hidden = true;
    chip.textContent = '';
    chip.removeAttribute('data-state');
    chip.removeAttribute('title');
  }
  shell?.removeAttribute('data-run-status');
}

function debugBarCaption(index: number): string {
  const count = state.bars.length;
  const shown = count > 0 ? Math.min(Math.max(0, index), count - 1) : index;
  return count > 0 ? `Bar ${shown + 1} of ${count}` : `Bar ${shown + 1}`;
}

function renderDebugCursor(): void {
  syncDebugButtons();
  const cursor = document.getElementById('chart-debug-cursor');
  const tag = document.getElementById('chart-debug-cursor-label');
  const readout = document.getElementById('chart-debug-readout');
  const shell = document.getElementById('chart-shell');
  const idx = state.debugBarIndex;
  if (idx === null || !Number.isFinite(idx)) {
    if (cursor) cursor.hidden = true;
    if (readout) {
      readout.hidden = true;
      readout.textContent = '';
    }
    shell?.removeAttribute('data-debug-bar');
    return;
  }
  const index = Math.trunc(idx);
  const count = state.bars.length;
  const shown = count > 0 ? Math.min(Math.max(0, index), count - 1) : Math.max(0, index);
  const text = debugBarCaption(shown);
  if (readout) {
    readout.hidden = false;
    readout.textContent = text;
  }
  shell?.setAttribute('data-debug-bar', String(shown));
  if (!cursor) return;
  const bar = state.bars[shown];
  let x: number | null = null;
  if (bar && Number.isFinite(bar.time) && Number.isFinite(bar.close)) {
    const coords = createLwcCoordAdapter(painter?.getChart() ?? null, painter?.getSeries() ?? null);
    x = coords.toPixel({ time: bar.time, price: bar.close })?.x ?? null;
  }
  cursor.hidden = false;
  cursor.classList.toggle('is-fallback', x === null);
  cursor.style.left = x === null ? '50%' : `${x}px`;
  if (tag) tag.textContent = text;
}

// --- Drawing tools flyout -------------------------------------------------
// Popover-based menu per modern-web-guidance `menu`: popover=auto on the
// menu, `command`/`commandfor` invoker on the trigger (feature-detected, with
// a click fallback), focusgroup keyboard support (with a roving-focus
// fallback when `focusGroup` is unavailable), items are menuitemradio.
const DRAWING_MENU_ID = 'chart-drawing-tools';
const DRAWING_TRIGGER_ID = 'tool-drawing-menu';
const HOVER_OPEN_DELAY_MS = 150;
const HOVER_CLOSE_DELAY_MS = 300;

const drawingHoverCapable =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: hover) and (pointer: fine)')
    : undefined;

let drawingHoverOpenTimer: number | null = null;
let drawingHoverCloseTimer: number | null = null;
let drawingMenuEnterOnOpen = false;
let defaultDrawingTriggerIcon: string | null = null;

function drawingMenuElements(): { trigger: HTMLElement | null; menu: HTMLElement | null } {
  const trigger = document.getElementById(DRAWING_TRIGGER_ID);
  const menu = document.getElementById(DRAWING_MENU_ID);
  return { trigger, menu };
}

function drawingPopoverSupported(menu: HTMLElement): boolean {
  return typeof (menu as HTMLElement & { showPopover?: unknown }).showPopover === 'function';
}

function isDrawingMenuOpen(): boolean {
  const { menu } = drawingMenuElements();
  if (!menu) return false;
  if (menu.classList.contains('is-open')) return true;
  return typeof menu.matches === 'function' && menu.matches(':popover-open');
}

function setDrawingMenuExpanded(open: boolean): void {
  const { trigger } = drawingMenuElements();
  trigger?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function drawingMenuItems(): HTMLButtonElement[] {
  const { menu } = drawingMenuElements();
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')).filter(
    (item) => !item.disabled && item.getAttribute('aria-disabled') !== 'true',
  );
}

function focusFirstDrawingMenuItem(): void {
  drawingMenuItems()[0]?.focus({ preventScroll: true });
}

const anchorPositioningSupported =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end');

function positionDrawingMenuFallback(): void {
  const { trigger, menu } = drawingMenuElements();
  if (!trigger || !menu) return;
  const margin = 8;
  const rect = trigger.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || 224;
  const menuHeight = menu.offsetHeight || 280;
  const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - menuWidth - margin));
  let top = rect.bottom + 4;
  if (top + menuHeight > window.innerHeight - margin && rect.top - menuHeight - 4 >= margin) {
    top = rect.top - menuHeight - 4;
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function openDrawingMenu(focusFirst: boolean): void {
  const { trigger, menu } = drawingMenuElements();
  if (!trigger || !menu || isDrawingMenuOpen()) return;
  if (drawingPopoverSupported(menu)) {
    try {
      // `source` gives the popover an implicit anchor for CSS anchor positioning.
      (menu as HTMLElement & { showPopover: (opts?: { source?: HTMLElement }) => void }).showPopover({
        source: trigger,
      });
    } catch {
      try {
        (menu as HTMLElement & { showPopover: () => void }).showPopover();
      } catch {
        menu.classList.add('is-open');
        setDrawingMenuExpanded(true);
      }
    }
  } else {
    menu.classList.add('is-open');
    setDrawingMenuExpanded(true);
  }
  if (!anchorPositioningSupported || menu.classList.contains('is-open')) {
    positionDrawingMenuFallback();
  }
  if (focusFirst) focusFirstDrawingMenuItem();
}

function closeDrawingMenu(): void {
  const { menu } = drawingMenuElements();
  if (!menu) return;
  if (drawingPopoverSupported(menu) && menu.matches(':popover-open')) {
    (menu as HTMLElement & { hidePopover: () => void }).hidePopover();
    return;
  }
  if (menu.classList.contains('is-open')) {
    menu.classList.remove('is-open');
    setDrawingMenuExpanded(false);
  }
}

function clearDrawingHoverTimers(): void {
  if (drawingHoverOpenTimer !== null) {
    window.clearTimeout(drawingHoverOpenTimer);
    drawingHoverOpenTimer = null;
  }
  if (drawingHoverCloseTimer !== null) {
    window.clearTimeout(drawingHoverCloseTimer);
    drawingHoverCloseTimer = null;
  }
}

function scheduleDrawingMenuClose(): void {
  if (drawingHoverCloseTimer !== null) window.clearTimeout(drawingHoverCloseTimer);
  drawingHoverCloseTimer = window.setTimeout(() => {
    drawingHoverCloseTimer = null;
    closeDrawingMenu();
  }, HOVER_CLOSE_DELAY_MS);
}

/** Sync the trigger icon/pressed state and the menu items' radio state. */
function syncToolButton(): void {
  const active = placer.tool;
  for (const btn of Array.from(document.querySelectorAll<HTMLElement>('#chart-toolbar [data-tool]'))) {
    const isActive = (btn.getAttribute('data-tool') ?? '') === active;
    btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    btn.classList.toggle('is-active', isActive);
  }
  const trigger = document.getElementById(DRAWING_TRIGGER_ID);
  if (trigger) {
    trigger.classList.toggle('is-active', Boolean(active));
    const slot = trigger.querySelector('.chart-toolbar__icon');
    if (slot) {
      if (defaultDrawingTriggerIcon === null) defaultDrawingTriggerIcon = slot.outerHTML;
      let next = defaultDrawingTriggerIcon;
      if (active) {
        const safe = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(active) : active;
        const icon = document.querySelector(`#${DRAWING_MENU_ID} [data-tool="${safe}"] .chart-drawing-menu__icon`);
        if (icon) {
          const clone = icon.cloneNode(true) as HTMLElement;
          clone.setAttribute('class', 'chart-toolbar__icon');
          next = clone.outerHTML;
        }
      }
      if (slot.outerHTML !== next) slot.outerHTML = next;
    }
  }
  const shell = document.getElementById('chart-shell');
  if (shell) {
    shell.setAttribute('data-axis-tool', active ?? '');
  }
}

/** Wire the drawing-tools flyout: invoker fallback, hover intent, keyboard fallback, focus management. */
function initDrawingMenu(): void {
  const { trigger, menu } = drawingMenuElements();
  if (!trigger || !menu) return;

  // Older webviews lack invoker commands: emulate the toggle with a click handler.
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      if (isDrawingMenuOpen()) {
        closeDrawingMenu();
      } else {
        const keyboard = event.detail === 0;
        openDrawingMenu(keyboard || drawingMenuEnterOnOpen);
      }
    });
  }

  // Keep aria-expanded truthful for both native invokers and the fallback path.
  menu.addEventListener('toggle', (event) => {
    const open = (event as Event & { newState?: string }).newState === 'open';
    setDrawingMenuExpanded(open);
    if (open && drawingMenuEnterOnOpen) {
      drawingMenuEnterOnOpen = false;
      focusFirstDrawingMenuItem();
    }
  });

  trigger.addEventListener('pointerdown', () => {
    drawingMenuEnterOnOpen = false;
  });

  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      drawingMenuEnterOnOpen = true;
      if (isDrawingMenuOpen()) {
        const items = drawingMenuItems();
        const target = event.key === 'ArrowDown' ? items[0] : items[items.length - 1];
        target?.focus({ preventScroll: true });
      } else {
        openDrawingMenu(true);
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      // Native command invokers fire on click; mark so `toggle` focuses the first item.
      drawingMenuEnterOnOpen = true;
    }
  });

  // Escape: close one level, restore focus to the trigger, and stop the global
  // Escape handler from also cancelling an armed drawing tool.
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDrawingMenu();
      trigger.focus({ preventScroll: true });
      return;
    }
    // Tab leaves the menu system: close it and let focus move naturally.
    if (event.key === 'Tab') closeDrawingMenu();
  });

  // focusgroup fallback for browsers without native focusgroup support.
  if (!('focusGroup' in HTMLElement.prototype)) {
    for (const group of Array.from(menu.querySelectorAll<HTMLElement>('[focusgroup]'))) {
      group.setAttribute('role', 'menu');
      group.addEventListener('keydown', (event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const items = drawingMenuItems();
        if (items.length === 0) return;
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        if (current < 0) return;
        event.preventDefault();
        event.stopPropagation();
        let next = current;
        if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = items.length - 1;
        else if (event.key === 'ArrowDown') next = (current + 1) % items.length;
        else next = (current - 1 + items.length) % items.length;
        items[next]?.focus({ preventScroll: true });
      }, true);
    }
  }

  // Hover intent: open after a short hover on the trigger, close shortly after
  // the pointer leaves trigger and menu. Never the only way in (click/keyboard work).
  if (drawingHoverCapable?.matches) {
    trigger.addEventListener('pointerenter', () => {
      if (drawingHoverCloseTimer !== null) {
        window.clearTimeout(drawingHoverCloseTimer);
        drawingHoverCloseTimer = null;
      }
      if (isDrawingMenuOpen() || drawingHoverOpenTimer !== null) return;
      drawingHoverOpenTimer = window.setTimeout(() => {
        drawingHoverOpenTimer = null;
        openDrawingMenu(false);
      }, HOVER_OPEN_DELAY_MS);
    });
    trigger.addEventListener('pointerleave', () => {
      if (drawingHoverOpenTimer !== null) {
        window.clearTimeout(drawingHoverOpenTimer);
        drawingHoverOpenTimer = null;
      }
      scheduleDrawingMenuClose();
    });
    menu.addEventListener('pointerenter', () => {
      if (drawingHoverCloseTimer !== null) {
        window.clearTimeout(drawingHoverCloseTimer);
        drawingHoverCloseTimer = null;
      }
    });
    menu.addEventListener('pointerleave', () => scheduleDrawingMenuClose());
    // Pointer over an item focuses it (without a visible ring), per menu guidance.
    menu.addEventListener('pointerover', (event) => {
      const item = (event.target as HTMLElement | null)?.closest?.('[role="menuitemradio"]');
      if (item instanceof HTMLElement && document.activeElement !== item) {
        item.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
      }
    });
  }

  // Close when focus lands outside the menu system (e.g. Tab to the next toolbar control).
  document.addEventListener('focusin', (event) => {
    if (!isDrawingMenuOpen()) return;
    const target = event.target as Node | null;
    if (target && (menu.contains(target) || trigger === target || trigger.contains(target))) return;
    closeDrawingMenu();
  });

  // Fallback path (no popover API): close on outside pointer presses.
  document.addEventListener('pointerdown', (event) => {
    if (!isDrawingMenuOpen()) return;
    if (drawingPopoverSupported(menu)) return; // native light-dismiss handles it
    const target = event.target as Node | null;
    if (target && (menu.contains(target) || trigger.contains(target))) return;
    closeDrawingMenu();
  });
}

function onHostMessage(event: MessageEvent): void {
  if (disposed) return;
  const decoded = decodeHostMessage(event.data);
  if (!decoded.ok) {
    // Drop unexpected / malformed host traffic (wrong direction, bad envelope).
    return;
  }
  const outcome = applyChartHostMessage(state, decoded.type, decoded.payload);
  state = outcome.state;
  if (outcome.requestReload && apiRef) {
    postRequestReload(apiRef);
  }
  if (disposed) return;
  if (disposed) return;
  paintView();
  ensureOverlay();
  redrawOverlay();
  refreshChrome();
  if (decoded.type === 'host.run.status') {
    // A fresh run status takes over the shared chip; drop the host-error claim.
    state = { ...state, hostError: undefined };
    hostErrorChipShown = false;
    applyRunStatus(decoded.payload.state, decoded.payload.message);
  }
  syncHostErrorChip();
}

function onToolbarClick(event: Event): void {
  if (disposed || !apiRef) return;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const chromeBtn = target.closest('[data-chrome]');
  if (chromeBtn instanceof HTMLElement) {
    const action = chromeBtn.getAttribute('data-chrome') ?? '';
    if (action === 'layers') {
      const layers = document.getElementById('chart-layers');
      setChromeOpen(layers && !layers.hidden ? null : 'layers');
      return;
    }
    if (action === 'data') {
      const data = document.getElementById('chart-data-window');
      setChromeOpen(data && !data.hidden ? null : 'data');
      return;
    }
    if (action === 'legend') {
      toggleLegend();
      return;
    }
    if (action === 'fullscreen') {
      toggleFullscreen();
      return;
    }
    if (action === 'open-source') {
      postSetTool(apiRef, OPEN_SOURCE_TOOL);
      return;
    }
    if (action === 'live-safe') {
      liveSafe = !liveSafe;
      paintView();
      refreshChrome();
      return;
    }
    if (action === 'debug-start') {
      seekToBar(0);
      return;
    }
    if (action === 'debug-back') {
      seekToBar((state.debugBarIndex ?? 0) - 1);
      return;
    }
    if (action === 'debug-jump-back') {
      seekToBar((state.debugBarIndex ?? 0) - JUMP_BARS);
      return;
    }
    if (action === 'debug-step') {
      const cur = state.debugBarIndex;
      const next = cur === null || !Number.isFinite(cur) ? 0 : Math.trunc(cur) + 1;
      seekToBar(next);
      return;
    }
    if (action === 'debug-jump-fwd') {
      seekToBar((state.debugBarIndex ?? -1) + JUMP_BARS);
      return;
    }
    if (action === 'debug-last') {
      seekToBar(state.bars.length - 1);
      return;
    }
    if (action === 'debug-prev-trade') {
      const cur = state.debugBarIndex ?? Number.POSITIVE_INFINITY;
      const prev = tradeBarIndices().filter((i) => i < cur).pop();
      if (prev !== undefined) seekToBar(prev);
      return;
    }
    if (action === 'debug-next-trade') {
      const cur = state.debugBarIndex ?? Number.NEGATIVE_INFINITY;
      const next = tradeBarIndices().find((i) => i > cur);
      if (next !== undefined) seekToBar(next);
      return;
    }
    if (action === 'inputs') {
      const dialog = inputsDialog();
      if (!dialog || dialog.hidden) return;
      if (dialog.open) {
        dialog.close();
        return;
      }
      dialog.showModal();
      syncInputsToggle();
      const first = document
        .getElementById('chart-inputs-fields')
        ?.querySelector<HTMLElement>('[data-input-title]');
      const close = document.getElementById('chart-inputs-close');
      (first ?? close)?.focus();
      return;
    }
    if (action === 'strategy') {
      toggleBottomPane();
      return;
    }
    if (action === 'pane-volume' || action === 'pane-oscillator') {
      const id = action === 'pane-volume' ? 'volume' : 'oscillator';
      ensurePainter()?.toggleSubpaneCollapsed(id);
      syncPaneChrome();
      return;
    }
    return;
  }
  const btn = target.closest('[data-tool]');
  if (!(btn instanceof HTMLElement)) return;
  const tool = btn.getAttribute('data-tool') ?? '';
  const wasActive = placer.tool === tool;
  placer.setTool(wasActive ? null : tool);
  if (placer.tool === null && !wasActive) {
    // Unknown tool name — leave placer untouched.
    return;
  }
  syncToolButton();
  // Choosing a tool from the flyout closes it and returns focus to the trigger.
  if (btn.closest(`#${DRAWING_MENU_ID}`)) {
    const keyboard = typeof (event as MouseEvent).detail === 'number' && (event as MouseEvent).detail === 0;
    closeDrawingMenu();
    const { trigger } = drawingMenuElements();
    trigger?.focus({ preventScroll: true, focusVisible: keyboard } as FocusOptions);
  }
  // Drawing tools are local-only UI state (placer + data-axis-tool).
  // The host only acts on drawing.setTool for OPEN_CHART_SOURCE_TOOL ('open-source');
  // tool posts are intentionally NOT sent to avoid a silent no-op.
  redrawOverlay();
}

function onLayersClick(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return;
  const id = target.dataset.plotId;
  if (!id) return;
  if (target.checked) hiddenPlots.delete(id);
  else hiddenPlots.add(id);
  applyHiddenPlots();
  renderLegend();
}

function postBarBreakpoint(api: VsCodeApi, barIndex: number): void {
  if (disposed) return;
  try {
    api.postMessage({
      v: PROTOCOL_VERSION,
      type: 'chart.barBreakpoint',
      payload: { barIndex },
      ts: Date.now(),
    });
  } catch {
    // host may be gone
  }
}

function nearestBarIndex(time: number): number {
  let best = -1;
  let bestDt = Number.POSITIVE_INFINITY;
  for (let i = 0; i < state.bars.length; i++) {
    const t = state.bars[i]?.time;
    if (typeof t !== 'number' || !Number.isFinite(t)) continue;
    const dt = Math.abs(t - time);
    if (dt < bestDt) {
      bestDt = dt;
      best = i;
    }
  }
  return best;
}

/** Sorted unique bar indices that carry a trade (barIndex wins, else time lookup). */
function tradeBarIndices(): number[] {
  const set = new Set<number>();
  for (const trade of state.strategy?.trades ?? []) {
    const idx = tradeBarIndex(trade);
    if (idx !== undefined && idx >= 0 && idx < state.bars.length) set.add(idx);
  }
  return [...set].sort((a, b) => a - b);
}

const JUMP_BARS = 10;

function seekToBar(index: number): void {
  if (state.bars.length === 0 || disposed || !apiRef) return;
  const last = state.bars.length - 1;
  postSelectTrade(Math.max(0, Math.min(last, Math.trunc(index))));
}

/** Enable/disable the debug nav buttons from current bars/trades/cursor state. */
function syncDebugButtons(): void {
  const cur = state.debugBarIndex;
  const last = state.bars.length - 1;
  const setDisabled = (id: string, disabled: boolean): void => {
    const el = document.getElementById(id);
    if (el instanceof HTMLButtonElement) el.disabled = disabled;
  };
  const empty = state.bars.length === 0;
  setDisabled('chart-debug-start', empty || cur === 0);
  setDisabled('chart-debug-back', empty || (cur !== null && cur <= 0));
  setDisabled('chart-debug-jump-back', empty || (cur !== null && cur <= 0));
  setDisabled('chart-debug-step', empty || (cur !== null && cur >= last));
  setDisabled('chart-debug-jump-fwd', empty || (cur !== null && cur >= last));
  setDisabled('chart-debug-last', empty || cur === last);
  const trades = tradeBarIndices();
  setDisabled('chart-debug-prev-trade', trades.length === 0 || !trades.some((i) => i < (cur ?? Number.POSITIVE_INFINITY)));
  setDisabled('chart-debug-next-trade', trades.length === 0 || !trades.some((i) => i > (cur ?? Number.NEGATIVE_INFINITY)));
}

function onStageClick(event: MouseEvent): void {
  if (disposed || !apiRef) return;
  // The inline text editor owns the pointer while open; blur commits it.
  if (textInputEl) return;
  if (placer.tool === null) {
    const t = event.target;
    if (
      t instanceof Element &&
      t.closest(
        '#chart-toolbar, #chart-layers, #chart-data-window, #chart-legend, #chart-inputs, #chart-strategy, #chart-engine-tables, #chart-debug',
      )
    ) {
      return;
    }
    const host = document.getElementById('chart-host');
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const coords = createLwcCoordAdapter(
      painter?.getChart() ?? null,
      painter?.getSeries() ?? null,
    );
    const point = coords.toChartPoint(x, y);
    if (!point) return;
    const idx = nearestBarIndex(point.time);
    if (idx >= 0) postBarBreakpoint(apiRef, idx);
    return;
  }
  // Ignore clicks on the toolbar.
  const t = event.target;
  if (
    t instanceof Element &&
    t.closest(
      '#chart-toolbar, #chart-layers, #chart-data-window, #chart-legend, #chart-inputs, #chart-strategy, #chart-engine-tables, #chart-debug',
    )
  ) {
    return;
  }

  const host = document.getElementById('chart-host');
  if (!host) return;
  const rect = host.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const coords = createLwcCoordAdapter(
    painter?.getChart() ?? null,
    painter?.getSeries() ?? null,
  );
  const point = coords.toChartPoint(x, y);
  if (!point) return;

  if (placer.tool === 'text') {
    openTextInput({ x: event.clientX, y: event.clientY }, point);
    return;
  }

  const committed = placer.onClick(point);
  if (committed) {
    // Optimistic local append (host dirty + persist; reload restores from doc).
    const without = state.drawings.filter((d) => d.id !== committed.id);
    state = { ...state, drawings: [...without, committed] };
    postCommit(apiRef, committed);
  }
  redrawOverlay();
}

function main(): void {
  const api = acquireVsCodeApi();
  apiRef = api;
  // Listener before ready — host may reply synchronously after postMessage.
  window.addEventListener('message', onHostMessage);
  window.addEventListener(
    'pagehide',
    () => {
      disposed = true;
      try {
        rangeUnsub?.();
      } catch {
        // ignore
      }
      rangeUnsub = null;
      try {
        crosshairUnsub?.();
      } catch {
        // ignore
      }
      crosshairUnsub = null;
      try {
        overlay?.dispose();
      } catch {
        // ignore
      }
      overlay = null;
      try {
        painter?.dispose();
      } catch {
        // ignore
      }
      painter = null;
      apiRef = null;
    },
    { once: true },
  );

  initDrawingMenu();
  const toolbar = document.getElementById('chart-toolbar');
  toolbar?.addEventListener('click', onToolbarClick);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || disposed) return;
    if (textInputEl) {
      cancelTextInput();
      return;
    }
    if (isDrawingMenuOpen()) {
      // Escape closes the flyout (and restores focus to the trigger); it must
      // not also cancel an armed drawing tool.
      closeDrawingMenu();
      drawingMenuElements().trigger?.focus({ preventScroll: true });
      return;
    }
    if (placer.tool) {
      placer.setTool(null);
      syncToolButton();
      redrawOverlay();
    }
  });
  document.getElementById('chart-layers')?.addEventListener('click', onLayersClick);
  document.getElementById('chart-inputs-close')?.addEventListener('click', () => {
    closeInputsDialog();
  });
  document.getElementById('chart-inputs-dismiss')?.addEventListener('click', () => {
    closeInputsDialog();
  });
  document.getElementById('chart-inputs')?.addEventListener('close', () => {
    // Reopening always starts from the main face.
    inputsMode = 'main';
    syncInputsMode();
    syncInputsToggle();
  });
  document.getElementById('chart-inputs')?.addEventListener('cancel', (event) => {
    // Escape in confirm mode returns to the main face instead of closing.
    if (inputsMode !== 'confirm') return;
    event.preventDefault();
    setInputsMode('main');
  });
  document.getElementById('chart-inputs-apply')?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (inputsMode === 'main' && hasConfirmInputs()) {
      // Entry into confirm mode requires a clean form; do not post yet.
      if (refreshValidation({ focusFirstInvalid: true }) > 0) return;
      setInputsMode('confirm');
      return;
    }
    if (postApplyInputs()) closeInputsDialog();
  });
  document.getElementById('chart-inputs-confirm-run')?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (postApplyInputs()) closeInputsDialog();
  });
  document.getElementById('chart-inputs-confirm-cancel')?.addEventListener('click', (event) => {
    event.stopPropagation();
    setInputsMode('main');
  });
  const inputsFields = document.getElementById('chart-inputs-fields');
  inputsFields?.addEventListener('focusout', () => {
    const before = inputsErrorCount;
    const after = refreshValidation();
    // On a blur that makes the form invalid, move focus to the first invalid control.
    if (before === 0 && after > 0) {
      inputsFields.querySelector<HTMLElement>('[data-input-index][aria-invalid="true"]')?.focus();
    }
  });
  inputsFields?.addEventListener('input', () => {
    refreshValidation();
  });
  inputsFields?.addEventListener('change', () => {
    refreshValidation();
  });
  inputsFields?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    // A visible tooltip dismisses first; only a second Escape reaches the dialog.
    if (inputsFields.querySelector('.chart-inputs__info[aria-expanded="true"]')) {
      event.preventDefault();
      event.stopPropagation();
      closeAllTooltips(inputsFields);
    }
  });
  document.getElementById('chart-strategy-csv')?.addEventListener('click', (event) => {
    event.stopPropagation();
    copyCsv();
  });
  document.getElementById('chart-strategy')?.addEventListener('click', (event) => {
    if (disposed) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const chip = target.closest('[data-strategy-filter]');
    if (!(chip instanceof HTMLElement)) return;
    const next = parseStrategyFilter(chip.dataset.strategyFilter);
    if (!next || next === strategyFilter) return;
    event.stopPropagation();
    strategyFilter = next;
    renderStrategy();
  });
  for (const name of BOTTOM_TABS) {
    document.getElementById(`chart-tab-${name}`)?.addEventListener('click', () => {
      selectBottomTab(name);
    });
  }
  document.getElementById('chart-bottom-tablist')?.addEventListener('keydown', (event) => {
    onBottomTabKeydown(event);
  });
  document.getElementById('chart-logs-clear')?.addEventListener('click', () => {
    state = { ...state, logs: [] };
    renderLogs();
  });
  document.getElementById('chart-glyphs-search')?.addEventListener('input', (event) => {
    const target = event.currentTarget;
    glyphQuery = target instanceof HTMLInputElement ? target.value : '';
    renderGlyphGrid();
  });
  renderGlyphs();
  const stage = document.getElementById('chart-stage') ?? document.getElementById('chart-host');
  stage?.addEventListener('click', onStageClick);
  document.addEventListener('fullscreenchange', () => {
    const shell = document.getElementById('chart-shell');
    const btn = document.getElementById('tool-fullscreen');
    const on = Boolean(document.fullscreenElement);
    shell?.classList.toggle('is-fullscreen', on);
    btn?.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn?.classList.toggle('is-active', on);
  });

  ensurePainter();
  ensureOverlay();
  syncToolButton();
  refreshChrome();
  bootPyodideWorker();
  postReady(api);
}

main();
