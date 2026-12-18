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
 * AXIS charting desk: one side-panel snapshot and the status-bar label.
 * No VS Code imports. The view (`src/views/axis-desk.ts`) only paints this HTML.
 * Command links are a fixed allowlist — snapshot strings never become commands.
 *
 * Data and Engines are scriptless `<details>` disclosures: the browser owns
 * the toggle, so the desk keeps `enableScripts: false`. Both start collapsed
 * and their summaries carry the live selection, so the compact desk still
 * answers "what am I running on". A repaint (any session change or visibility
 * flip reassigns `webview.html`) resets the toggles to collapsed.
 */

import { DESK_SELECT_COMMAND, deskNodeHref } from './desk-select';
import type { RunChromeState } from './run-control';
import { selectNativeVenue } from './venue-exchange';
import { axisIconSvg, deskActionIcon, deskRunIcon } from './icons';
import { buildHtmlDoc, escapeHtml, nonce as sanitizeNonce } from './html';

export const DESK_VIEW_ID = 'axis.desk';
export const DESK_FOCUS_COMMAND = 'axis.desk.focus';
export const DESK_CONTAINER_ID = 'axis';

export type DeskRunState = RunChromeState;

/** Engine after `auto` resolves. `EngineMode` has no `pro` or `edge`. */
export type DeskResolvedEngine = 'server' | 'local' | 'pyodide';

/**
 * Facts the flowchart needs. Booleans only — never a key, endpoint, or command.
 * `edgeCurrent` is true only when the host has a real signal that the configured
 * endpoint is the edge worker. This tree has no such signal; the host passes false.
 */
export type DeskEngineFacts = {
  resolvedEngine: DeskResolvedEngine;
  modeAuto: boolean;
  localProvisioned: boolean;
  allowPyodide: boolean;
  proKeyPresent: boolean;
  edgeCurrent: boolean;
};

export type DeskChartState = {
  symbol: string;
  interval: string;
  exchange: string;
  barsPath: string;
  useMockBars: boolean;
  /** Legacy `axis.datafeed.source`. Settings readers pass empty. A non-empty value still shows Sample. */
  datafeedSource: string;
  /** `axis.datafeed.exchange`. Empty means Bybit when Sample is off. */
  datafeedExchange: string;
  chartOpen: boolean;
  scriptName: string;
  engineLabel: string;
} & DeskEngineFacts;

export type DeskSnapshot = DeskChartState & { run: DeskRunState };

export type DeskAction = { label: string; command: string; primary?: boolean };

export type DeskActionGroup = { id: string; title: string; actions: readonly DeskAction[] };

const RUN_STATES = new Set<DeskRunState>(['idle', 'running', 'stopped', 'ok', 'error']);

/**
 * HOOX mark, inlined (desk has `enableScripts: false` and no network). Same
 * geometry as the chart loading overlay so the two agree visually. Rendered
 * with `fill="currentColor"`; `.hoox[data-run="running"]` flickers via CSS
 * opacity under `prefers-reduced-motion: no-preference` only.
 */
const HOOX_MARK_PATHS = [
  'm 1024.04,675.876 c 9.61,8.797 21.53,21.439 30.93,30.842 l 60.92,60.911 64.67,-64.663 119.79,-0.021 65.02,64.909 -65.07,65.008 -119.48,0.035 c -21.7,-21.207 -43.47,-43.36 -64.98,-64.832 l -91.24,91.236 c -5.86,-2.803 -80.868,-79.926 -92.266,-91.298 l -64.893,64.883 -119.277,-0.045 -65.117,-65.099 64.831,-64.765 119.814,-0.031 64.627,64.595 z',
  'm 1232.94,467.045 92.02,10e-4 v 91.811 c -26.49,27.819 -56.93,57.065 -84.22,84.402 -24.41,1.422 -66.03,0.153 -92.08,0.169 l -0.01,-92.172 z',
  'm 807.882,892.19 91.983,-0.005 -0.021,91.784 c -27.549,28.221 -56.511,56.651 -84.537,84.501 -29.899,0.53 -61.821,0.03 -91.855,0.03 l -0.006,-92.147 c 27.99,-28.21 56.136,-56.265 84.436,-84.163 z',
  'm 723.569,467.027 91.556,0.002 c 28.133,26.948 57.059,56.938 84.669,84.614 l 0.052,91.703 -92.108,0.075 -84.298,-84.317 z',
  'm 1148.68,892.158 91.71,-0.025 84.61,84.679 -0.01,91.668 c -30.37,0.36 -61.52,0.06 -91.94,0.09 l -84.38,-84.377 z',
];

function hooxMarkHtml(run: DeskRunState): string {
  const paths = HOOX_MARK_PATHS.map((d) => `<path d="${d}"/>`).join('');
  return `<svg class="hoox" data-run="${escapeHtml(run)}" viewBox="0 0 1505.3611 1330.7858" aria-hidden="true" focusable="false"><g transform="matrix(2.2062294,0,0,2.2117592,-1506.9584,-1032.9513)" fill="currentColor">${paths}</g></svg>`;
}

