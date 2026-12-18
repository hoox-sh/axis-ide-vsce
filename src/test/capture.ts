// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 only.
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
 * README screenshot capture suite (vscode side). Not a mocha file — it is
 * loaded directly as the `extensionTestsPath` by `bun run screenshots` and
 * never runs in the regular Electron suite.
 *
 * This side drives UI state with the `vscode` API only. CDP (window
 * screenshots, webview clicks, DOM waits, layout sizing, gates) lives in the
 * runner process (`captureScreenshots.ts`), because playwright-core cannot
 * load inside the extension host. The two processes talk through a small
 * command file: the suite writes `{ id, …command }`, the runner acks
 * `{ ack, ok, value }`.
 *
 * All runs go through the offline Pyodide engine (vendored Wasm + trusted
 * wheel) with Sample candles, so captures never touch the network. The one
 * exception is the profiler shot, which runs the bundled backend wheel as a
 * loopback local engine only when the runner verified the host Python can
 * import its dependencies; otherwise it is deferred, never faked.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { RUN_NO_PINE_MESSAGE } from '../constants';

const CHART_VIEW_TYPE = 'axis.chart';
const REPO_ROOT = process.env.AXIS_IDE_CAPTURE_ROOT || path.resolve(__dirname, '../..');
const PROTOCOL_FILE = path.join(REPO_ROOT, '.vscode-test', 'capture.json');
const SUITE_LOG_FILE = path.join(REPO_ROOT, '.vscode-test', 'capture-suite.log');
const FIXTURE_DIR = path.join(REPO_ROOT, '.vscode-test', 'capture-fixtures');
const LOCAL_ENGINE_STATUS_FILE = path.join(
  REPO_ROOT,
  '.vscode-test',
  'local-engine',
  'status.json',
);

const THEME_CLASS_DARK = 'hoox-sh-axis-ide-themes-hoox-axis-dark-color-theme-json';
const THEME_CLASS_LIGHT = 'hoox-sh-axis-ide-themes-hoox-axis-light-color-theme-json';

const DESK_MARKER = "document.querySelectorAll('.flow__disclose').length === 2";
const CHART_MARKER = "document.getElementById('chart-toolbar') !== null";
const START_MARKER = "document.getElementById('start-pick') !== null";
const PREVIEW_MARKER = "document.querySelector('.pv-shell') !== null";
const STRATEGY_MARKER =
  "(document.querySelector('main .title')?.textContent ?? '').trim() === 'Strategy'";
const LOGS_MARKER = "document.querySelector('main .bar .summary') !== null";
const GLYPHS_MARKER = "document.querySelector('.glyphs-pane') !== null";
const COLORS_MARKER = "document.querySelector('.colors-pane') !== null";

const CHART_PAINTED = `(() => {
  const empty = document.getElementById('chart-empty');
  const loading = document.getElementById('chart-loading');
  const canvases = [...document.querySelectorAll('canvas')];
  const legend = document.querySelectorAll('#chart-legend-plots li').length;
  const painted = canvases.some((canvas) => {
    if (canvas.width <= 0 || canvas.height <= 0) return false;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4 * 97) {
        if (data[i + 3] !== 0) n += 1;
      }
      return n > 10;
    } catch {
      return canvas.width > 0;
    }
  });
  return (!empty || empty.hidden) && (!loading || loading.hidden) && painted && legend >= 1;
})()`;

const DESK_SMA_READY = `(() => {
  const text = document.body.innerText;
  return /BTC\\/USDT/.test(text) && /Run ok/.test(text) && /1m · Sample/.test(text) &&
    /Script · sma\\.pine/.test(text) && /Engine · Pyodide/.test(text);
})()`;

const DESK_FLOW_COLLAPSED =
  "document.querySelectorAll('.flow__disclose[open]').length === 0 ? true : undefined";

const LOGS_PINE = [
  '//@version=6',
  '// AXIS logs fixture',
  'indicator("AXIS logs", overlay=true)',
  'if bar_index == 0',
  '    log.info("AXIS run started")',
  '    log.warning("Sample warning line")',
  'if bar_index == 10',
  '    log.error("Sample error line")',
  'plot(close, "Close", color=#939FFF)',
  '',
].join('\n');

/** A workbench-page expression evaluated by the runner. */
type CaptureCommand = {
  id: number;
  waitPage?: string;
  waitFrameMarker?: string;
  waitFrameExpr?: string;
  readFrame?: { marker: string; expr: string };
  readPage?: string;
  click?: { marker: string; selector: string };
  fillFrame?: { marker: string; selector: string; value: string };
  canvasClick?: { marker: string; x: number; y: number };
  clickPage?: { selector: string; index?: number };
  type?: string;
  press?: string;
  shot?: string;
  settleMs?: number;
  timeoutMs?: number;
  note?: string;
  setPanelHeight?: number;
  panelView?: string;
  expandDebugScopes?: boolean;
  resetChrome?: boolean;
  recordStart?: { intervalMs?: number };
  recordStop?: boolean;
  finish?: boolean;
};

const PANEL_SHOTS = new Set(['run-output', 'strategy-results', 'logs', 'glyphs', 'colors']);
const PROFILER_CHIP_LINES = `(() => {
  const found = new Set();
  for (const root of document.querySelectorAll('.view-lines, .view-overlays')) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const pseudo of ['::before', '::after']) {
        let content = '';
        try { content = getComputedStyle(el, pseudo).content || ''; } catch {}
        if (/\\d+(\\.\\d+)?%/.test(content)) found.add(el.closest('.view-line') || el);
      }
      if (/\\d+(\\.\\d+)?%/.test(el.textContent || '') && el.children.length === 0) {
        found.add(el.closest('.view-line') || el);
      }
    }
  }
  return found.size;
})()`;

type CaptureAck =
  | { ack: number; ok: true; value?: unknown }
  | { ack: number; ok: false; error: string };

type LocalEngineStatus = {
  available: boolean;
  reason?: string;
  python?: string;
  cwd?: string;
};

function log(message: string): void {
  const line = `[axis-ide capture] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(SUITE_LOG_FILE, `${line}\n`);
  } catch {
    // logging must never fail the capture
  }
}

async function closeStartPanelTab(): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let closed = false;
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of [...group.tabs]) {
        if (tab.label === 'Choose how to run') {
          try {
            await vscode.window.tabGroups.close(tab);
            closed = true;
          } catch {
            // panel may already be gone
          }
        }
      }
    }
    if (!closed) return;
    await sleep(150);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readProtocol(): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(PROTOCOL_FILE, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writeProtocol(value: unknown): void {
  fs.mkdirSync(path.dirname(PROTOCOL_FILE), { recursive: true });
  const tmp = `${PROTOCOL_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, PROTOCOL_FILE);
}

async function waitFor<T>(
  label: string,
  probe: () => T | undefined | Promise<T | undefined>,
  timeoutMs: number,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) {
      throw new Error(`capture: timed out after ${timeoutMs}ms waiting for ${label}`);
    }
    await sleep(25);
  }
}

/** Send one command to the runner and await its ack. */
async function ask(command: Omit<CaptureCommand, 'id'>, timeoutMs = 120_000): Promise<unknown> {
  const id = ++askId;
  writeProtocol({ ...command, id });
  const ack = await waitFor(
    `runner ack for command ${id}${command.shot ? ` (shot ${command.shot})` : ''}`,
    () => {
      const raw = readProtocol() as Partial<CaptureAck> | undefined;
      return raw && raw.ack === id ? (raw as CaptureAck) : undefined;
    },
    timeoutMs,
  );
  if (!ack.ok) throw new Error(`capture: runner failed: ${ack.error}`);
  return ack.value;
}
let askId = 0;

async function executeCommand(command: string, ...rest: unknown[]): Promise<unknown> {
  return vscode.commands.executeCommand(command, ...rest);
}

function chartDocJson(
  scriptId: string,
  scriptUri: string,
  symbol = 'BTC/USDT',
  interval = '1m',
): Record<string, unknown> {
  return {
    schema: 'axis.chart.v1',
    symbol,
    exchange: 'bybit',
    market: 'spot',
    interval,
    historyBars: 90,
    chartType: 'candles',
    theme: 'void',
    panes: [{ id: 'price', kind: 'price' }],
    scripts: [{ id: scriptId, uri: scriptUri, inputs: {} }],
    drawings: [],
    engine: 'server',
    source: '',
    barsPath: '',
  };
}

function writeSmaChart(): void {
  fs.writeFileSync(
    path.join(FIXTURE_DIR, 'sma.axis.json'),
    `${JSON.stringify(chartDocJson('sma', './sma.pine'), null, 2)}\n`,
  );
}

function writeStrategyChart(): void {
  fs.writeFileSync(
    path.join(FIXTURE_DIR, 'strategy.axis.json'),
    `${JSON.stringify(chartDocJson('strategy', './strategy.pine'), null, 2)}\n`,
  );
}

