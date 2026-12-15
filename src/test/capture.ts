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
 * README screenshot capture suite (vscode side). Not a mocha file — it is
 * loaded directly as the `extensionTestsPath` by `bun run screenshots` and
 * never runs in the regular Electron suite.
 *
 * This side drives UI state with the `vscode` API only. CDP (window
 * screenshots, webview clicks, DOM waits) lives in the runner process
 * (`captureScreenshots.ts`), because playwright-core cannot load inside the
 * extension host. The two processes talk through a small command file:
 * the suite writes `{ id, …command }`, the runner acks `{ ack, ok, value }`.
 *
 * All runs go through the offline Pyodide engine (vendored Wasm + trusted
 * wheel) with Sample candles, so captures never touch the network.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { RUN_NO_PINE_MESSAGE } from '../constants';

const CHART_VIEW_TYPE = 'axis.chart';
const PROTOCOL_FILE = path.resolve(__dirname, '../../.vscode-test/capture.json');

/** A workbench-page expression evaluated by the runner. */
type CaptureCommand = {
  id: number;
  /** Wait for a workbench-page expression before continuing. */
  waitPage?: string;
  /** Wait for a webview frame marker expression before continuing. */
  waitFrameMarker?: string;
  /** Wait for an expression inside the frame matched by `waitFrameMarker`. */
  waitFrameExpr?: string;
  /** Evaluate an expression in the first frame matching `marker`; the result comes back in the ack. */
  readFrame?: { marker: string; expr: string };
  /** Evaluate a workbench-page expression; the result comes back in the ack. */
  readPage?: string;
  /** Click a selector inside the frame matched by `marker`. */
  click?: { marker: string; selector: string };
  /** Click the first canvas of the frame matched by `marker` at a fractional position. */
  canvasClick?: { marker: string; x: number; y: number };
  /** Press a key on the workbench page (e.g. `Escape`). */
  press?: string;
  /** Take a page screenshot into media/screenshots/<shot>.png. */
  shot?: string;
  /** Extra settle time before the command completes (ms). */
  settleMs?: number;
  /** Per-command timeout (ms, default 30s). */
  timeoutMs?: number;
  /** Runner-side human-readable diagnostics to print with the shot summary. */
  note?: string;
  /** Finish the capture; the runner prints its summary. */
  finish?: boolean;
};

type CaptureAck =
  | { ack: number; ok: true; value?: unknown }
  | { ack: number; ok: false; error: string };