/** Commands the desk may invoke. Snapshot text is never interpolated into these. */
export const DESK_ACTIONS: readonly DeskActionGroup[] = [
  {
    id: 'chart',
    title: 'Chart',
    actions: [
      { label: 'Choose How to Run', command: 'axis.start', primary: true },
      { label: 'Run Script', command: 'axis.runScript', primary: true },
      { label: 'Stop', command: 'axis.stopRun' },
      { label: 'Pick Data', command: 'axis.pickData' },
    ],
  },
  {
    id: 'debug',
    title: 'Debug',
    actions: [
      { label: 'Start Bar Debug', command: 'axis.debug.start' },
      { label: 'Step Bar', command: 'axis.debug.stepBar' },
      { label: 'Continue', command: 'axis.debug.continue' },
      { label: 'Run to Bar', command: 'axis.debug.runToBar' },
      { label: 'Inspect Trade', command: 'axis.inspectTrade' },
      { label: 'Bar Breakpoint', command: 'axis.debug.toggleBarBreakpoint' },
      { label: 'Run Output', command: 'axis.showRunOutput' },
    ],
  },
  {
    id: 'panes',
    title: 'Panes',
    actions: [
      { label: 'Strategy Results', command: 'axis.strategy.show' },
      { label: 'Logs', command: 'axis.logs.show' },
      { label: 'Glyphs', command: 'axis.glyphs.show' },
      { label: 'Colors', command: 'axis.colors.show' },
    ],
  },
  {
    id: 'post',
    title: 'Post',
    actions: [{ label: 'Create Post (Preview)', command: 'axis.post.create' }],
  },
  {
    id: 'engine',
    title: 'Engine',
    actions: [
      { label: 'Engine Menu', command: 'axis.engine.menu' },
      { label: 'Install Local', command: 'axis.engine.setup' },
    ],
  },
  {
    id: 'more',
    title: 'More',
    actions: [
      { label: 'Walkthrough', command: 'axis.openWalkthroughFixture' },
      { label: 'Profiler', command: 'axis.profiler.show' },
      { label: 'Pro Key', command: 'axis.secrets.setProKey' },
      { label: 'Clear Secrets', command: 'axis.secrets.clear' },
      { label: 'All Commands', command: 'axis.statusbar.showPopup' },
    ],
  },
] as const;

/** Defaults match a fresh install: hosted server, Pyodide allowed, nothing else set. */
export function normalizeDeskEngineFacts(
  raw?: Partial<DeskEngineFacts> | null,
): DeskEngineFacts {
  const resolved = raw?.resolvedEngine;
  return {
    resolvedEngine: resolved === 'local' || resolved === 'pyodide' ? resolved : 'server',
    modeAuto: raw?.modeAuto === true,
    localProvisioned: raw?.localProvisioned === true,
    allowPyodide: raw?.allowPyodide !== false,
    proKeyPresent: raw?.proKeyPresent === true,
    edgeCurrent: raw?.edgeCurrent === true,
  };
}

export function emptyDeskChart(): DeskChartState {
  return {
    symbol: '',
    interval: '',
    exchange: '',
    barsPath: '',
    useMockBars: false,
    datafeedSource: '',
    datafeedExchange: '',
    chartOpen: false,
    scriptName: '',
    engineLabel: 'Server',
    ...normalizeDeskEngineFacts(undefined),
  };
}