function prepareFixtures(): void {
  fs.rmSync(FIXTURE_DIR, { recursive: true, force: true });
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, 'examples', 'sma.pine'),
    path.join(FIXTURE_DIR, 'sma.pine'),
  );
  // The real engine tracks strategy equity internally but only exposes it as
  // a series when the script plots strategy.equity. Plot it with
  // display=display.none so the Strategy Report's equity sparkline (manifest
  // acceptance: svg.equity) still renders from real engine output while the
  // price pane stays scaled to close/sma2; the example fixture itself stays
  // untouched.
  const strategySource = fs.readFileSync(path.join(REPO_ROOT, 'examples', 'strategy.pine'), 'utf8');
  const strategyWithEquity = strategySource.includes('strategy.equity')
    ? strategySource
    : strategySource.replace(
        'plot(ta.sma(close, 2), title="sma2")',
        'plot(ta.sma(close, 2), title="sma2")\nplot(strategy.equity, title="equity", display=display.none)',
      );
  fs.writeFileSync(path.join(FIXTURE_DIR, 'strategy.pine'), strategyWithEquity);
  writeSmaChart();
  writeStrategyChart();
  fs.writeFileSync(path.join(FIXTURE_DIR, 'logs.pine'), LOGS_PINE);
  fs.writeFileSync(
    path.join(FIXTURE_DIR, 'logs.axis.json'),
    `${JSON.stringify(chartDocJson('logs', './logs.pine'), null, 2)}\n`,
  );
}

function fixturePath(name: string): string {
  return path.join(FIXTURE_DIR, name);
}

async function openTextFile(fsPath: string, column = vscode.ViewColumn.One): Promise<vscode.TextEditor> {
  const uri = vscode.Uri.file(fsPath);
  const doc = await vscode.workspace.openTextDocument(uri);
  return vscode.window.showTextDocument(doc, { viewColumn: column, preview: false });
}

async function openPine(name: string): Promise<vscode.TextEditor> {
  const editor = await openTextFile(fixturePath(`${name}.pine`));
  // PYNE normalizes *.pine to pinescript on open; wait for the language id.
  await waitFor(
    `${name}.pine language`,
    () => (editor.document.languageId === 'pinescript' ? true : undefined),
    10_000,
  ).catch(() => undefined);
  return editor;
}

async function activateTab(
  predicate: (tab: vscode.Tab) => boolean,
  labelForError: string,
): Promise<void> {
  const focusCommands = [
    'workbench.action.focusFirstEditorGroup',
    'workbench.action.focusSecondEditorGroup',
    'workbench.action.focusThirdEditorGroup',
    'workbench.action.focusFourthEditorGroup',
  ];
  for (let gi = 0; gi < vscode.window.tabGroups.all.length; gi += 1) {
    const group = vscode.window.tabGroups.all[gi];
    const idx = group.tabs.findIndex(predicate);
    if (idx < 0) continue;
    await executeCommand(focusCommands[gi] ?? 'workbench.action.focusLastEditorGroup');
    await sleep(180);
    const currentIdx = vscode.window.tabGroups.all[gi]?.tabs.findIndex(predicate) ?? idx;
    await executeCommand('workbench.action.openEditorAtIndex', currentIdx);
    await sleep(250);
    return;
  }
  throw new Error(`capture: no tab matching ${labelForError}`);
}

async function focusEditor(editor: vscode.TextEditor): Promise<void> {
  const uriString = editor.document.uri.toString();
  let open = false;
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input as { uri?: vscode.Uri } | undefined;
      if (input?.uri?.toString() === uriString) open = true;
    }
  }
  if (open) {
    await activateTab((tab) => {
      const input = tab.input as { uri?: vscode.Uri } | undefined;
      return input?.uri?.toString() === uriString;
    }, uriString);
    return;
  }
  await vscode.window.showTextDocument(editor.document, {
    viewColumn: vscode.ViewColumn.One,
    preview: false,
  });
}

async function runScript(): Promise<void> {
  const result = await executeCommand('axis.runScript');
  if (result === RUN_NO_PINE_MESSAGE) {
    throw new Error('capture: runScript returned the no-Pine message');
  }
}

async function clearNotifications(): Promise<void> {
  try {
    await executeCommand('notifications.clearAll');
  } catch {
    // Command may not be registered in some builds; the runner also dismisses.
  }
  await sleep(120);
}

async function closePanel(): Promise<void> {
  try {
    await executeCommand('workbench.action.closePanel');
  } catch {
    // no panel open
  }
  await sleep(150);
}

async function waitForDebugStopped(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!vscode.debug.activeDebugSession) return true;
    await sleep(100);
  }
  return !vscode.debug.activeDebugSession;
}

function clearAllBreakpoints(): void {
  try {
    const breakpoints = [...vscode.debug.breakpoints];
    if (breakpoints.length > 0) vscode.debug.removeBreakpoints(breakpoints);
  } catch {
    // best-effort cleanup of capture-only breakpoints
  }
}

async function stopDebugSession(reason: string): Promise<void> {
  const session = vscode.debug.activeDebugSession;
  if (!session) {
    clearAllBreakpoints();
    return;
  }
  log(`stopping debug session ${session.type} (${reason})`);
  try {
    await vscode.debug.stopDebugging(session);
  } catch (err) {
    log(`warn: stopDebugging failed (${reason}): ${String(err)}`);
  }
  if (await waitForDebugStopped(5_000)) {
    clearAllBreakpoints();
    await sleep(250);
    return;
  }
  try {
    await executeCommand('workbench.action.debug.stop');
  } catch (err) {
    log(`warn: workbench.action.debug.stop failed (${reason}): ${String(err)}`);
  }
  if (await waitForDebugStopped(3_000)) {
    clearAllBreakpoints();
    await sleep(250);
    return;
  }
  try {
    await session.customRequest('disconnect', { restart: false });
  } catch (err) {
    log(`warn: debug disconnect customRequest failed (${reason}): ${String(err)}`);
  }
  if (await waitForDebugStopped(2_000)) {
    clearAllBreakpoints();
    await sleep(250);
    return;
  }
  throw new Error(`capture: debug session ${session.type} still active after stop (${reason})`);
}

async function ensureProfilerOff(reason: string): Promise<void> {
  const enabled = () =>
    vscode.workspace.getConfiguration('axis.profiler').get<boolean>('enabled') === true;
  if (enabled()) {
    await executeCommand('axis.profiler.toggle');
    await waitFor(
      `profiler disabled (${reason})`,
      () => (enabled() ? undefined : true),
      5_000,
    ).catch(() => undefined);
    await sleep(250);
    await clearNotifications();
  }
  const chips = Number((await ask({ readPage: PROFILER_CHIP_LINES })) ?? 0);
  if (chips > 0) {
    throw new Error(`capture: profiler decorations still present on ${chips} line(s) (${reason})`);
  }
}

async function readPanelHeight(): Promise<number> {
  const value = await ask({
    readPage:
      "(() => { const p = document.querySelector('.part.panel'); return p ? Math.round(p.getBoundingClientRect().height) : 0; })()",
  });
  return Number(value ?? 0);
}

async function resetShotState(name: string): Promise<void> {
  if (name !== 'bar-debug') await stopDebugSession(`before ${name}`);
  else clearAllBreakpoints();
  if (name !== 'profiler') await ensureProfilerOff(`before ${name}`);
  if (!PANEL_SHOTS.has(name)) await closePanel();
  await clearNotifications();
}

async function resetUi(): Promise<void> {
  try {
    await executeCommand('workbench.action.closeQuickOpen');
  } catch {
    // no quick input open
  }
  await closeStartPanelTab();
  await closePanel();
  try {
    await executeCommand('workbench.action.closeAllEditors');
  } catch {
    // nothing open
  }
  await sleep(350);
  await executeCommand('workbench.view.extension.axis');
  await sleep(250);
}

function chartTabUri(labelPart: string): vscode.Uri | undefined {
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input as { viewType?: string; uri?: vscode.Uri } | undefined;
      if (input?.viewType === CHART_VIEW_TYPE && tab.label.includes(labelPart)) {
        return input.uri;
      }
    }
  }
  return undefined;
}

async function activateChartTab(labelPart: string): Promise<vscode.Uri> {
  const uri = chartTabUri(labelPart);
  if (!uri) throw new Error(`capture: no chart tab labeled ${labelPart}`);
  await activateTab((tab) => {
    const input = tab.input as { viewType?: string } | undefined;
    return input?.viewType === CHART_VIEW_TYPE && tab.label.includes(labelPart);
  }, `chart tab ${labelPart}`);
  return uri;
}

async function moveActiveToRightGroup(): Promise<void> {
  await executeCommand('workbench.action.moveEditorToRightGroup');
  await waitFor(
    'two editor groups',
    () => (vscode.window.tabGroups.all.length >= 2 ? true : undefined),
    10_000,
  );
  await sleep(350);
}

async function twoColumns(scriptEditor: vscode.TextEditor, chartLabel: string): Promise<void> {
  await activateChartTab(chartLabel);
  await moveActiveToRightGroup();
  await focusEditor(scriptEditor);
  await activateChartTab(chartLabel);
}

function tabLabels(): string[] {
  return vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
}

function assertTabs(expected: string[]): void {
  const actual = tabLabels();
  const sortedActual = [...actual].sort();
  const sortedExpected = [...expected].sort();
  if (JSON.stringify(sortedActual) !== JSON.stringify(sortedExpected)) {
    throw new Error(
      `capture: open tabs are [${actual.join(', ')}], expected [${expected.join(', ')}]`,
    );
  }
}

async function waitChartPainted(): Promise<void> {
  await ask({
    waitFrameMarker: CHART_MARKER,
    waitFrameExpr: CHART_PAINTED,
    timeoutMs: 120_000,
  });
}

async function waitDeskReady(): Promise<void> {
  try {
    await ask({
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: DESK_SMA_READY,
      timeoutMs: 30_000,
    });
  } catch (err) {
    const text = await ask({
      readFrame: { marker: DESK_MARKER, expr: 'document.body.innerText.slice(0, 500)' },
    }).catch(() => undefined);
    throw new Error(`capture: desk not ready (${String(err)}): ${JSON.stringify(text)}`);
  }
}