function log(message: string): void {
  console.log(`[axis-ide capture] ${message}`);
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

async function waitFor<T>(label: string, probe: () => T | undefined | Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) {
      throw new Error(`capture: timed out after ${timeoutMs}ms waiting for ${label}`);
    }
    await sleep(200);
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

/** Reveal the open chart tab for `labelPart` and return its document URI. */
async function activateChartTab(labelPart: string): Promise<vscode.Uri> {
  const uri = chartTabUri(labelPart);
  if (!uri) throw new Error(`capture: no chart tab labeled ${labelPart}`);
  // `tabGroups.activate` is not in the stable API; `vscode.openWith` reveals
  // the already-open custom editor tab for this URI.
  await executeCommand('vscode.openWith', uri, CHART_VIEW_TYPE);
  return uri;
}

async function openPine(rel: string): Promise<vscode.TextEditor> {
  const uri = vscode.Uri.file(path.resolve(__dirname, '../../examples', rel));
  const doc = await vscode.workspace.openTextDocument(uri);
  return vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
}

/** Run the active script; the command resolves when the run finishes. */
async function runScript(): Promise<void> {
  const result = await executeCommand('axis.runScript');
  if (result === RUN_NO_PINE_MESSAGE) {
    throw new Error('capture: runScript returned the no-Pine message');
  }
}

const DESK_MARKER = "document.querySelectorAll('.flow__disclose').length === 2";
const CHART_MARKER = "document.getElementById('chart-toolbar') !== null";

export async function run(): Promise<void> {
  const config = vscode.workspace.getConfiguration('axis.engine');
  const previousMode = config.get<string>('mode');
  const previousAllowPyodide = config.get<boolean>('allowPyodide');
  const previousProfiler = vscode.workspace
    .getConfiguration('axis.profiler')
    .get<boolean>('enabled');

  try {
    // Offline, deterministic engine: Pyodide Wasm + trusted wheel, Sample bars.
    await config.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', true, vscode.ConfigurationTarget.Global);
    await vscode.workspace
      .getConfiguration('axis.profiler')
      .update('enabled', false, vscode.ConfigurationTarget.Global);

    // NOTE: no `updateWorkspaceFolders` here. Joining a folder to the empty
    // dev-host window is an empty→folder workspace transition, and VS Code
    // reloads the window for it — killing the test run. Everything the shots
    // need (HOOX AXIS theme, font 15, minimap off, pine associations, Sample
    // bars) lives in the user-settings profile the runner writes, and the
    // example scripts open by absolute path.
    log(
      `workspace: name=${vscode.workspace.name ?? 'none'} folders=${(vscode.workspace.workspaceFolders ?? [])
        .map((f) => f.name)
        .join(', ')}`,
    );

    // Wait for the runner's CDP connection before touching the window.
    await waitFor('runner ready', () => (readProtocol().ready === true ? true : undefined), 60_000);

    // ── theme-pine: the script in HOOX AXIS colors ──
    const smaEditor = await openPine('sma.pine');
    // Without a folder there is no workspaceContains activation — opening the
    // AXIS view (onView:axis.desk) is what activates the extension here.
    await executeCommand('workbench.view.extension.axis');
    await waitFor(
      'AXIS IDE extension active',
      () => {
        const ext = vscode.extensions.getExtension('hoox-sh.axis-ide');
        return ext?.isActive ? true : undefined;
      },
      30_000,
    );
    // A unique tab only this window can show: the kept user-data may restore a
    // stale second window that also has pine editors, and the runner must not
    // bind to it. The anchor tab is closed before the first screenshot.
    const anchorPath = path.resolve(__dirname, '../../.vscode-test/axis-capture-anchor.pine');
    fs.mkdirSync(path.dirname(anchorPath), { recursive: true });
    fs.writeFileSync(anchorPath, '//@version=6\n// capture window anchor\n');
    const anchorDoc = await vscode.workspace.openTextDocument(vscode.Uri.file(anchorPath));
    await vscode.window.showTextDocument(anchorDoc, {
      viewColumn: vscode.ViewColumn.One,
    });
    await executeCommand('workbench.view.extension.axis');
    // Command 1 binds the runner to this window (the anchor tab) and waits
    // for the desk; no shot yet — the anchor is still open.
    await ask({ waitFrameMarker: DESK_MARKER, timeoutMs: 90_000 });
    await vscode.window.showTextDocument(anchorDoc, { viewColumn: vscode.ViewColumn.One });
    await executeCommand('workbench.action.closeActiveEditor');
    await ask(
      {
        waitPage: "document.querySelector('.view-lines .view-line') !== null",
        shot: 'theme-pine',
        note: `editor ${smaEditor.document.uri.fsPath.endsWith('sma.pine')}, HOOX AXIS tokens`,
        settleMs: 300,
      },
      90_000,
    );

    // ── chart-beside-script: run SMA, chart tab paints beside the script ──
    await runScript();
    const engineSummary = String(
      (await ask({
        waitFrameMarker: CHART_MARKER,
        waitFrameExpr:
          "Array.from(document.querySelectorAll('canvas')).some((c) => c.width > 0) ? true : undefined",
        readFrame: {
          marker: DESK_MARKER,
          expr:
            "document.querySelector('details[data-disclose=\"engine\"] .flow__summary-value')?.textContent ?? ''",
        },
        shot: 'chart-beside-script',
        note: 'chart tab in the script group, canvas painted',
        timeoutMs: 120_000,
      })) ?? '',
    ).trim();
    log(`desk engine summary: ${engineSummary}`);

    // ── plots-and-inputs: the Inputs dialog with Length and Source ──
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-toggle-inputs' } });
    const inputRows = Number(
      (await ask({
        waitFrameMarker: CHART_MARKER,
        waitFrameExpr: "document.getElementById('chart-inputs')?.open === true ? true : undefined",
        readFrame: {
          marker: CHART_MARKER,
          expr: "document.querySelectorAll('#chart-inputs-fields input').length",
        },
      })) ?? 0,
    );
    if (inputRows === 0) log('warn: no input fields rendered');
    else log(`inputs dialog: ${inputRows} fields`);
    await ask({ shot: 'plots-and-inputs', note: `inputs dialog open with ${inputRows} fields` });
    await ask({ click: { marker: CHART_MARKER, selector: '#chart-inputs-dismiss' } });
    await ask({
      waitFrameMarker: CHART_MARKER,
      waitFrameExpr: "document.getElementById('chart-inputs')?.open === false ? true : undefined",
    });

    // ── strategy-results: run the sample strategy, show the report pane ──
    const strategyEditor = await openPine('strategy.pine');
    await runScript();
    await executeCommand('axis.strategy.show');
    const strategyPaneMarker =
      "(document.querySelector('main .title')?.textContent ?? '').trim() === 'Strategy'";
    const tradeRows = Number(
      (await ask({
        waitPage:
          "(() => { const el = document.getElementById('workbench.parts.panel'); return !!el && el.offsetHeight > 50; })()",
        waitFrameMarker: strategyPaneMarker,
        readFrame: { marker: strategyPaneMarker, expr: "document.querySelectorAll('table.trades tbody tr').length" },
        shot: 'strategy-results',
        note: `strategy ${strategyEditor.document.uri.fsPath.endsWith('strategy.pine')} ran`,
        timeoutMs: 90_000,
      })) ?? 0,
    );
    if (tradeRows === 0) log('warn: strategy run produced no trades');
    else log(`strategy trade rows: ${tradeRows}`);
    await executeCommand('workbench.action.closePanel');

    // ── run-output: the AXIS Run channel with real run lines ──
    await executeCommand('axis.showRunOutput');
    const outputText = String(
      (await ask({
        waitPage:
          "(() => { const el = document.getElementById('workbench.parts.panel'); return !!el && el.querySelectorAll('.view-line').length > 0; })()",
        readPage: "document.getElementById('workbench.parts.panel')?.innerText ?? ''",
        shot: 'run-output',
        note: 'AXIS Run output with run lines',
      })) ?? '',
    );
    if (!/run ok|uploaded=0/.test(outputText)) log('warn: output text missing run markers');
    await executeCommand('workbench.action.closePanel');

    // ── drawings: trendline on the SMA chart ──
    const smaChartUri = await activateChartTab('sma');
    const drawingMenuOpen =
      "(() => { const m = document.getElementById('chart-drawing-tools'); return !!m && (m.classList.contains('is-open') || m.matches(':popover-open')); })()";
    const trendlineArmed =
      "document.getElementById('chart-shell')?.getAttribute('data-axis-tool') === 'trendline'";
    // Wait for the reactivated chart to finish loading before clicking it.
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
    const draftAfterFirst = String(
      (await ask({
        readFrame: {
          marker: CHART_MARKER,
          expr:
            "'overlay=' + (document.getElementById('drawing-overlay')?.childElementCount ?? -1) + ' tool=' + (document.getElementById('chart-shell')?.getAttribute('data-axis-tool') ?? 'none')",
        },
      })) ?? '',
    );
    log(`after first click: ${draftAfterFirst}`);
    await ask({ canvasClick: { marker: CHART_MARKER, x: 0.74, y: 0.62 } });
    const afterSecondClick = String(
      (await ask({
        readFrame: {
          marker: CHART_MARKER,
          expr:
            "'overlay=' + (document.getElementById('drawing-overlay')?.childElementCount ?? -1) + ' tool=' + (document.getElementById('chart-shell')?.getAttribute('data-axis-tool') ?? 'none')",
        },
      })) ?? '',
    );
    log(`after second click: ${afterSecondClick}`);
    // Custom editor documents persist on save; flush the committed drawing.
    await executeCommand('workbench.action.files.saveAll');
    const drawingCount = await waitFor(
      'trendline persisted to the chart document',
      async () => {
        try {
          const text = await vscode.workspace.fs
            .readFile(smaChartUri)
            .then((b) => Buffer.from(b).toString('utf8'));
          const doc = JSON.parse(text) as { drawings?: unknown[] };
          return Array.isArray(doc.drawings) && doc.drawings.length > 0 ? doc.drawings.length : undefined;
        } catch {
          return undefined;
        }
      },
      20_000,
    );
    await ask({
      settleMs: 400,
      shot: 'drawings',
      note: `trendline committed (${drawingCount} drawing[s] saved)`,
    });

    // ── axis-desk: the collapsible Flow lanes beside the chart ──
    const deskLaneText = String(
      (await ask({
        readFrame: {
          marker: DESK_MARKER,
          expr: "[...document.querySelectorAll('.flow__summary-value')].map((n) => n.textContent).join(' | ')",
        },
        shot: 'axis-desk',
        note: 'desk with collapsible Flow lanes',
      })) ?? '',
    ).trim();
    log(`desk lane summaries: ${deskLaneText}`);

    // ── pick-data: the Pick Data quick pick ──
    // Do NOT await: the command's promise only settles when the quick pick
    // closes, which happens on the Escape presses below.
    void executeCommand('axis.pickData').catch(() => undefined);
    await ask({
      waitPage:
        "(() => { const a = document.activeElement; return a instanceof HTMLInputElement && !!a.closest('.quick-input-widget'); })()",
      shot: 'pick-data',
      note: 'Pick Data quick pick open with symbol input',
    });
    await ask({ press: 'Escape', settleMs: 150 });
    await ask({ press: 'Escape', settleMs: 300 });

    // ── bar-debug: a parked bar debug session on the script ──
    await vscode.window.showTextDocument(smaEditor.document, { viewColumn: vscode.ViewColumn.One });
    await executeCommand('axis.debug.start');
    await waitFor(
      'debug session started',
      () => (vscode.debug.activeDebugSession ? true : undefined),
      30_000,
    );
    await ask({
      waitPage: "document.querySelector('.debug-toolbar') !== null",
      settleMs: 700,
      shot: 'bar-debug',
      note: 'axis-bar session parked on a bar',
    });
    await executeCommand('workbench.action.debug.stop');
    // Best-effort: the axis-bar session ends when the window closes; a hung
    // stop must not fail the whole capture after every shot is taken.
    try {
      await waitFor(
        'debug session stopped',
        () => (vscode.debug.activeDebugSession ? undefined : true),
        5_000,
      );
    } catch {
      log('warn: debug session still active after stop; shots are complete');
    }

    await ask({ finish: true });
    log('capture finished');
  } finally {
    await config.update('mode', previousMode, vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    await vscode.workspace
      .getConfiguration('axis.profiler')
      .update('enabled', previousProfiler, vscode.ConfigurationTarget.Global);
  }
}