export function emptyDesk(): DeskSnapshot {
  return { ...emptyDeskChart(), run: 'idle' };
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Map a chart document (or a partial one) onto desk fields. Unknown keys are ignored. */
export function deskFromChartDoc(
  doc: {
    symbol?: unknown;
    interval?: unknown;
    exchange?: unknown;
    barsPath?: unknown;
  },
  extra: {
    useMockBars: boolean;
    chartOpen: boolean;
    scriptName: string;
    engineLabel: string;
    datafeedSource?: string;
    datafeedExchange?: string;
    engineFacts?: Partial<DeskEngineFacts>;
  },
): DeskChartState {
  return {
    symbol: asText(doc.symbol),
    interval: asText(doc.interval),
    exchange: asText(doc.exchange),
    barsPath: asText(doc.barsPath),
    useMockBars: extra.useMockBars === true,
    datafeedSource: asText(extra.datafeedSource).toLowerCase(),
    datafeedExchange: asText(extra.datafeedExchange).toLowerCase(),
    chartOpen: extra.chartOpen === true,
    scriptName: asText(extra.scriptName),
    engineLabel: asText(extra.engineLabel) || 'Server',
    ...normalizeDeskEngineFacts(extra.engineFacts),
  };
}

export function engineDeskLabel(mode: string): string {
  switch (mode) {
    case 'local':
      return 'Local';
    case 'pyodide':
      return 'Pyodide';
    default:
      return 'Server';
  }
}

/** File name only. Accepts `/` and `\\` separators. */
export function fileBaseName(filePath: string): string {
  const norm = String(filePath ?? '').replace(/\\/g, '/');
  const slash = norm.lastIndexOf('/');
  return slash >= 0 ? norm.slice(slash + 1) : norm;
}

/** Bars id on the desk flowchart. Same strings as `BarsSource` in resolve-bars. */
export type DeskBarsId = 'csv' | 'mock' | 'coinbase' | 'bybit';

export type DeskBarsInput = Pick<
  DeskChartState,
  'barsPath' | 'useMockBars' | 'datafeedSource' | 'datafeedExchange'
>;

/**
 * Live bars wire. Same order as `resolveHistoryBars`, without reading the file
 * or calling the network: a non-empty `barsPath` is CSV even when Sample is on.
 * A removed exchange or source shows Sample.
 */
export function deskCurrentBars(state: DeskBarsInput): DeskBarsId {
  if (state.barsPath.trim()) return 'csv';
  if (state.useMockBars !== false) return 'mock';
  const choice = selectNativeVenue({
    settingExchange: state.datafeedExchange,
    datafeedSource: state.datafeedSource,
  });
  return choice.kind === 'venue' ? choice.id : 'mock';
}

export function deskDataLabel(state: DeskBarsInput): string {
  switch (deskCurrentBars(state)) {
    case 'csv':
      return 'CSV';
    case 'coinbase':
      return 'Coinbase';
    case 'bybit':
      return 'Bybit';
    default:
      return 'Sample';
  }
}

export function deskHeadline(snap: DeskSnapshot): string {
  const symbol = snap.symbol.trim();
  if (symbol) return symbol;
  return snap.chartOpen ? 'Chart open' : 'No chart';
}

function pairLabel(snap: DeskSnapshot): string {
  const symbol = snap.symbol.trim();
  if (!symbol) return 'AXIS';
  const interval = snap.interval.trim();
  return interval ? `${symbol} · ${interval}` : symbol;
}

/** Status-bar text. The HOOX icon sits beside this; idle charts omit a second glyph. */
export function deskStatusText(snap: DeskSnapshot): string {
  const pair = pairLabel(snap);
  switch (snap.run) {
    case 'running':
      return `$(sync~spin) ${pair}`;
    case 'error':
      return `$(error) ${pair}`;
    case 'stopped':
      return `$(debug-stop) ${pair}`;
    case 'ok':
      return `$(check) ${pair}`;
    default:
      return pair;
  }
}

export function deskStatusTooltip(snap: DeskSnapshot): string {
  const symbol = snap.symbol.trim();
  const interval = snap.interval.trim() || '—';
  const data = deskDataLabel(snap);
  const where = !snap.chartOpen
    ? 'No chart open'
    : symbol
      ? `${symbol} · ${interval} · ${data}`
      : `Chart open · ${interval} · ${data}`;
  const script = snap.scriptName.trim() ? ` Script ${snap.scriptName.trim()}.` : '';
  const engine = ` Engine ${snap.engineLabel.trim() || 'Server'}.`;
  return `AXIS chart. ${where}.${script}${engine} Click to open the AXIS side panel.`;
}

export function deskRunLabel(run: DeskRunState): string {
  switch (run) {
    case 'running':
      return 'Running';
    case 'error':
      return 'Run failed';
    case 'stopped':
      return 'Stopped';
    case 'ok':
      return 'Run ok';
    default:
      return 'Idle';
  }
}

/** Holds the chart session. `setChart` keeps the current run state. */
export class DeskSession {
  private snap: DeskSnapshot = emptyDesk();
  private readonly listeners = new Set<(snap: DeskSnapshot) => void>();

  get(): DeskSnapshot {
    return this.snap;
  }

  setChart(chart: DeskChartState): void {
    const prev = this.snap;
    if (
      prev.symbol === chart.symbol &&
      prev.interval === chart.interval &&
      prev.exchange === chart.exchange &&
      prev.barsPath === chart.barsPath &&
      prev.useMockBars === chart.useMockBars &&
      prev.datafeedSource === chart.datafeedSource &&
      prev.datafeedExchange === chart.datafeedExchange &&
      prev.chartOpen === chart.chartOpen &&
      prev.scriptName === chart.scriptName &&
      prev.engineLabel === chart.engineLabel &&
      prev.resolvedEngine === chart.resolvedEngine &&
      prev.modeAuto === chart.modeAuto &&
      prev.localProvisioned === chart.localProvisioned &&
      prev.allowPyodide === chart.allowPyodide &&
      prev.proKeyPresent === chart.proKeyPresent &&
      prev.edgeCurrent === chart.edgeCurrent
    ) {
      return;
    }
    this.snap = { ...chart, run: prev.run };
    this.emit();
  }

  setRun(state: string): void {
    if (!RUN_STATES.has(state as DeskRunState)) return;
    const run = state as DeskRunState;
    if (this.snap.run === run) return;
    this.snap = { ...this.snap, run };
    this.emit();
  }

  subscribe(listener: (snap: DeskSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.snap;
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // One listener must not block the status bar or the view.
      }
    }
  }
}

/** Command ids the desk webview may run. Snapshot text is not included. */
export function deskCommandIds(): readonly string[] {
  const ids = DESK_ACTIONS.flatMap((group) => group.actions.map((action) => action.command));
  return ids.includes(DESK_SELECT_COMMAND) ? ids : [...ids, DESK_SELECT_COMMAND];
}

/**
 * Webview options for the desk. VS Code drops `command:` links unless
 * `enableCommandUris` lists them. `true` would allow every command id.
 */
export function deskWebviewOptions(): {
  enableScripts: false;
  enableCommandUris: readonly string[];
} {
  return {
    enableScripts: false,
    enableCommandUris: deskCommandIds(),
  };
}