async function takeShot(
  name: string,
  note?: string,
  extra: Omit<CaptureCommand, 'id' | 'shot' | 'note'> = {},
): Promise<void> {
  await resetShotState(name);
  const result = await ask(
    { ...extra, shot: name, note, settleMs: extra.settleMs ?? 350 },
    180_000,
  );
  log(`shot ${name}.png: ${JSON.stringify(result)}`);
}

async function applyTheme(
  label: string,
  classToken: string,
  editorBg: string,
  waitFrameMarker?: string,
): Promise<void> {
  const wb = vscode.workspace.getConfiguration('workbench');
  await wb.update('colorTheme', 'Default Dark Modern', vscode.ConfigurationTarget.Global);
  await sleep(250);
  await wb.update('colorTheme', label, vscode.ConfigurationTarget.Global);
  const expr = `(() => {
    const wb = document.querySelector('.monaco-workbench');
    if (!wb || !wb.classList.contains('${classToken}')) return false;
    const cs = getComputedStyle(wb);
    return cs.getPropertyValue('--vscode-editor-background').trim().toLowerCase() === '${editorBg.toLowerCase()}';
  })()`;
  await ask({
    waitPage: expr,
    ...(waitFrameMarker ? { waitFrameMarker } : {}),
    timeoutMs: 45_000,
  });
}

async function waitForTokenRulesCleared(): Promise<void> {
  const editorCfg = vscode.workspace.getConfiguration('editor');
  await waitFor(
    'Pine token customization rules cleared',
    () => {
      const tokens = editorCfg.get<Record<string, unknown>>('tokenColorCustomizations');
      const rules = Array.isArray(tokens?.textMateRules)
        ? (tokens.textMateRules as Array<{ scope?: unknown }>)
        : [];
      const hasPine = rules.some((rule) => JSON.stringify(rule?.scope ?? '').includes('pinescript'));
      const sem = editorCfg.get<Record<string, unknown>>('semanticTokenColorCustomizations');
      const semRules = Object.keys((sem?.rules as Record<string, unknown>) ?? {});
      const hasSemPine = semRules.some((key) => key.endsWith(':pinescript'));
      return !hasPine && !hasSemPine ? true : undefined;
    },
    10_000,
  ).catch(() => log('warn: Pine token customization rules still present'));
}

async function clearTokenCustomizations(): Promise<void> {
  const editorCfg = vscode.workspace.getConfiguration('editor');
  try {
    await editorCfg.update('tokenColorCustomizations', undefined, vscode.ConfigurationTarget.Global);
    await editorCfg.update(
      'semanticTokenColorCustomizations',
      undefined,
      vscode.ConfigurationTarget.Global,
    );
  } catch {
    // best-effort; PYNE with syntaxHighlighting none clears its rules too
  }
}

async function openStrategyResultsPanel(): Promise<void> {
  await clearNotifications();
  await executeCommand('axis.strategy.show');
  await ask({
    waitPage:
      "(() => { const p = document.querySelector('.part.panel'); return !!p && p.getBoundingClientRect().height > 100; })()",
    setPanelHeight: 400,
    panelView: 'Strategy Report',
  });
  await ask({ waitFrameMarker: STRATEGY_MARKER, timeoutMs: 30_000 });
  const strategyText = await ask({
    readFrame: {
      marker: STRATEGY_MARKER,
      expr:
        "({ text: document.body.innerText.slice(0, 1200), html: document.body.innerHTML.slice(0, 800), rows: document.querySelectorAll('table.trades tbody tr').length, metrics: document.querySelectorAll('.metric').length })",
    },
  });
  log(`strategy pane initial: ${JSON.stringify(strategyText)}`);
  await ask({
    waitFrameMarker: STRATEGY_MARKER,
    waitFrameExpr: `(() => {
      const rows = document.querySelectorAll('table.trades tbody tr').length;
      const metrics = document.querySelectorAll('.metric').length;
      const equity = document.querySelector('svg.equity') !== null;
      return rows >= 1 && metrics >= 3 && equity;
    })()`,
    timeoutMs: 30_000,
  });
  const panel = await ask({
    readPage: `(() => {
      const p = document.querySelector('.part.panel');
      const pane = [...document.querySelectorAll('.part.panel .pane')].find((el) =>
        (el.querySelector('.pane-header .title')?.textContent ?? '').trim() === 'Strategy Report');
      return {
        panelHeight: p ? Math.round(p.getBoundingClientRect().height) : 0,
        paneWidth: pane ? Math.round(pane.getBoundingClientRect().width) : 0,
      };
    })()`,
  });
  log(`strategy panel: ${JSON.stringify(panel)}`);
  const stats = await ask({
    readFrame: {
      marker: STRATEGY_MARKER,
      expr: `(() => ({
        rows: document.querySelectorAll('table.trades tbody tr').length,
        metrics: document.querySelectorAll('.metric').length,
        equity: document.querySelector('svg.equity') !== null,
        scroll: document.documentElement.scrollHeight,
        client: document.documentElement.clientHeight,
      }))()`,
    },
  });
  log(`strategy pane: ${JSON.stringify(stats)}`);
  const rec = stats as { rows?: number; metrics?: number; equity?: boolean; scroll?: number; client?: number };
  if (!rec || (rec.rows ?? 0) < 1 || (rec.metrics ?? 0) < 3 || !rec.equity) {
    throw new Error(`capture: strategy pane assertions failed: ${JSON.stringify(stats)}`);
  }
  const panelRec = panel as { panelHeight?: number; paneWidth?: number };
  if (!panelRec || (panelRec.panelHeight ?? 0) < 300) {
    throw new Error(`capture: strategy panel too short: ${JSON.stringify(panel)}`);
  }
  if ((panelRec.paneWidth ?? 0) < 700) {
    throw new Error(`capture: strategy pane squeezed: ${JSON.stringify(panel)}`);
  }
}

async function openPaneAndSize(
  command: string,
  panelView: string,
  height: number,
  marker: string,
  waitExpr: string,
): Promise<void> {
  await clearNotifications();
  await executeCommand(command);
  await ask({
    waitPage:
      "(() => { const p = document.querySelector('.part.panel'); return !!p && p.getBoundingClientRect().height > 100; })()",
    setPanelHeight: height,
    panelView,
  });
  await ask({
    waitFrameMarker: marker,
    waitFrameExpr: waitExpr,
    timeoutMs: 30_000,
  });
}

async function assertPanelHeight(min: number, max: number, label: string): Promise<number> {
  const value = await ask({
    readPage:
      "(() => { const p = document.querySelector('.part.panel'); return p ? Math.round(p.getBoundingClientRect().height) : 0; })()",
  });
  const h = Number(value ?? 0);
  log(`${label} panel height: ${h}px`);
  if (h < min || h > max) {
    throw new Error(`capture: ${label} panel height ${h}px outside ${min}–${max}px`);
  }
  return h;
}

async function assertQuickInput(
  title: string,
  extraExpr: string,
): Promise<Record<string, unknown>> {
  const value = await ask({
    waitPage: `(() => {
      const w = document.querySelector('.quick-input-widget');
      if (!w) return false;
      const r = w.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      return (w.innerText || '').includes(${JSON.stringify(title)});
    })()`,
    readPage: `(() => {
      const w = document.querySelector('.quick-input-widget');
      if (!w) return null;
      return {
        text: w.innerText,
        input: w.querySelector('input')?.value ?? '',
        placeholder: w.querySelector('input')?.getAttribute('placeholder') ?? '',
        rows: [...w.querySelectorAll('.monaco-list-row')].map((r) => r.innerText.trim()),
        extra: (${extraExpr})(w),
      };
    })()`,
  });
  log(`quick input (${title}): ${JSON.stringify(value)}`);
  return (value ?? {}) as Record<string, unknown>;
}