/** Desk policy. The one `<style>` block carries this nonce. No `'unsafe-inline'`. */
export function deskCsp(nonce: string): string {
  const safe = sanitizeNonce(nonce);
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "script-src 'none'",
    `style-src 'nonce-${safe}'`,
    "img-src 'none'",
    "connect-src 'none'",
  ].join('; ');
}

function metaLine(snap: DeskSnapshot): string {
  const data = deskDataLabel(snap);
  if (!snap.chartOpen && !snap.symbol.trim()) {
    return snap.scriptName.trim()
      ? `Run the script for this chart. Bars: ${data}.`
      : `Open a Pine script, then Run Script. Bars: ${data}.`;
  }
  const parts = [snap.interval.trim(), data].filter((part) => part.length > 0);
  return parts.join(' · ');
}

function actionLink(action: DeskAction): string {
  const klass = action.primary ? 'btn primary' : 'btn';
  const icon = action.primary
    ? axisIconSvg(deskActionIcon(action.command) ?? 'menu', { size: 14, className: 'btn__icon' })
    : '';
  return `<a class="${klass}" href="command:${escapeHtml(action.command)}">${icon}<span class="btn__label">${escapeHtml(action.label)}</span></a>`;
}

function actionsFor(group: DeskActionGroup, run: DeskRunState): readonly DeskAction[] {
  if (run === 'running') {
    // Ctrl+Enter is Stop while a run is in flight; the desk button must match.
    return group.actions
      .filter((action) => action.command !== 'axis.runScript')
      .map((action) =>
        action.command === 'axis.stopRun' ? { ...action, primary: true } : action,
      );
  }
  return group.actions.filter((action) => action.command !== 'axis.stopRun');
}

function groupHtml(group: DeskActionGroup, run: DeskRunState): string {
  const visible = actionsFor(group, run);
  const primary = visible.filter((action) => action.primary);
  const secondary = visible.filter((action) => !action.primary);
  const blocks: string[] = [];
  if (primary.length > 0) {
    blocks.push(
      `<div class="grid grid--primary">${primary.map((action) => actionLink(action)).join('')}</div>`,
    );
  }
  if (secondary.length > 0) {
    blocks.push(`<div class="grid">${secondary.map((action) => actionLink(action)).join('')}</div>`);
  }
  return `<section class="group"><h2>${escapeHtml(group.title)}</h2>${blocks.join('')}</section>`;
}

export type DeskEngineId = 'server' | 'local' | 'pro' | 'pyodide' | 'edge';

export type DeskWiringState = 'current' | 'available' | 'needs-setup' | 'unwired';

export type DeskFlowNode = {
  id: string;
  title: string;
  opportunity: string;
  wiring: DeskWiringState;
  stateLabel: 'Current' | 'Ready' | 'Needs setup' | 'Not wired';
};

export type DeskEngineNode = DeskFlowNode & { id: DeskEngineId };

const DESK_FLOW_NODES: readonly {
  id: DeskEngineId;
  title: string;
  opportunity: string;
}[] = [
  { id: 'server', title: 'Server', opportunity: 'hosted PYNE, sends script' },
  { id: 'local', title: 'Local', opportunity: 'script stays on this machine' },
  { id: 'pro', title: 'Pro', opportunity: 'hosted PYNE, key, sends script' },
  { id: 'pyodide', title: 'Pyodide', opportunity: 'in the editor, subset' },
  { id: 'edge', title: 'Edge', opportunity: 'worker host, not wired' },
];

function wiringWord(state: DeskWiringState): DeskEngineNode['stateLabel'] {
  if (state === 'current') return 'Current';
  if (state === 'needs-setup') return 'Needs setup';
  if (state === 'unwired') return 'Not wired';
  return 'Ready';
}

/**
 * One current node. Edge wins when the host says so. Otherwise Pro is current
 * only on a resolved server with a key. `auto` does not mark a second node.
 */
export function deskCurrentEngine(facts: DeskEngineFacts): DeskEngineId {
  if (facts.edgeCurrent) return 'edge';
  if (facts.resolvedEngine === 'server' && facts.proKeyPresent) return 'pro';
  return facts.resolvedEngine;
}

function engineReady(id: DeskEngineId, facts: DeskEngineFacts): boolean {
  switch (id) {
    case 'local':
      return facts.localProvisioned;
    case 'pro':
      return facts.proKeyPresent;
    case 'pyodide':
      return facts.allowPyodide;
    default:
      return true;
  }
}

export function deskEngineNodes(facts: DeskEngineFacts): DeskEngineNode[] {
  const normalized = normalizeDeskEngineFacts(facts);
  const current = deskCurrentEngine(normalized);
  return DESK_FLOW_NODES.map((node) => {
    const wiring: DeskWiringState =
      node.id === current
        ? 'current'
        : node.id === 'edge'
          ? 'unwired'
          : engineReady(node.id, normalized)
            ? 'available'
            : 'needs-setup';
    return { ...node, wiring, stateLabel: wiringWord(wiring) };
  });
}

/** Session / status label for the one current node. */
export function deskWiringLabel(facts: DeskEngineFacts): string {
  const current = deskEngineNodes(facts).find((node) => node.wiring === 'current');
  return current?.title ?? 'Server';
}