export async function run(): Promise<void> {
  const engineCfg = vscode.workspace.getConfiguration('axis.engine');
  const profilerCfg = vscode.workspace.getConfiguration('axis.profiler');
  const pyneCfg = vscode.workspace.getConfiguration('pynescript');
  const previousMode = engineCfg.get<string>('mode');
  const previousAllowPyodide = engineCfg.get<boolean>('allowPyodide');
  const previousProfiler = profilerCfg.get<boolean>('enabled');
  const previousSyntax = pyneCfg.get<string>('syntaxHighlighting');
  const previousTheme = vscode.workspace.getConfiguration('workbench').get<string>('colorTheme');

  let localEngine: LocalEngineStatus = { available: false, reason: 'status missing' };
  try {
    localEngine = JSON.parse(fs.readFileSync(LOCAL_ENGINE_STATUS_FILE, 'utf8')) as LocalEngineStatus;
  } catch {
    // runner did not prepare a local engine; profiler is deferred
  }

  try {
    prepareFixtures();

    // Offline, deterministic engine: Pyodide Wasm + trusted wheel, Sample bars.
    await engineCfg.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await engineCfg.update('allowPyodide', true, vscode.ConfigurationTarget.Global);
    await profilerCfg.update('enabled', false, vscode.ConfigurationTarget.Global);
    await pyneCfg.update('syntaxHighlighting', 'none', vscode.ConfigurationTarget.Global);
    await clearTokenCustomizations();

    // Open the first Pine editor + AXIS view so the runner can bind to this
    // window and activate the extension (no workspace folder is joined).
    const smaEditor = await openPine('sma');
    await executeCommand('workbench.view.extension.axis');
    await waitFor(
      'AXIS IDE extension active',
      () => {
        const ext = vscode.extensions.getExtension('hoox-sh.axis-ide');
        return ext?.isActive ? true : undefined;
      },
      30_000,
    );
    await sleep(250);
    await closeStartPanelTab();
    const anchorPath = path.join(REPO_ROOT, '.vscode-test', 'axis-capture-anchor.pine');
    fs.mkdirSync(path.dirname(anchorPath), { recursive: true });
    fs.writeFileSync(anchorPath, '//@version=6\n// capture window anchor\n');
    const anchorDoc = await vscode.workspace.openTextDocument(vscode.Uri.file(anchorPath));
    await vscode.window.showTextDocument(anchorDoc, {
      viewColumn: vscode.ViewColumn.One,
      preview: false,
    });
    await executeCommand('workbench.view.extension.axis');

    // Bind the runner, apply 1920x1080, set the desk to 300px, and force the
    // HOOX AXIS theme (explicit setting change resolves by settingsId).
    await applyTheme('HOOX AXIS', THEME_CLASS_DARK, '#030304', DESK_MARKER);
    await clearTokenCustomizations();
    await waitForTokenRulesCleared();
    await closeStartPanelTab();

    await vscode.window.showTextDocument(anchorDoc, {
      viewColumn: vscode.ViewColumn.One,
      preview: false,
    });
    await executeCommand('workbench.action.closeActiveEditor');
    await sleep(300);
    await closeStartPanelTab();
    await focusEditor(smaEditor);
    log(`tabs after anchor close: [${tabLabels().join(', ')}]`);
    await ask({
      waitPage: "document.querySelector('.view-lines .view-line') !== null",
      waitFrameMarker: DESK_MARKER,
      timeoutMs: 30_000,
    });

    // ── 1. theme-pine: script in HOOX AXIS colors after one real run ──
    await runScript();
    await waitChartPainted();
    await focusEditor(smaEditor);
    await waitDeskReady();
    await ask({
      waitPage: "document.querySelector('.view-lines .view-line') !== null",
    });
    assertTabs(['sma.pine', 'sma.axis.json']);
    await takeShot('theme-pine', 'HOOX AXIS dark theme, Pine tokens, desk 300px', {
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: DESK_SMA_READY,
    });

    // ── 2. chart-beside-script: chart moved to the right group ──
    await twoColumns(smaEditor, 'sma');
    await waitChartPainted();
    await waitDeskReady();
    assertTabs(['sma.pine', 'sma.axis.json']);
    await takeShot('chart-beside-script', 'script left, painted chart right', {
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: CHART_PAINTED,
    });

    // ── 3. plots-and-inputs: Inputs dialog open with Length and Source ──
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-toggle-inputs' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === true ? true : undefined",
    });
    const inputs = await ask({
      readFrame: {
        marker: CHART_MARKER,
        expr: `(() => {
          const dialog = document.getElementById('chart-inputs');
          const len = document.querySelector('#chart-inputs-fields [data-input-title="Length"]');
          const src = document.querySelector('#chart-inputs-fields [data-input-title="Source"]');
          return {
            open: dialog?.open === true,
            len: len ? len.value : null,
            src: src ? src.value : null,
            info: !!document.getElementById('chart-inputs-details'),
            groups: !!document.getElementById('chart-inputs-groups'),
            cancel: !!document.getElementById('chart-inputs-dismiss'),
            apply: !!document.getElementById('chart-inputs-apply'),
          };
        })()`,
      },
    });
    log(`inputs dialog: ${JSON.stringify(inputs)}`);
    const inputsRec = inputs as Record<string, unknown>;
    if (
      inputsRec.open !== true ||
      inputsRec.len !== '14' ||
      inputsRec.src !== 'close' ||
      inputsRec.info !== true ||
      inputsRec.groups !== true ||
      inputsRec.cancel !== true ||
      inputsRec.apply !== true
    ) {
      throw new Error(`capture: inputs dialog assertions failed: ${JSON.stringify(inputs)}`);
    }
    await takeShot('plots-and-inputs', 'Inputs dialog open: Length 14, Source close', {
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === true ? true : undefined",
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-inputs-dismiss' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === false ? true : undefined",
    });

    // ── 4. run-output: AXIS Run channel in the bottom panel ──
    await clearNotifications();
    await executeCommand('axis.showRunOutput');
    await ask({
      waitPage:
        "(() => { const p = document.querySelector('.part.panel'); return !!p && p.getBoundingClientRect().height > 100 && p.querySelectorAll('.view-line').length > 0; })()",
      setPanelHeight: 220,
    });
    const outputText = String(
      (await ask({
        readPage: "document.getElementById('workbench.parts.panel')?.innerText ?? ''",
      })) ?? '',
    ).replace(/\u00a0/g, ' ');
    log(`run output text: ${JSON.stringify(outputText.slice(0, 400))}`);
    if (!/run ok/.test(outputText) || !/uploaded=0/.test(outputText)) {
      throw new Error(`capture: run output missing run markers: ${outputText.slice(0, 300)}`);
    }
    await assertPanelHeight(190, 260, 'run-output');
    assertTabs(['sma.pine', 'sma.axis.json']);
    await ask({ resetChrome: true, settleMs: 150 });
    const runToolbarExpr = `(() => {
      const bar = document.getElementById('chart-toolbar');
      if (!bar) return false;
      const br = bar.getBoundingClientRect();
      return ['tool-drawing-menu', 'tool-layers', 'tool-data', 'tool-legend'].every((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left >= br.left - 1 && r.right <= br.right + 1;
      });
    })()`;
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: runToolbarExpr,
      timeoutMs: 15_000,
    });
    await takeShot('run-output', 'AXIS Run output channel with real run lines', {
      waitPage:
        "(() => { const p = document.querySelector('.part.panel'); return !!p && p.querySelectorAll('.view-line').length > 0; })()",
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: runToolbarExpr,
    });
    await closePanel();

    // ── 5. drawings: saved trendline on a clean SMA chart ──
    await resetUi();
    writeSmaChart();
    const smaDraw = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaDraw, 'sma');
    await waitChartPainted();
    const drawingMenuOpen =
      "(() => { const m = document.getElementById('chart-drawing-tools'); return !!m && (m.classList.contains('is-open') || m.matches(':popover-open')); })()";
    const trendlineArmed =
      "document.getElementById('chart-shell')?.getAttribute('data-axis-tool') === 'trendline'";
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr:
        "(() => { const el = document.getElementById('chart-loading'); return !el || el.hidden ? true : undefined; })()",
      timeoutMs: 30_000,
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#tool-drawing-menu' } });
    await ask({ waitFrameMarker: CHART_MARKER, waitFrameExpr: drawingMenuOpen });
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-drawing-tools [data-tool="trendline"]' } });
    await ask({ waitFrameMarker: CHART_MARKER, waitFrameExpr: trendlineArmed });
    await ask({ canvasClick: { marker: CHART_MARKER, x: 0.28, y: 0.34 }, settleMs: 150 });
    const draftAfterFirst = await ask({
      readFrame: {
        marker: CHART_MARKER,
        expr:
          "'overlay=' + (document.getElementById('drawing-overlay')?.childElementCount ?? -1) + ' tool=' + (document.getElementById('chart-shell')?.getAttribute('data-axis-tool') ?? 'none')",
      },
    });
    log(`after first click: ${String(draftAfterFirst)}`);
    await ask({ canvasClick: { marker: CHART_MARKER, x: 0.74, y: 0.62 } });
    const afterSecondClick = await ask({
      readFrame: {
        marker: CHART_MARKER,
        expr:
          "'overlay=' + (document.getElementById('drawing-overlay')?.childElementCount ?? -1) + ' tool=' + (document.getElementById('chart-shell')?.getAttribute('data-axis-tool') ?? 'none')",
      },
    });
    log(`after second click: ${String(afterSecondClick)}`);
    await sleep(250);
    const menuAfterPick = await ask({
      readFrame: {
        marker: CHART_MARKER,
        expr: drawingMenuOpen,
      },
    });
    log(`draw menu open after tool pick: ${String(menuAfterPick)}`);
    const chartTabDirty = await waitFor(
      'chart tab dirty after drawing commit',
      () => {
        for (const group of vscode.window.tabGroups.all) {
          for (const tab of group.tabs) {
            const input = tab.input as { viewType?: string } | undefined;
            if (input?.viewType === CHART_VIEW_TYPE) {
              return tab.isDirty ? true : undefined;
            }
          }
        }
        return undefined;
      },
      10_000,
    ).catch(() => false);
    log(`chart tab dirty after drawing commit: ${String(chartTabDirty)}`);
    await executeCommand('workbench.action.files.save');
    await sleep(400);
    await executeCommand('workbench.action.files.saveAll');
    await sleep(500);
    const drawingCount = await waitFor(
      'trendline persisted to the chart document',
      async () => {
        try {
          const text = await vscode.workspace.fs
            .readFile(vscode.Uri.file(fixturePath('sma.axis.json')))
            .then((b) => Buffer.from(b).toString('utf8'));
          const doc = JSON.parse(text) as { drawings?: unknown[] };
          return Array.isArray(doc.drawings) && doc.drawings.length > 0 ? doc.drawings.length : undefined;
        } catch {
          return undefined;
        }
      },
      20_000,
    );
    const drawingOverlay = await ask({
      readFrame: {
        marker: CHART_MARKER,
        expr:
          "'overlay=' + (document.getElementById('drawing-overlay')?.childElementCount ?? -1) + ' tool=' + (document.getElementById('chart-shell')?.getAttribute('data-axis-tool') ?? 'none')",
      },
    });
    log(`drawing state: ${String(drawingOverlay)} drawings=${drawingCount}`);
    if (!/overlay=[1-9]/.test(String(drawingOverlay))) {
      throw new Error(`capture: drawing overlay missing: ${String(drawingOverlay)}`);
    }
    assertTabs(['sma.pine', 'sma.axis.json']);
    await takeShot('drawings', `trendline committed (${drawingCount} drawing saved)`, {
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: CHART_PAINTED,
    });

    // ── 6. pick-data: Symbol input over a clean SMA chart ──
    await resetUi();
    writeSmaChart();
    const smaPick = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaPick, 'sma');
    await waitChartPainted();
    assertTabs(['sma.pine', 'sma.axis.json']);
    await clearNotifications();
    void executeCommand('axis.pickData').catch(() => undefined);
    const pickInput = await assertQuickInput(
      'Symbol',
      `(w) => {
        const input = w.querySelector('input');
        return { value: input ? input.value : null, selection: input ? [input.selectionStart, input.selectionEnd] : null };
      }`,
    );
    if (pickInput.input !== 'BTC/USDT') {
      throw new Error(`capture: pick-data input value is ${String(pickInput.input)}`);
    }
    if (!String(pickInput.text ?? '').includes('Symbol, such as BTC/USDT (pair form)')) {
      throw new Error(`capture: pick-data prompt missing: ${String(pickInput.text ?? '').slice(0, 200)}`);
    }
    await takeShot('pick-data', 'Pick Data Symbol input with BTC/USDT', {
      waitPage:
        "(() => { const w = document.querySelector('.quick-input-widget'); return !!w && w.getBoundingClientRect().width > 0 && (w.innerText || '').includes('Symbol'); })()",
    });
    await ask({ press: 'Escape', settleMs: 200 });
    await ask({ press: 'Escape', settleMs: 300 });

    // ── 7. pick-data-bars: stop at the Bars choice step (no network) ──
    await clearNotifications();
    void executeCommand('axis.pickData').catch(() => undefined);
    await assertQuickInput('Symbol', '() => ({})');
    await ask({ press: 'Enter', settleMs: 500 });
    const tf = await assertQuickInput('Timeframe', '() => ({})');
    if (!/Timeframe/.test(String(tf.text ?? ''))) {
      throw new Error('capture: Timeframe quick pick did not open');
    }
    await ask({ type: '1h', settleMs: 350 });
    await ask({ press: 'Enter', settleMs: 500 });
    const bars = await assertQuickInput('Bars', '() => ({})');
    const rows = Array.isArray(bars.rows) ? (bars.rows as string[]).join('\n') : '';
    for (const row of ['CSV', 'Sample candles', 'Coinbase', 'Bybit']) {
      if (!rows.includes(row)) {
        throw new Error(`capture: Bars quick pick missing row ${row}: ${rows.slice(0, 300)}`);
      }
    }
    if (
      !String(bars.text ?? '').includes('CSV, Sample, Coinbase, or Bybit') &&
      !String(bars.placeholder ?? '').includes('CSV, Sample, Coinbase, or Bybit')
    ) {
      throw new Error(
        `capture: Bars quick pick placeholder missing (placeholder=${String(bars.placeholder ?? '')})`,
      );
    }
    await takeShot('pick-data-bars', 'Pick Data Bars choice step (offline, no fetch)', {
      waitPage:
        "(() => { const w = document.querySelector('.quick-input-widget'); return !!w && w.getBoundingClientRect().width > 0 && (w.innerText || '').includes('Bars'); })()",
    });
    await ask({ press: 'Escape', settleMs: 200 });
    await ask({ press: 'Escape', settleMs: 300 });

    // ── 8. choose-engine: Choose How to Run panel ──
    await resetUi();
    writeSmaChart();
    const smaStart = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await focusEditor(smaStart);
    await waitDeskReady();
    await clearNotifications();
    await executeCommand('axis.start');
    await ask({
      waitFrameMarker: START_MARKER,
      waitFrameExpr: `(() => {
        const pick = document.getElementById('start-pick');
        if (!pick || pick.hidden) return false;
        const cards = [...document.querySelectorAll('.card .title')].map((el) => (el.textContent ?? '').trim());
        const dismiss = document.querySelector('[data-dismiss]');
        return cards.includes('Hosted') && cards.includes('This computer') && cards.includes('In the editor') && !!dismiss;
      })()`,
      timeoutMs: 30_000,
    });
    if (!tabLabels().includes('Choose how to run')) {
      throw new Error(`capture: Choose how to run tab missing: [${tabLabels().join(', ')}]`);
    }
    await takeShot('choose-engine', 'Choose How to Run panel with three cards', {
      waitFrameMarker: START_MARKER,
      waitFrameExpr: `(() => {
        const pick = document.getElementById('start-pick');
        if (!pick || pick.hidden) return false;
        const cards = [...document.querySelectorAll('.card .title')].map((el) => (el.textContent ?? '').trim());
        return cards.includes('Hosted') && cards.includes('This computer') && cards.includes('In the editor');
      })()`,
    });
    await executeCommand('workbench.action.closeActiveEditor');
    await sleep(300);

    // ── 9. strategy-results: Strategy Report in the bottom panel ──
    await resetUi();
    writeStrategyChart();
    const strategyEditor = await openPine('strategy');
    log(`strategy active editor: ${vscode.window.activeTextEditor?.document.uri.fsPath ?? 'none'}`);
    const strategyRun = await executeCommand('axis.runScript');
    log(`strategy run result: ${JSON.stringify(strategyRun)}`);
    await waitChartPainted();
    await twoColumns(strategyEditor, 'strategy');
    await waitChartPainted();
    assertTabs(['strategy.pine', 'strategy.axis.json']);
    await openStrategyResultsPanel();
    await takeShot('strategy-results', 'Strategy Report in AXIS bottom panel, other views collapsed', {
      waitFrameMarker: STRATEGY_MARKER,
      waitFrameExpr: "document.querySelectorAll('table.trades tbody tr').length >= 1 ? true : undefined",
    });
    await closePanel();

    // ── 10. logs: real log lines in the AXIS bottom panel ──
    await resetUi();
    const logsEditor = await openPine('logs');
    await runScript();
    await waitChartPainted();
    await focusEditor(logsEditor);
    await ask({ waitFrameMarker: DESK_MARKER, timeoutMs: 30_000 });
    assertTabs(['logs.pine', 'logs.axis.json']);
    await openPaneAndSize(
      'axis.logs.show',
      'Logs',
      260,
      LOGS_MARKER,
      `(() => {
        const rows = [...document.querySelectorAll('ol.lines li')];
        const levels = rows.map((row) => row.querySelector('.level')?.textContent?.trim() ?? '');
        return rows.length >= 3 && levels.includes('info') && levels.includes('warn') && levels.includes('error');
      })()`,
    );
    const logsCheck = await ask({
      readFrame: {
        marker: LOGS_MARKER,
        expr: `(() => ({
          rows: document.querySelectorAll('ol.lines li').length,
          summary: document.querySelector('.summary')?.textContent?.trim() ?? '',
          levels: [...document.querySelectorAll('ol.lines li .level')].map((el) => el.textContent?.trim()),
          clear: document.querySelector('a.btn[href="command:axis.logs.clear"]') !== null,
        }))()`,
      },
    });
    log(`logs pane: ${JSON.stringify(logsCheck)}`);
    const logsRec = logsCheck as Record<string, unknown>;
    if (
      (logsRec.rows as number) < 3 ||
      logsRec.summary !== '3 log lines' ||
      logsRec.clear !== true ||
      !Array.isArray(logsRec.levels) ||
      !(logsRec.levels as string[]).includes('warn') ||
      !(logsRec.levels as string[]).includes('error')
    ) {
      throw new Error(`capture: logs pane assertions failed: ${JSON.stringify(logsCheck)}`);
    }
    await assertPanelHeight(230, 300, 'logs');
    await takeShot('logs', 'Logs pane with info/warn/error lines from a real run', {
      waitFrameMarker: LOGS_MARKER,
      waitFrameExpr: "document.querySelectorAll('ol.lines li').length >= 3 ? true : undefined",
    });
    await closePanel();

    // ── 11. glyphs: Glyphs pane in the bottom panel ──
    await resetUi();
    writeSmaChart();
    const smaGlyphs = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await focusEditor(smaGlyphs);
    await waitDeskReady();
    assertTabs(['sma.pine', 'sma.axis.json']);
    await openPaneAndSize(
      'axis.glyphs.show',
      'Glyphs',
      400,
      GLYPHS_MARKER,
      `(() => {
        const cells = document.querySelectorAll('.cell').length;
        const headings = [...document.querySelectorAll('.group-label')].map((el) => (el.textContent ?? '').trim());
        return cells >= 12 && headings.includes('Plot shapes') && headings.includes('Characters') &&
          !!document.getElementById('glyph-q') && !!document.getElementById('glyph-cat');
      })()`,
    );
    const glyphMetrics = (await ask({
      readFrame: {
        marker: GLYPHS_MARKER,
        expr: `(() => {
          const cells = [...document.querySelectorAll('[data-block="chars"] .cell')];
          const tops = [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().top)))].sort((a, b) => a - b);
          const secondTop = tops[1];
          const row = secondTop === undefined
            ? []
            : cells.filter((c) => Math.abs(Math.round(c.getBoundingClientRect().top) - secondTop) <= 1);
          const maxBottom = row.reduce((m, c) => Math.max(m, c.getBoundingClientRect().bottom), 0);
          return { innerH: window.innerHeight, maxBottom, rowCells: row.length, rows: tops.length };
        })()`,
      },
    })) as { innerH?: number; maxBottom?: number; rowCells?: number; rows?: number };
    const glyphOverflow = (glyphMetrics.maxBottom ?? 0) - (glyphMetrics.innerH ?? 0);
    if (glyphOverflow > 0) {
      const glyphPanelH = await readPanelHeight();
      const target = Math.min(600, Math.round(glyphPanelH + glyphOverflow + 14));
      log(`glyphs panel raising ${glyphPanelH}px -> ${target}px (2nd Characters row bottom ${glyphMetrics.maxBottom}px, viewport ${glyphMetrics.innerH}px)`);
      await ask({ setPanelHeight: target });
    }
    const glyphRowsExpr = `(() => {
      const cells = [...document.querySelectorAll('[data-block="chars"] .cell')];
      const tops = [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().top)))].sort((a, b) => a - b);
      if (tops.length < 2) return false;
      const row = cells.filter((c) => Math.abs(Math.round(c.getBoundingClientRect().top) - tops[1]) <= 1);
      return row.length > 0 && row.every((c) => {
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom <= window.innerHeight + 1;
      });
    })()`;
    await ask({ waitFrameMarker: GLYPHS_MARKER, waitFrameExpr: glyphRowsExpr, timeoutMs: 15_000 });
    const glyphsCheck = await ask({
      readFrame: {
        marker: GLYPHS_MARKER,
        expr: `(() => ({
          cells: document.querySelectorAll('.cell').length,
          q: !!document.getElementById('glyph-q'),
          cat: !!document.getElementById('glyph-cat'),
          headings: [...document.querySelectorAll('.group-label')].map((el) => (el.textContent ?? '').trim()),
          rows: ${glyphRowsExpr},
        }))()`,
      },
    });
    log(`glyphs pane: ${JSON.stringify(glyphsCheck)}`);
    const glyphsRec = glyphsCheck as Record<string, unknown>;
    if (
      (glyphsRec.cells as number) < 12 ||
      glyphsRec.q !== true ||
      glyphsRec.cat !== true ||
      glyphsRec.rows !== true
    ) {
      throw new Error(`capture: glyphs pane assertions failed: ${JSON.stringify(glyphsCheck)}`);
    }
    await assertPanelHeight(340, 620, 'glyphs');
    await takeShot('glyphs', 'Glyphs pane with Plot shapes and Characters', {
      waitFrameMarker: GLYPHS_MARKER,
      waitFrameExpr: "document.querySelectorAll('.cell').length >= 12 ? true : undefined",
    });
    await closePanel();

    // ── 12. colors: Colors pane in the bottom panel ──
    await clearNotifications();
    await executeCommand('axis.colors.show');
    await ask({
      waitPage:
        "(() => { const p = document.querySelector('.part.panel'); return !!p && p.getBoundingClientRect().height > 100; })()",
      setPanelHeight: 520,
      panelView: 'Colors',
    });
    await ask({ waitFrameMarker: COLORS_MARKER, timeoutMs: 30_000 });
    await activateChartTab('sma');
    await sleep(250);
    await focusEditor(smaGlyphs);
    await sleep(600);
    log(
      `colors active editor: ${vscode.window.activeTextEditor?.document.uri.fsPath ?? 'none'} (${vscode.window.activeTextEditor?.document.languageId ?? ''})`,
    );
    const colorsInitial = await ask({
      readFrame: {
        marker: COLORS_MARKER,
        expr:
          "({ text: document.body.innerText.slice(0, 900), chips: document.querySelectorAll('#color-chips .chip').length, summary: document.getElementById('color-summary')?.textContent?.trim() ?? '', replace: document.getElementById('color-replace')?.textContent?.trim() ?? '', jump: document.getElementById('color-jump')?.textContent?.trim() ?? '', copy: document.getElementById('color-copy')?.textContent?.trim() ?? '' })",
      },
    });
    log(`colors pane initial: ${JSON.stringify(colorsInitial)}`);
    await ask({
      waitFrameMarker: COLORS_MARKER,
      waitFrameExpr: `(() => {
        const chips = document.querySelectorAll('#color-chips .chip').length;
        const summary = document.getElementById('color-summary')?.textContent?.trim() ?? '';
        const replace = document.getElementById('color-replace')?.textContent?.trim() ?? '';
        const jump = document.getElementById('color-jump')?.textContent?.trim() ?? '';
        return chips >= 1 && summary === '1 unique · 1 hit' && /Replace L6/.test(replace) &&
          /Jump L6/.test(jump) && !!document.getElementById('color-copy');
      })()`,
      timeoutMs: 15_000,
    });
    const colorsMetrics = (await ask({
      readFrame: {
        marker: COLORS_MARKER,
        expr: `(() => {
          const rows = [...document.querySelectorAll('#color-formats .format-row')];
          const maxBottom = rows.reduce((m, row) => Math.max(m, row.getBoundingClientRect().bottom), 0);
          return {
            scrollH: document.documentElement.scrollHeight,
            innerH: window.innerHeight,
            rows: rows.length,
            visibleRows: rows.filter((row) => !row.hidden).length,
            maxBottom,
          };
        })()`,
      },
    })) as {
      scrollH?: number;
      innerH?: number;
      rows?: number;
      visibleRows?: number;
      maxBottom?: number;
    };
    log(`colors metrics at 520px: ${JSON.stringify(colorsMetrics)}`);
    const colorsOverflow = Math.max(
      (colorsMetrics.scrollH ?? 0) - (colorsMetrics.innerH ?? 0),
      (colorsMetrics.maxBottom ?? 0) - (colorsMetrics.innerH ?? 0),
    );
    if (colorsOverflow > 0) {
      const colorsPanelH = await readPanelHeight();
      const target = Math.min(860, Math.round(colorsPanelH + colorsOverflow + 16));
      log(`colors panel raising ${colorsPanelH}px -> ${target}px (overflow ${colorsOverflow}px)`);
      await ask({ setPanelHeight: target });
    }
    const formatsVisibleExpr = `(() => {
      const all = [...document.querySelectorAll('#color-formats .format-row')];
      const rows = all.filter((row) => !row.hidden);
      if (all.length < 7 || rows.length < 6) return false;
      return rows.every((row) => {
        const r = row.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1;
      });
    })()`;
    await ask({
      waitFrameMarker: COLORS_MARKER,
      waitFrameExpr: formatsVisibleExpr,
      timeoutMs: 15_000,
    });
    const colorsCheck = await ask({
      readFrame: {
        marker: COLORS_MARKER,
        expr: `(() => ({
          chips: document.querySelectorAll('#color-chips .chip').length,
          summary: document.getElementById('color-summary')?.textContent?.trim() ?? '',
          replace: document.getElementById('color-replace')?.textContent?.trim() ?? '',
          copy: document.getElementById('color-copy')?.textContent?.trim() ?? '',
          jump: document.getElementById('color-jump')?.textContent?.trim() ?? '',
          headings: [...document.querySelectorAll('.colors-pane h2')].map((el) => (el.textContent ?? '').trim()),
          formats: document.querySelectorAll('#color-formats .format-row').length,
          formatsVisible: ${formatsVisibleExpr},
        }))()`,
      },
    });
    log(`colors pane: ${JSON.stringify(colorsCheck)}`);
    const colorsRec = colorsCheck as Record<string, unknown>;
    if (
      (colorsRec.chips as number) < 1 ||
      colorsRec.summary !== '1 unique · 1 hit' ||
      !/Replace L6/.test(String(colorsRec.replace)) ||
      !/Jump L6/.test(String(colorsRec.jump)) ||
      colorsRec.copy !== 'Copy' ||
      (colorsRec.formats as number) < 7 ||
      colorsRec.formatsVisible !== true
    ) {
      throw new Error(`capture: colors pane assertions failed: ${JSON.stringify(colorsCheck)}`);
    }
    await assertPanelHeight(480, 880, 'colors');
    await takeShot('colors', 'Colors pane with #939FFF chip, Working color and Formats', {
      waitFrameMarker: COLORS_MARKER,
      waitFrameExpr: "document.querySelectorAll('#color-chips .chip').length >= 1 ? true : undefined",
    });
    await closePanel();

    // ── 13. axis-desk: clean SMA chart + collapsed Flow lanes ──
    await resetUi();
    writeSmaChart();
    const smaDesk = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await focusEditor(smaDesk);
    await waitDeskReady();
    // Axis desk shot: chart active in the single editor group (script tab behind),
    // distinct from chart-beside-script's two-column layout.
    await activateChartTab('sma');
    await waitChartPainted();
    await waitDeskReady();
    assertTabs(['sma.pine', 'sma.axis.json']);
    await ask({
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: DESK_FLOW_COLLAPSED,
      timeoutMs: 15_000,
    });
    const deskCheck = await ask({
      readFrame: {
        marker: DESK_MARKER,
        expr: `(() => {
          const details = [...document.querySelectorAll('.flow__disclose')].map((d) => d.open);
          const labels = [...document.querySelectorAll('.btn__label')].map((el) => (el.textContent ?? '').trim());
          const summaries = [...document.querySelectorAll('.flow__summary-value')].map((el) => (el.textContent ?? '').trim());
          return { details, labels: labels.length, summaries, text: document.body.innerText };
        })()`,
      },
    });
    log(`axis-desk check: ${JSON.stringify({ ...(deskCheck as object), text: undefined })}`);
    const deskRec = deskCheck as { details?: boolean[]; labels?: number; summaries?: string[] };
    if (!deskRec || (deskRec.details ?? []).some(Boolean) || (deskRec.labels ?? 0) < 15) {
      throw new Error(`capture: axis-desk assertions failed: ${JSON.stringify(deskRec)}`);
    }
    if (!(deskRec.summaries ?? []).includes('Sample') || !(deskRec.summaries ?? []).includes('Pyodide')) {
      throw new Error(`capture: axis-desk summaries unexpected: ${JSON.stringify(deskRec.summaries)}`);
    }
    await takeShot('axis-desk', 'AXIS desk with collapsed Flow lanes and painted chart', {
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: DESK_FLOW_COLLAPSED,
    });

    // ── 14. axis-desk-flow: both Flow lanes expanded ──
    await ask({
      click: { marker: DESK_MARKER, selector: '.flow__disclose[data-disclose="data"] .flow__summary' },
      settleMs: 250,
    });
    await ask({
      click: { marker: DESK_MARKER, selector: '.flow__disclose[data-disclose="engine"] .flow__summary' },
      settleMs: 250,
    });
    const flowExpr = `(() => {
      const details = [...document.querySelectorAll('.flow__disclose')];
      if (details.length !== 2 || details.some((d) => !d.open)) return false;
      const dataNodes = document.querySelectorAll('.flow__node[data-source]').length;
      const engineNodes = document.querySelectorAll('.flow__node[data-engine]').length;
      const currentData = document.querySelectorAll('.flow__node[data-source][aria-current="true"]').length;
      const currentEngine = document.querySelectorAll('.flow__node[data-engine][aria-current="true"]').length;
      const bridge = document.querySelector('.flow__share-label')?.textContent?.trim() ?? '';
      return dataNodes === 4 && engineNodes === 5 && currentData === 1 && currentEngine === 1 &&
        bridge === 'Sample feeds every engine';
    })()`;
    await ask({ waitFrameMarker: DESK_MARKER, waitFrameExpr: flowExpr, timeoutMs: 15_000 });
    await takeShot('axis-desk-flow', 'AXIS desk Flow lanes expanded: 4 data nodes, 5 engine nodes', {
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: flowExpr,
    });

    // ── 15. bar-debug: debug toolbar, Variables tree, chart debug cursor ──
    await resetUi();
    writeSmaChart();
    const smaDebug = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaDebug, 'sma');
    await waitChartPainted();
    await focusEditor(smaDebug);
    await executeCommand('workbench.view.debug');
    await sleep(500);
    await executeCommand('axis.debug.start');
    await waitFor(
      'debug session started',
      () => (vscode.debug.activeDebugSession ? true : undefined),
      30_000,
    );
    const sessionType = vscode.debug.activeDebugSession?.type ?? '';
    log(`debug session type: ${sessionType}`);
    if (sessionType !== 'axis-bar') {
      throw new Error(`capture: debug session type is ${sessionType}, expected axis-bar`);
    }
    await ask({
      waitPage: "document.querySelector('.debug-toolbar') !== null",
      expandDebugScopes: true,
      settleMs: 500,
    });
    await ask({ expandDebugScopes: true, settleMs: 400 });
    const debugTree = String(
      (await ask({
        readPage: "document.querySelector('.part.sidebar')?.innerText ?? ''",
      })) ?? '',
    );
    log(`debug sidebar text: ${JSON.stringify(debugTree.slice(0, 600))}`);
    for (const needle of ['Bar', 'Series', 'bar_index', 'close']) {
      if (!debugTree.includes(needle)) {
        throw new Error(`capture: debug Variables tree missing ${needle}: ${debugTree.slice(0, 400)}`);
      }
    }
    const seriesIndex = debugTree.indexOf('Series');
    if (seriesIndex < 0 || !debugTree.slice(seriesIndex + 'Series'.length).includes('=')) {
      throw new Error(`capture: debug Series scope has no values: ${debugTree.slice(0, 600)}`);
    }
    const debugChartExpr = `(() => {
      const debug = document.getElementById('chart-debug');
      const readout = document.getElementById('chart-debug-readout');
      const cursor = document.getElementById('chart-debug-cursor');
      const readoutText = (readout?.textContent ?? '').trim();
      const cursorVisible = cursor ? !cursor.hidden && cursor.getBoundingClientRect().width > 0 : false;
      return !!debug && !debug.hidden && /^Bar \\d+ of \\d+$/.test(readoutText) && cursorVisible;
    })()`;
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: debugChartExpr,
      timeoutMs: 30_000,
    });
    await waitChartPainted();
    await takeShot('bar-debug', 'axis-bar session parked on Bar 1 with Variables and chart cursor', {
      waitPage: "document.querySelector('.debug-toolbar') !== null",
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: debugChartExpr,
    });
    await stopDebugSession('after bar-debug');
    await closePanel();
    await executeCommand('workbench.view.extension.axis');
    await sleep(300);

    // ── 16. profiler: local engine per-line profile chips (or deferred) ──
    if (localEngine.available) {
      await resetUi();
      writeSmaChart();
      const smaProfiler = await openPine('sma');
      const localCfg = vscode.workspace.getConfiguration('axis.engine');
      await localCfg.update('mode', 'local', vscode.ConfigurationTarget.Global);
      await localCfg.update('local.command', localEngine.python ?? 'python3', vscode.ConfigurationTarget.Global);
      await localCfg.update('local.args', ['-m', 'backend.app'], vscode.ConfigurationTarget.Global);
      await localCfg.update('local.cwd', localEngine.cwd ?? '', vscode.ConfigurationTarget.Global);
      await localCfg.update('local.allowDownload', false, vscode.ConfigurationTarget.Global);
      await ask({
        waitFrameMarker: DESK_MARKER,
        waitFrameExpr: "(document.querySelector('.engine')?.textContent ?? '').includes('Local') ? true : undefined",
        timeoutMs: 20_000,
      });
      await clearNotifications();
      await profilerCfg.update('enabled', false, vscode.ConfigurationTarget.Global);
      await executeCommand('axis.profiler.toggle');
      await sleep(600);
      await clearNotifications();
      await focusEditor(smaProfiler);
      await ask({
        waitPage: "document.querySelector('.view-lines .view-line') !== null",
      });
      const profilerDomExpr = `(() => {
        const lines = [...document.querySelectorAll('.view-lines .view-line')];
        const found = [];
        for (const root of document.querySelectorAll('.view-lines, .view-overlays')) {
          for (const el of [root, ...root.querySelectorAll('*')]) {
            for (const pseudo of ['::before', '::after']) {
              let content = '';
              try { content = getComputedStyle(el, pseudo).content || ''; } catch {}
              if (/\\d+(\\.\\d+)?%/.test(content)) {
                found.push({ el, pseudo, content, cls: String(el.className || ''), tag: el.tagName });
              }
            }
            if (/\\d+(\\.\\d+)?%/.test(el.textContent || '') && el.children.length === 0) {
              found.push({ el, pseudo: 'text', content: (el.textContent || '').slice(0, 30), cls: String(el.className || ''), tag: el.tagName });
            }
          }
        }
        const lineKeys = new Set(found.map((item) => item.el.closest('.view-line') || item.el));
        const hot = [...document.querySelectorAll('.monaco-editor *')].some((el) => {
          const bg = getComputedStyle(el).backgroundColor;
          return bg === 'rgba(255, 180, 84, 0.07)';
        });
        return {
          chipLines: lineKeys.size,
          hot,
          chips: found.slice(0, 8).map((item) => ({ pseudo: item.pseudo, content: item.content, cls: item.cls.slice(0, 80), tag: item.tag })),
          lineTexts: lines.map((line) => (line.textContent ?? '').slice(0, 60)),
          lineHtml: lines.slice(0, 4).map((line) => line.outerHTML.slice(0, 300)),
        };
      })()`;
      await waitFor(
        'profiler line decorations',
        async () => {
          const value = (await ask({ readPage: profilerDomExpr })) as {
            chipLines?: number;
            hot?: boolean;
          };
          return value && (value.chipLines ?? 0) >= 2 ? value : undefined;
        },
        60_000,
      ).catch(() => log('warn: profiler decorations not detected before shot'));
      const profilerState = (await ask({ readPage: profilerDomExpr })) as {
        chipLines?: number;
        hot?: boolean;
        lineTexts?: string[];
        editorText?: string;
      };
      log(`profiler DOM state: ${JSON.stringify(profilerState)}`);
      if ((profilerState.chipLines ?? 0) < 2) {
        throw new Error(`capture: profiler chips missing: ${JSON.stringify(profilerState)}`);
      }
      await ask({
        waitFrameMarker: DESK_MARKER,
        waitFrameExpr: "(document.querySelector('.engine')?.textContent ?? '').includes('Local') ? true : undefined",
      });
      // Verify real local run output contains engine=local, then close Output.
      await executeCommand('axis.showRunOutput');
      await ask({
        waitPage:
          "(() => { const p = document.querySelector('.part.panel'); if (!p || p.getBoundingClientRect().height <= 80) return false; const t = (p.innerText || '').replace(/\\u00a0/g, ' '); return /engine=local/.test(t) && /run ok/.test(t); })()",
        timeoutMs: 30_000,
      });
      const profilerOutput = String(
        (await ask({
          readPage: "document.getElementById('workbench.parts.panel')?.innerText ?? ''",
        })) ?? '',
      ).replace(/\u00a0/g, ' ');
      log(`profiler run output: ${JSON.stringify(profilerOutput.slice(0, 700))}`);
      if (!/engine=local/.test(profilerOutput)) {
        throw new Error(`capture: profiler run output lacks engine=local: ${profilerOutput.slice(0, 300)}`);
      }
      await closePanel();
      await focusEditor(smaProfiler);
      await sleep(400);
      const profilerEnabled = vscode.workspace.getConfiguration('axis.profiler').get<boolean>('enabled');
      if (profilerEnabled !== true) {
        throw new Error('capture: axis.profiler.enabled is not true');
      }
      await takeShot('profiler', 'per-line profiler chips from real local engine run', {
        waitPage: "document.querySelector('.view-lines .view-line') !== null",
      });
      await ensureProfilerOff('after profiler');
      await executeCommand('axis.engine.stop');
      await localCfg.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
      await profilerCfg.update('enabled', false, vscode.ConfigurationTarget.Global);
      await sleep(400);
    } else {
      log(`profiler.png deferred: ${localEngine.reason ?? 'local engine unavailable'}`);
    }

    // ── 17. post-preview: .post source + rendered preview ──
    await resetUi();
    const postEditor = await openTextFile(
      path.join(REPO_ROOT, 'src', 'preview', 'fixtures', 'quote-pine.tvpost'),
    );
    await sleep(400);
    await clearNotifications();
    await executeCommand('axis.post.openPreview');
    await waitFor(
      'preview tab open',
      () => (tabLabels().some((label) => label.startsWith('Preview ')) ? true : undefined),
      15_000,
    );
    await moveActiveToRightGroup();
    await ask({
      waitFrameMarker: PREVIEW_MARKER,
      waitFrameExpr: `(() => {
        const quote = document.querySelector('blockquote') !== null;
        const pre = document.querySelector('pre, code') !== null;
        return quote && pre;
      })()`,
      timeoutMs: 30_000,
    });
    const postTabs = tabLabels();
    log(`post tabs: [${postTabs.join(', ')}]`);
    if (
      !postTabs.includes('quote-pine.tvpost') ||
      !postTabs.includes('Preview quote-pine.tvpost')
    ) {
      throw new Error(`capture: post-preview tabs unexpected: [${postTabs.join(', ')}]`);
    }
    if (vscode.window.tabGroups.all.length < 2) {
      throw new Error('capture: post-preview is not in two editor groups');
    }
    await takeShot('post-preview', '.post source left, rendered preview right', {
      waitFrameMarker: PREVIEW_MARKER,
      waitFrameExpr: "document.querySelector('blockquote') !== null && document.querySelector('pre, code') !== null ? true : undefined",
    });

    // ── 18. statusbar: HOOX status item + AXIS menu QuickPick ──
    await resetUi();
    writeSmaChart();
    const smaStatus = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaStatus, 'sma');
    await waitChartPainted();
    await waitDeskReady();
    assertTabs(['sma.pine', 'sma.axis.json']);
    const statusItem = (await ask({
      readPage: `(() => {
        const bar = document.querySelector('.part.statusbar');
        const items = [...document.querySelectorAll('.part.statusbar .statusbar-item')];
        const item = items.find((el) => (el.innerText || '').includes('BTC/USDT · 1m'));
        return {
          found: !!item,
          text: item ? item.innerText.trim() : '',
          html: item ? item.outerHTML.slice(0, 400) : '',
          aria: item ? item.getAttribute('aria-label') : null,
        };
      })()`,
    })) as Record<string, unknown>;
    log(`statusbar item: ${JSON.stringify(statusItem)}`);
    if (statusItem.found !== true) {
      throw new Error(`capture: statusbar item missing BTC/USDT · 1m: ${JSON.stringify(statusItem)}`);
    }
    await clearNotifications();
    void executeCommand('axis.statusbar.showPopup').catch(() => undefined);
    const popup = await assertQuickInput('AXIS IDE', '() => ({})');
    const popupRows = Array.isArray(popup.rows) ? (popup.rows as string[]) : [];
    log(`statusbar popup rows (${popupRows.length}): ${JSON.stringify(popupRows)}`);
    if (popupRows.length < 10) {
      throw new Error(`capture: AXIS IDE popup has only ${popupRows.length} rows`);
    }
    for (const label of ['Logs', 'Colors', 'Glyphs', 'Strategy Results']) {
      if (!popupRows.some((row) => row.includes(label))) {
        throw new Error(`capture: AXIS IDE popup missing ${label}`);
      }
    }
    await takeShot('statusbar', 'AXIS status bar item + AXIS IDE menu QuickPick', {
      waitPage:
        "(() => { const w = document.querySelector('.quick-input-widget'); return !!w && w.getBoundingClientRect().width > 0 && (w.innerText || '').includes('AXIS IDE'); })()",
    });
    await ask({ press: 'Escape', settleMs: 200 });
    await ask({ press: 'Escape', settleMs: 300 });

    // ── optional: theme-light ──
    await resetUi();
    writeSmaChart();
    const smaLight = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await focusEditor(smaLight);
    await waitDeskReady();
    await applyTheme('HOOX AXIS Light', THEME_CLASS_LIGHT, '#fbfbfe');
    await clearTokenCustomizations();
    await waitForTokenRulesCleared();
    await sleep(500);
    assertTabs(['sma.pine', 'sma.axis.json']);
    await takeShot('theme-light', 'HOOX AXIS Light theme with Pine tokens', {
      waitPage: "document.querySelector('.view-lines .view-line') !== null",
    });
    await applyTheme('HOOX AXIS', THEME_CLASS_DARK, '#030304');
    await clearTokenCustomizations();
    await waitForTokenRulesCleared();
    await sleep(400);

    // ── optional: chart-draw-tools ──
    await resetUi();
    writeSmaChart();
    const smaTools = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaTools, 'sma');
    await waitChartPainted();
    const toolsOpen =
      "(() => { const m = document.getElementById('chart-drawing-tools'); return !!m && (m.classList.contains('is-open') || m.matches(':popover-open')) ? true : undefined; })()";
    await ask({ click: { marker: CHART_MARKER, selector: '#tool-drawing-menu' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: `(() => {
        const m = document.getElementById('chart-drawing-tools');
        if (!m || !(m.classList.contains('is-open') || m.matches(':popover-open'))) return false;
        return m.querySelectorAll('[data-tool]').length >= 8;
      })()`,
    });
    await takeShot('chart-draw-tools', 'drawing tools popover open with 8 tools', {
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: toolsOpen,
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#tool-drawing-menu' } });
    await ask({ press: 'Escape', settleMs: 200 });

    // ── optional: chart-data-window ──
    await resetUi();
    writeSmaChart();
    const smaData = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaData, 'sma');
    await waitChartPainted();
    await ask({ click: { marker: CHART_MARKER, selector: '#tool-data' } });
    const dataWindowExpr = `(() => {
      const win = document.getElementById('chart-data-window');
      if (!win || win.hidden) return false;
      const legend = document.getElementById('chart-legend');
      return !!legend && !legend.hidden;
    })()`;
    await ask({ waitFrameMarker: CHART_MARKER, waitFrameExpr: dataWindowExpr });
    await takeShot('chart-data-window', 'chart data window open with legend visible', {
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: dataWindowExpr,
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#tool-data' } });

    // ── hero.gif: real recording of a Pyodide run + Inputs Length change ──
    await resetUi();
    writeSmaChart();
    const smaHero = await openPine('sma');
    await runScript();
    await waitChartPainted();
    await twoColumns(smaHero, 'sma');
    await waitChartPainted();
    await focusEditor(smaHero);
    await waitDeskReady();
    await ask({
      waitFrameMarker: DESK_MARKER,
      waitFrameExpr: DESK_FLOW_COLLAPSED,
      timeoutMs: 15_000,
    });
    await clearNotifications();
    await ask({ recordStart: { intervalMs: 125 } });
    await sleep(300);
    await runScript();
    await sleep(300);
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-toggle-inputs' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === true ? true : undefined",
    });
    await ask({
      fillFrame: {
        marker: CHART_MARKER,
        selector: '#chart-inputs-fields [data-input-title="Length"]',
        value: '20',
      },
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-inputs-apply' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === false ? true : undefined",
      timeoutMs: 30_000,
    });
    await sleep(350);
    await waitChartPainted();
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-toggle-inputs' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === true ? true : undefined",
    });
    await ask({
      fillFrame: {
        marker: CHART_MARKER,
        selector: '#chart-inputs-fields [data-input-title="Length"]',
        value: '14',
      },
    });
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-inputs-apply' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === false ? true : undefined",
      timeoutMs: 30_000,
    });
    await sleep(350);
    await waitChartPainted();
    await focusEditor(smaHero);
    await sleep(250);
    const heroFrames = await ask({ recordStop: true }, 60_000);
    log(`hero recording captured ${String(heroFrames)} frames`);

    await ask({ finish: true });
    log('capture finished');
  } finally {
    await engineCfg.update('mode', previousMode, vscode.ConfigurationTarget.Global);
    await engineCfg.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    await profilerCfg.update('enabled', previousProfiler, vscode.ConfigurationTarget.Global);
    await pyneCfg.update('syntaxHighlighting', previousSyntax, vscode.ConfigurationTarget.Global);
    if (previousTheme) {
      await vscode.workspace
        .getConfiguration('workbench')
        .update('colorTheme', previousTheme, vscode.ConfigurationTarget.Global)
        .then(undefined, () => undefined);
    }
  }
}