function flowGlyph(wiring: DeskWiringState): string {
  if (wiring === 'needs-setup' || wiring === 'unwired') {
    return '<svg class="flow__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="4.75" y="4.75" width="6.5" height="6.5" fill="transparent" stroke="currentColor" stroke-width="1.5"/></svg>';
  }
  const fill = wiring === 'current' ? 'currentColor' : 'transparent';
  return `<svg class="flow__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="3.25" fill="${fill}" stroke="currentColor" stroke-width="1.5"/></svg>`;
}

const DESK_BARS_NODES: readonly {
  id: DeskBarsId;
  title: string;
  opportunity: string;
}[] = [
  { id: 'csv', title: 'CSV', opportunity: 'bars from a file' },
  { id: 'mock', title: 'Sample', opportunity: 'built-in, no network' },
  { id: 'coinbase', title: 'Coinbase', opportunity: 'public candles' },
  { id: 'bybit', title: 'Bybit', opportunity: 'public candles' },
];

/**
 * Every bars variant stays visible. Non-current sources are Ready: CSV can be
 * picked, Sample is built in, and Coinbase / Bybit have no setup gap the desk
 * can read. One node is current, matching `resolveHistoryBars`.
 */
export function deskBarsNodes(state: DeskBarsInput): DeskFlowNode[] {
  const current = deskCurrentBars(state);
  return DESK_BARS_NODES.map((node) => {
    const wiring: DeskWiringState = node.id === current ? 'current' : 'available';
    return { ...node, wiring, stateLabel: wiringWord(wiring) };
  });
}

function flowNode(
  node: { id: string; title: string; opportunity: string; wiring: DeskWiringState; stateLabel: string },
  attr: 'data-engine' | 'data-source',
  facts: { localProvisioned: boolean; allowPyodide: boolean },
  fedBy?: DeskBarsId,
): string {
  const kind = attr === 'data-source' ? 'data' : 'engine';
  const safeId = escapeHtml(node.id);
  const titleId = `desk-${kind}-${safeId}-title`;
  const stateId = `desk-${kind}-${safeId}-state`;
  const oppId = `desk-${kind}-${safeId}-opp`;
  const current = node.wiring === 'current' ? ' aria-current="true"' : '';
  const fed = fedBy ? ` data-fed-by="${fedBy}"` : '';
  const href = deskNodeHref(node.id, facts);
  const inner = `<span class="flow__rail" aria-hidden="true">${flowGlyph(node.wiring)}</span><span class="flow__body"><span class="flow__head"><span class="flow__lead"><span class="flow__title" id="${titleId}">${escapeHtml(node.title)}</span><span class="flow__opp" id="${oppId}">${escapeHtml(node.opportunity)}</span></span><span class="flow__state" id="${stateId}">${escapeHtml(node.stateLabel)}</span></span></span>`;
  const shell = href
    ? `<a class="flow__hit" href="${escapeHtml(href)}" aria-labelledby="${titleId} ${stateId}" aria-describedby="${oppId}">${inner}</a>`
    : `<span class="flow__plain">${inner}</span>`;
  return `<li class="flow__node" ${attr}="${safeId}" data-wiring="${node.wiring}"${current}${fed}>${shell}</li>`;
}

const TWIST_GLYPH =
  '<svg class="flow__twist" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 4l4.5 4L6 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * One collapsible flow lane. `<details>` keeps the desk scriptless — the
 * browser owns the toggle. The summary line carries the live selection so the
 * collapsed lane still shows what is current; expanding reveals the full
 * wiring map. The label span keeps the `desk-*-title` id the node list is
 * labelled by.
 */
function flowDisclosure(kind: 'data' | 'engine', value: string, inner: string): string {
  const label = kind === 'data' ? 'Data' : 'Engines';
  const titleId = `desk-${kind}-title`;
  return `<details class="flow__disclose" data-disclose="${kind}"><summary class="flow__summary">${TWIST_GLYPH}<span class="flow__summary-label" id="${titleId}">${escapeHtml(label)}</span><span class="flow__summary-value">${escapeHtml(value)}</span></summary>${inner}</details>`;
}

/**
 * Data lane, then one shared rail, then the engines. Each lane is a collapsed
 * disclosure whose summary names the live pick. Chart and run share one
 * `resolveHistoryBars` result; every engine node is fed by that same id.
 * Rail glyphs are decorative. State words are in the text.
 */
function deskFlowHtml(snap: DeskSnapshot): string {
  const facts = normalizeDeskEngineFacts(snap);
  const barsId = deskCurrentBars(snap);
  const barsTitle = DESK_BARS_NODES.find((node) => node.id === barsId)?.title ?? 'Sample';
  const auto = facts.modeAuto ? '<p class="flow__auto">Auto mode</p>' : '';
  const dataItems = deskBarsNodes(snap)
    .map((node) => flowNode(node, 'data-source', facts))
    .join('');
  const engineItems = deskEngineNodes(facts)
    .map((node) => flowNode(node, 'data-engine', facts, barsId))
    .join('');
  const engineValue = facts.modeAuto ? `${deskWiringLabel(facts)} (auto)` : deskWiringLabel(facts);
  const data = flowDisclosure(
    'data',
    deskDataLabel(snap),
    `<ol class="flow__nodes" role="list" aria-labelledby="desk-data-title">${dataItems}</ol>`,
  );
  const engine = flowDisclosure(
    'engine',
    engineValue,
    `${auto}<ol class="flow__nodes" role="list" aria-labelledby="desk-engine-title">${engineItems}</ol>`,
  );
  const share = `<div class="flow__share" data-flow="shared" data-fed-by="${barsId}"><span class="flow__share-rail" aria-hidden="true"></span><p class="flow__share-label">${escapeHtml(barsTitle)} feeds every engine</p></div>`;
  return `<section class="flow" aria-labelledby="desk-flow-title"><h2 id="desk-flow-title">Flow</h2>${data}${share}${engine}</section>`;
}

/**
 * Side-panel document. No scripts. Buttons are `command:` links from `DESK_ACTIONS`.
 */
export function renderDeskHtml(snap: DeskSnapshot, nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  const emptySession = !snap.chartOpen && !snap.symbol.trim();
  const headline = escapeHtml(deskHeadline(snap));
  const meta = escapeHtml(metaLine(snap));
  const script = snap.scriptName.trim();
  const scriptHtml = script
    ? `<p class="script">Script · ${escapeHtml(script)}</p>`
    : '';
  const engine = escapeHtml(snap.engineLabel.trim() || 'Server');
  const auto = snap.modeAuto === true ? ' (auto)' : '';
  const run = escapeHtml(deskRunLabel(snap.run));
  const runIcon = axisIconSvg(deskRunIcon(snap.run), {
    size: 12,
    className: 'pill__icon',
  });
  const groups = DESK_ACTIONS.map((group) => groupHtml(group, snap.run)).join('');
  const sessionClass = emptySession ? 'session session--empty' : 'session';
  const metaClass = emptySession ? 'meta meta--empty' : 'meta';
  const css = `  :root {
    color-scheme: light dark;
    --desk-gap-xs: 4px;
    --desk-gap: 8px;
    --desk-pad: 14px;
    --desk-radius: 4px;
    --desk-radius-pill: 999px;
    --desk-control-h: 28px;
    --desk-label: 11px;
    --desk-label-tracking: 0.06em;
    --desk-focus: var(--vscode-focusBorder, #8b9cff);
    --desk-border: var(--vscode-widget-border, rgba(128, 128, 128, 0.45));
    --desk-dim: var(--vscode-descriptionForeground, #9aa3b2);
    --desk-btn-bg: var(--vscode-button-background, #0e639c);
    --desk-btn-fg: var(--vscode-button-foreground, #fff);
    --desk-btn-hover: var(--vscode-button-hoverBackground, #1177bb);
    --desk-btn-sec-bg: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.16));
    --desk-btn-sec-fg: var(--vscode-button-secondaryForeground, inherit);
    --desk-btn-sec-hover: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.28));
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: var(--desk-pad);
    color: var(--vscode-foreground, #bfbdb6);
    background: var(--vscode-sideBar-background, transparent);
    font-family: var(--vscode-font-family, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    line-height: 1.4;
    overflow-wrap: break-word;
  }
  .flow {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0 0 8px;
    padding: 0 0 6px;
    border-bottom: 1px solid var(--desk-border);
    min-width: 0;
  }
  .flow__auto {
    margin: 2px 0 0;
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: var(--desk-label-tracking);
    text-transform: uppercase;
    line-height: 1.15;
    color: var(--desk-dim);
  }
  .flow__disclose { min-width: 0; }
  .flow__summary {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    column-gap: 8px;
    align-items: center;
    min-width: 0;
    min-block-size: 24px;
    padding-block: 1px;
    border-radius: var(--desk-radius);
    color: inherit;
    cursor: pointer;
    list-style: none;
    user-select: none;
  }
  .flow__summary::-webkit-details-marker { display: none; }
  .flow__twist {
    display: block;
    inline-size: 12px;
    block-size: 12px;
    margin-inline: 2px;
    color: var(--desk-dim);
    transition: transform 120ms ease-out;
  }
  .flow__disclose[open] > .flow__summary .flow__twist { transform: rotate(90deg); }
  .flow__summary-label {
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: var(--desk-label-tracking);
    text-transform: uppercase;
    color: var(--desk-dim);
  }
  .flow__summary-value {
    font-size: var(--desk-label);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
    text-align: end;
  }
  .flow__summary:active { background-color: var(--desk-btn-sec-bg); }
  .flow__summary:focus-visible {
    outline: 2px solid var(--desk-focus);
    outline-offset: 2px;
  }
  .flow__nodes {
    list-style: none;
    margin: 2px 0 0;
    padding: 0;
    min-width: 0;
  }
  .flow__node { min-width: 0; }
  .flow__hit,
  .flow__plain {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    column-gap: 8px;
    align-items: stretch;
    min-width: 0;
    min-inline-size: 0;
    min-block-size: 24px;
    padding-block: 1px;
    color: inherit;
    text-decoration: none;
  }
  .flow__hit { border-radius: var(--desk-radius); }
  .flow__hit:active { background-color: var(--desk-btn-sec-bg); }
  .flow__hit:focus-visible {
    outline: 2px solid var(--desk-focus);
    outline-offset: 2px;
  }
  .flow__plain { cursor: default; }
  .flow__rail {
    position: relative;
    display: flex;
    justify-content: center;
    align-self: stretch;
    width: 16px;
    min-height: 16px;
  }
  .flow__rail::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 7px;
    border-inline-start: 1px solid var(--desk-border);
  }
  .flow__nodes:first-of-type .flow__node:first-child .flow__rail::before { inset-block-start: 10px; }
  .flow__nodes:last-of-type .flow__node:last-child .flow__rail::before { inset-block-end: calc(100% - 10px); }
  .flow__glyph {
    position: relative;
    z-index: 1;
    display: block;
    width: 16px;
    height: 16px;
    margin-block-start: 2px;
    color: var(--desk-dim);
  }
  .flow__body { min-width: 0; min-inline-size: 0; }
  .flow__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 6px;
    row-gap: 0;
    min-width: 0;
  }
  .flow__lead {
    min-width: 0;
    min-inline-size: 0;
    line-height: 1.2;
    overflow-wrap: break-word;
  }
  .flow__title {
    font-weight: 600;
    line-height: 1.2;
    min-width: 0;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .flow__state {
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
    color: var(--desk-dim);
  }
  .flow__opp {
    display: inline;
    margin: 0;
    margin-inline-start: 0.35em;
    min-width: 0;
    min-inline-size: 0;
    color: var(--desk-dim);
    font-size: var(--desk-label);
    line-height: 1.15;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }
  .flow__node[data-wiring="current"] .flow__body {
    border-inline-start: 2px solid var(--vscode-textLink-foreground, Highlight);
    padding-inline-start: 6px;
  }
  .flow__node[data-wiring="current"] .flow__glyph,
  .flow__node[data-wiring="current"] .flow__state {
    color: var(--vscode-textLink-foreground, Highlight);
  }
  .flow__node[data-wiring="unwired"] .flow__glyph,
  .flow__node[data-wiring="unwired"] .flow__state {
    color: var(--vscode-disabledForeground, GrayText);
  }
  .flow__share {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
    min-width: 0;
    min-block-size: 16px;
  }
  .flow__share-rail {
    position: relative;
    align-self: stretch;
    width: 16px;
  }
  .flow__share-rail::before {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 7px;
    border-inline-start: 1px solid var(--desk-border);
  }
  .flow__share-rail::after {
    content: "";
    position: absolute;
    inset-block-start: 50%;
    inset-inline-start: 7px;
    inline-size: 10px;
    border-block-start: 1px solid var(--desk-border);
  }
  .flow__share-label {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    text-wrap: pretty;
    font-size: var(--desk-label);
    font-weight: 500;
    letter-spacing: 0.04em;
    line-height: 1.15;
    text-transform: uppercase;
    color: var(--desk-dim);
  }
  .flow__title,
  .flow__opp,
  .flow__state,
  .flow__auto,
  .flow__share-label,
  .flow__summary-label,
  .flow__summary-value,
  .flow h2 {
    text-box: trim-both cap text;
  }
  .session {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0 0 16px;
    padding: 0 0 14px;
    border-bottom: 1px solid var(--desk-border);
  }
  .session--empty { gap: 8px; }
  .brand {
    display: flex;
    align-items: center;
    gap: var(--desk-gap-xs);
  }
  .kicker {
    margin: 0;
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: var(--desk-label-tracking);
    text-transform: uppercase;
    color: var(--desk-dim);
  }
  .hoox {
    display: block;
    width: 14px;
    height: 14px;
    flex: 0 0 auto;
    color: var(--desk-dim);
  }
  .hoox[data-run="running"] { color: var(--vscode-textLink-foreground, #8b9cff); }
  @media (prefers-reduced-motion: no-preference) {
    .hoox[data-run="running"] g path { animation: hoox-flicker 1.5s infinite; }
    .hoox[data-run="running"] g path:nth-child(2) { animation-delay: 80ms; }
    .hoox[data-run="running"] g path:nth-child(3) { animation-delay: 160ms; }
    .hoox[data-run="running"] g path:nth-child(4) { animation-delay: 240ms; }
    .hoox[data-run="running"] g path:nth-child(5) { animation-delay: 320ms; }
  }
  @keyframes hoox-flicker {
    0%, 100% { opacity: 1; }
    7% { opacity: 0.35; }
    11% { opacity: 1; }
    19% { opacity: 0.15; }
    23% { opacity: 0.9; }
    31% { opacity: 0.4; }
    37%, 100% { opacity: 1; }
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--desk-gap);
  }
  h1 {
    margin: 0;
    min-width: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.25;
    font-variant-numeric: tabular-nums;
    text-wrap: balance;
  }
  .pill {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: var(--desk-gap-xs);
    min-height: 22px;
    padding: 2px 10px;
    border-radius: var(--desk-radius-pill);
    border: 1px solid var(--desk-border);
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--desk-dim);
  }
  .pill__icon {
    display: block;
    width: 12px;
    height: 12px;
    flex: 0 0 auto;
  }
  .pill[data-run="idle"] { color: var(--desk-dim); }
  .pill[data-run="running"] { color: var(--vscode-textLink-foreground, #8b9cff); }
  .pill[data-run="ok"] { color: var(--vscode-testing-iconPassed, #aad94c); }
  .pill[data-run="error"] { color: var(--vscode-errorForeground, #f07178); }
  .pill[data-run="stopped"] { color: var(--vscode-editorWarning-foreground, #ffb454); }
  .meta, .script, .engine {
    margin: 0;
    color: var(--desk-dim);
    font-variant-numeric: tabular-nums;
  }
  .meta--empty {
    max-width: 36em;
    padding: 8px 10px;
    border-radius: var(--desk-radius);
    border: 1px dashed var(--desk-border);
    background: color-mix(in oklch, var(--desk-btn-sec-bg) 55%, transparent);
    line-height: 1.45;
  }
  .group { margin: 0 0 14px; }
  .group + .group { margin-top: 2px; }
  h2 {
    margin: 0 0 8px;
    font-size: var(--desk-label);
    font-weight: 600;
    letter-spacing: var(--desk-label-tracking);
    text-transform: uppercase;
    color: var(--desk-dim);
    text-wrap: balance;
  }
  .flow h2 { margin: 0; line-height: 1.15; text-wrap: balance; }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  /* An odd count would orphan the last button at half width — span it instead. */
  .grid > .btn:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }
  .grid--primary {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    margin-bottom: 6px;
  }
  .btn {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    min-width: 0;
    min-height: var(--desk-control-h);
    padding: 4px 10px;
    border-radius: var(--desk-radius);
    border: 1px solid var(--desk-border);
    background: var(--desk-btn-sec-bg);
    color: var(--desk-btn-sec-fg);
    text-decoration: none;
    text-align: left;
    font-weight: 500;
    line-height: 1.2;
    transition: background-color 120ms ease-out, border-color 120ms ease-out, opacity 120ms ease-out, transform 120ms ease-out;
  }
  .btn__icon {
    display: block;
    width: 14px;
    height: 14px;
    flex: 0 0 auto;
  }
  .btn__label {
    min-width: 0;
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
  .btn.primary {
    background: var(--desk-btn-bg);
    color: var(--desk-btn-fg);
    border-color: transparent;
    font-weight: 600;
  }
  .btn:active { transform: translateY(0.5px); opacity: 0.92; }
  .btn:focus-visible {
    outline: 2px solid var(--desk-focus);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .flow__hit:hover { background-color: var(--desk-btn-sec-hover); }
    .flow__summary:hover { background-color: var(--desk-btn-sec-hover); }
    .btn:hover { background: var(--desk-btn-sec-hover); }
    .btn.primary:hover { background: var(--desk-btn-hover); }
  }
  @media (pointer: coarse) {
    .flow__hit { min-block-size: 44px; }
    .flow__summary { min-block-size: 40px; }
    .btn { min-block-size: 40px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .btn { transition: none; }
    .flow__twist { transition: none; }
    .btn:active { transform: none; }
  }
  .hint {
    margin: 8px 0 0;
    padding-top: 10px;
    border-top: 1px solid var(--desk-border);
    color: var(--desk-dim);
    font-size: var(--desk-label);
    line-height: 1.45;
  }
  @media (forced-colors: active) {
    .btn, .pill, .meta--empty, .session, .hint, .flow {
      border-color: CanvasText;
    }
    .btn.primary {
      border-color: ButtonText;
      border-width: 2px;
    }
    .flow__rail::before,
    .flow__share-rail::before,
    .flow__share-rail::after { border-color: CanvasText; }
    .flow__glyph { color: CanvasText; }
    .flow__twist { color: CanvasText; }
    .hoox { color: CanvasText; }
    .flow__node[data-wiring="current"] .flow__body {
      border-inline-start-color: Highlight;
    }
    .flow__node[data-wiring="current"] .flow__glyph,
    .flow__node[data-wiring="current"] .flow__state {
      color: Highlight;
    }
    .btn:hover,
    .flow__hit:hover,
    .flow__summary:hover,
    .flow__hit:active,
    .flow__summary:active { outline: 1px solid Highlight; }
    .btn:focus-visible,
    .flow__hit:focus-visible,
    .flow__summary:focus-visible {
      outline: 2px solid Highlight;
      outline-offset: 2px;
    }
  }
`;
  const body = `  ${deskFlowHtml(snap)}
  <header class="${sessionClass}">
    <div class="brand">${hooxMarkHtml(snap.run)}<p class="kicker">AXIS</p></div>
    <div class="head">
      <h1>${headline}</h1>
      <span class="pill" data-run="${escapeHtml(snap.run)}">${runIcon}<span class="pill__label">${run}</span></span>
    </div>
    <p class="${metaClass}">${meta}</p>
    ${scriptHtml}
    <p class="engine">Engine · ${engine}${auto}</p>
  </header>
  ${groups}
  <p class="hint">${snap.run === 'running' ? 'Ctrl+Enter or Cmd+Enter stops the run.' : 'Ctrl+Enter or Cmd+Enter runs the open script.'}</p>
`;
  return buildHtmlDoc({
    title: 'AXIS',
    csp: deskCsp(safeNonce),
    nonce: safeNonce,
    css,
    body,
    headExtra: '<meta name="color-scheme" content="light dark">',
  });
}
