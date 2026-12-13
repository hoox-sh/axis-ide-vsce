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
 * AXIS IDE — charting VS Code extension.
 * AXIS chart custom editor (*.axis.json) + run orchestration + one activity-bar
 * desk (`axis.desk`), Post language (`post`), a status-bar symbol button, and Copilot languageModelTools.
 * No live, mcp, plugins, or the old studio set (watchlist, alerts, layers,
 * scripts, workers).
 */

import {
  type CancellationToken,
  ConfigurationTarget,
  type ExtensionContext,
  type OutputChannel,
  type TextDocument,
  ExtensionMode,
  ProgressLocation,
  StatusBarAlignment,
  type StatusBarItem,
  Position,
  Range,
  Selection,
  TabInputCustom,
  TabInputText,
  Uri,
  ViewColumn,
  WorkspaceEdit,
  commands,
  env,
  extensions,
  window,
  workspace,
} from 'vscode';

import { RUN_NO_PINE_MESSAGE, RUN_NO_CHART_SCRIPT_MESSAGE, RUN_EMPTY_PINE_MESSAGE, RUN_OUTPUT_CHANNEL_NAME } from './constants';
import {
  applyChartDocumentQuiet,
  chartScriptCandidate,
  deskScriptLabel,
  openChartDocumentData,
  registerChartEditorProvider,
  resolveChartDocForPick,
} from './editors/chart-editor';
import {
  CHART_VIEW_TYPE,
  parseChartDocument,
  serializeChartDocument,
  type AxisChartDocV1,
} from './editors/chart-document';
import { isCsvBarsPath, toStoredBarsPath } from './host/csv-bars';
import {
  DeskSession,
  deskStatusText,
  deskStatusTooltip,
  deskWiringLabel,
  type DeskChartState,
  type DeskEngineFacts,
} from './host/desk';
import { findChartUri, loadDeskChartState, refreshDeskSnapshot, type DeskTabInput } from './host/desk-load';
import {
  DATA_PICK_COPY,
  DATA_TIMEFRAME_CHOICES,
  applyDataPickToDoc,
  dataSourceChoices,
  dataSourceLabel,
  fallbackPickInterval,
  fallbackPickSymbol,
  formatDataPickSummary,
  isDataTimeframe,
  planDataPickPersist,
  resolvePickDataTarget,
  timeframeSupportedByExchange,
  type DataPickSettingWrite,
} from './host/data-pick';
import { DEFAULT_VENUE_EXCHANGE, legacyDatafeedSource, normalizeVenueExchange } from './host/venue-exchange';
import { planDeskSelect, deskSelectArg } from './host/desk-select';
import {
  OPEN_CHART_NO_PINE_MESSAGE,
  PINE_LANGUAGE_ID,
  isPineFilePath,
  openChartColumn,
  openChartEditorOptions,
  resolveOpenChartReveal,
  planChartOpen,
  resolveChartPathForPine,
  chartSaveLocationFromConfig,
  dirOfPath,
  resolveChartSourcePath,
  type ChartSaveLocation,
} from './host/open-chart';
import { RUN_RUNNING_CONTEXT } from './host/pine-lang';
import { resolveChartScriptSource } from './host/script-source';
import {
  abortInflightRun,
  beginCommandAbortController,
  runChromeLabel,
  type RunChromeState,
} from './host/run-control';
import {
  AxisSecretStorage,
  SECRET_SLOTS,
  SECRET_STORE_ERROR,
  proKeyPromptCopy,
  validateProKey,
  validateWorkerKey,
  workerKeyPromptCopy,
} from './secrets';
import { chooseEngine, type EngineMode } from './host/engine-choice';
import { engineStatusBarTooltip, engineStatusMessage, engineStatusView } from './host/engine-status';
import { makeGenerationGuard } from './host/generation-guard';
import { AXIS_ICON_MEDIA } from './host/icons';
import { logInfo, logWarn, setLogSink } from './host/logger';
import {
  ALLOW_PYODIDE_DEFAULT,
  isPyodideAllowed,
  isPyodideBundleComplete,
  LOCAL_PYODIDE_VERSION,
  PYODIDE_BUNDLE_PARTS,
} from './host/pyodide-profile';
import { spawn as spawnProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join as joinPath, dirname as dirnamePath } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerAxisBarDebugger, type AxisBarDebugHandle } from './debug/register';
import { lastBarDebugLaunch, launchFromRun, rememberBarDebugLaunch } from './debug/snapshot';
import {
  buildInspectTradePayload,
  lastSelectedTrade,
  rememberSelectedBar,
} from './debug/selected-trade';
import {
  DEFAULT_ENGINE_ENDPOINT,
  LOCAL_ENGINE_DEFAULT_COMMAND,
  LOCAL_ENGINE_HOST,
  LOCAL_ENGINE_PACKAGE,
  LOCAL_ENGINE_VENV_DIR,
  LocalEngine,
  RunOrchestrator,
  chartFullFromRunResult,
  checkEngineEndpoint,
  createPyodideCalculator,
  diffEngineResults,
  listLastChartFulls,
  ensureStandalonePython,
  installPynescriptRuntime,
  loadPyodideRuntime,
  notifyChart,
  pickComparePair,
  pickPaintResult,
  pyodideCompareRunRequest,
  postEngineRun,
  provisionLocalEngine,
  resolveLocalEnginePackage,
  resolvePyodideAssets,
  resolveRunContext,
  resolveRuntimeTarget,
  scrubSecrets,
  summarizeCompareReport,
  venvConsoleScript,
  withDivergence,
  withLookahead,
  type EngineRunResult,
  type ProvisionCommandResult,
  type ProvisionResult,
  type PyodideCalculator,
  type RunDeps,
  type RunMode,
} from './run';
import { scanPineLookahead } from './host/lookahead';
import { Profiler } from './run/profiler';
import { chooseRunScript, classifyMissingRunScript, type RunScriptCandidate } from './run/script-source';
import { buildConfirmGatePlan } from './run/confirm-gate';
import { declarePineInputs } from './run/pine-inputs';
import {
  parsePineLibraryImports,
  resolvePineLibraries,
  type PineLibraryImport,
  type ResolvedLibrary,
} from './run/pine-libraries';

import {
  AxisStatusbar,
  STATUSBAR_COMMAND_POPUP,
  STATUSBAR_COMMAND_TOGGLE,
  type StatusbarHost,
} from './statusbar';
import { registerAxisDesk } from './views/axis-desk';
import { registerRunPanes } from './views/run-panes';
import { clearRunResultLogs, getLatestRunResults } from './run/run-results';
import { strategyTradesCsv } from './shared/strategy-metrics';
import { PreviewPanel } from './preview/preview-panel';
import { registerPostLanguage } from './post/post-language';
import { choosePostLayout, savePostVersion, setPostStatus } from './post/post-commands';
import { createPostPreview } from './post/create';
import { type StartPanel, registerStartPanel } from './views/start-panel';
import { probeHost, runStartChoice } from './host/start-apply';
import {
  START_COMMAND,
  START_SEEN_KEY,
  pickingView,
  shouldMarkStartSeen,
  type StartCardId,
  type StartStepState,
} from './host/start-run';
import { CONSENT_HOST_KEY, hostedConsentHost, requestHostedConsent } from './host/consent';
import { registerAxisLanguageModelTools } from './lm/register';
import {
  confirmChoiceAllowsRun,
  type AxisSettingsSnapshot,
} from './host/lm-tools';
import { errorMessage, isPlainObject } from './shared/guards';
import {
  addMissingTypeDeclarations,
  mapColumnThroughLineEdit,
} from './editors/pine-declare-types';

export const COMMANDS = {
  openChart: 'axis.openChart',
  runScript: 'axis.runScript',
  runScriptSilent: 'axis.runScriptSilent',
  compareEngines: 'axis.compareEngines',
  setProKey: 'axis.secrets.setProKey',
  setWorkerKey: 'axis.secrets.setWorkerKey',
  clearSecrets: 'axis.secrets.clear',
  stopRun: 'axis.stopRun',
  showRunOutput: 'axis.showRunOutput',
  pickData: 'axis.pickData',
  debugStart: 'axis.debug.start',
  debugStepBar: 'axis.debug.stepBar',
  debugToggleBarBreakpoint: 'axis.debug.toggleBarBreakpoint',
  inspectTrade: 'axis.inspectTrade',
  openWalkthroughFixture: 'axis.openWalkthroughFixture',
  engineStart: 'axis.engine.start',
  engineStop: 'axis.engine.stop',
  engineStatus: 'axis.engine.status',
  engineSetup: 'axis.engine.setup',
  engineMenu: 'axis.engine.menu',
  profilerShow: 'axis.profiler.show',
  profilerToggle: 'axis.profiler.toggle',
  deskSelect: 'axis.desk.select',
  postOpenPreview: 'axis.post.openPreview',
  postOpenPreviewToSide: 'axis.post.openPreviewToSide',
  strategyShow: 'axis.strategy.show',
  strategyCopyCsv: 'axis.strategy.copyCsv',
  logsShow: 'axis.logs.show',
  logsClear: 'axis.logs.clear',
  glyphsShow: 'axis.glyphs.show',
  colorsShow: 'axis.colors.show',
  postSaveVersion: 'axis.post.saveVersion',
  postSetStatus: 'axis.post.setStatus',
  postChooseLayout: 'axis.post.chooseLayout',
  postCreate: 'axis.post.create',
  addTypeDeclarations: 'axis.addTypeDeclarations',
} as const;

const PYNE_EXT_ID = 'hoox-sh.pyne';

let runOutput: OutputChannel | undefined;
let secrets: AxisSecretStorage | undefined;
/** Cached Pro-key presence; invalidated by SecretStorage onDidChange. */
let proKeyPresentCache: boolean | undefined;
let orchestrator: RunOrchestrator | undefined;
let pyodideCalc: PyodideCalculator | undefined;
let localEngine: LocalEngine | undefined;
/** Command/args/cwd tuple the live `localEngine` was built from. */
let localEngineKey = '';
let engineStatusBar: StatusBarItem | undefined;
let extensionContext: ExtensionContext | undefined;
let barDebug: AxisBarDebugHandle | undefined;
/** Aborts the previous command-level run when a new one starts. */
let commandAbort: AbortController | undefined;
/** Bumped on start/stop so a late `finally` cannot clear a newer run. */
const runGuard = makeGenerationGuard();
/** Set in deactivate so any late work skips after shutdown. */
let deactivated = false;
/** HOOX statusbar item (created on demand, disposed on deactivate). */
let statusbar: AxisStatusbar | undefined;
/** Chart session shared by the side panel and the status-bar button. */
let desk: DeskSession | undefined;
/** How-to-run panel. One instance for the session. */
let startPanel: StartPanel | undefined;
/** Post preview panel (axis.post.openPreview). One per window. */
let previewPanel: PreviewPanel | undefined;
/** Stale-refresh guard for desk snapshots (bumped on every refresh). */
const deskGuard = makeGenerationGuard();
let deskScriptName = '';
/** Shared inline run profiler (one instance for run, paint, step, statusbar). */
let profiler: Profiler | undefined;

/** Append a line to the run output channel, scrubbing secrets first. No-op when the channel is not ready. */
function appendRunLine(line: string): void {
  runOutput?.appendLine(scrubSecrets(line));
}

function setRunRunning(running: boolean): void {
  try {
    // executeCommand returns a promise; during deactivate the command service is
    // already gone and the rejection must not surface as an unhandled error.
    void commands.executeCommand('setContext', RUN_RUNNING_CONTEXT, running).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    // tests / host without setContext
  }
}

/** Chart toolbar chip plus the desk / status-bar run state. Stale epochs are dropped. */
function publishRunChrome(state: RunChromeState, epoch: number): void {
  if (deactivated || !runGuard.isCurrent(epoch)) return;
  try {
    desk?.setRun(state);
  } catch {
    // desk may already be disposed
  }
  const message = runChromeLabel(state);
  try {
    notifyChart({
      type: 'host.run.status',
      payload: message ? { epoch, state, message } : { epoch, state },
    });
  } catch {
    // chart may be closed
  }
}

function readEngineSettings(): {
  endpoint: string;
  allowRemote: boolean;
  allowPyodide: boolean;
  pyodideWheelUrl?: string;
  historyBarsSetting?: number;
  useMockBars: boolean;
  /** Legacy `axis.datafeed.source`. A leftover saved value is ignored. */
  datafeedSource: string;
  /** `axis.datafeed.exchange`. Empty in settings means bybit. */
  datafeedExchange: string;
  engineMode: EngineMode;
  localCommand: string;
  localArgs: string[];
  localCwd?: string;
  localPython: string;
  localPackage: string;
  localAllowDownload: boolean;
} {
  let endpoint = DEFAULT_ENGINE_ENDPOINT;
  let allowRemote = false;
  let allowPyodide = ALLOW_PYODIDE_DEFAULT;
  let pyodideWheelUrl: string | undefined;
  let historyBarsSetting: number | undefined;
  let useMockBars = true;
  let datafeedSource = '';
  let datafeedExchange = DEFAULT_VENUE_EXCHANGE;
  let engineMode: EngineMode = 'server';
  let localCommand = LOCAL_ENGINE_DEFAULT_COMMAND;
  let localArgs: string[] = [];
  let localCwd: string | undefined;
  let localPython = 'python3';
  let localPackage = LOCAL_ENGINE_PACKAGE;
  let localAllowDownload = true;
  try {
    const engineCfg = workspace.getConfiguration('axis.engine');
    const ep = engineCfg.get<string>('endpoint');
    if (typeof ep === 'string' && ep.trim()) endpoint = ep.trim();
    allowRemote = engineCfg.get<boolean>('allowRemoteEndpoint', false) === true;
    allowPyodide = isPyodideAllowed(
      engineCfg.get<boolean>('allowPyodide', ALLOW_PYODIDE_DEFAULT),
    );
    const wheel = engineCfg.get<string>('pyodideWheelUrl');
    if (typeof wheel === 'string' && wheel.trim()) pyodideWheelUrl = wheel.trim();
    const mode = engineCfg.get<string>('mode');
    if (mode === 'auto' || mode === 'server' || mode === 'local' || mode === 'pyodide') {
      engineMode = mode;
    }
    const cmd = engineCfg.get<string>('local.command');
    if (typeof cmd === 'string' && cmd.trim()) localCommand = cmd.trim();
    const args = engineCfg.get<string[]>('local.args');
    if (Array.isArray(args)) localArgs = args.filter((a) => typeof a === 'string');
    const cwd = engineCfg.get<string>('local.cwd');
    if (typeof cwd === 'string' && cwd.trim()) localCwd = cwd.trim();
    const py = engineCfg.get<string>('local.python');
    if (typeof py === 'string' && py.trim()) localPython = py.trim();
    const pkg = engineCfg.get<string>('local.package');
    if (typeof pkg === 'string' && pkg.trim()) localPackage = pkg.trim();
    localAllowDownload = engineCfg.get<boolean>('local.allowDownload', true) === true;
  } catch {
    // keep defaults
  }
  try {
    const chartCfg = workspace.getConfiguration('axis.chart');
    const hb = chartCfg.get<number>('historyBars');
    if (typeof hb === 'number' && Number.isFinite(hb)) historyBarsSetting = hb;
    useMockBars = chartCfg.get<boolean>('useMockBars', true) !== false;
  } catch {
    // keep defaults
  }
  try {
    const dfCfg = workspace.getConfiguration('axis.datafeed');
    datafeedSource = legacyDatafeedSource(dfCfg.get('source'));
    const ex = dfCfg.get<string>('exchange');
    datafeedExchange = normalizeVenueExchange(ex, DEFAULT_VENUE_EXCHANGE);
  } catch {
    // keep defaults
  }
  return {
    endpoint,
    allowRemote,
    allowPyodide,
    pyodideWheelUrl,
    historyBarsSetting,
    useMockBars,
    datafeedSource,
    datafeedExchange,
    engineMode,
    localCommand,
    localArgs,
    localCwd,
    localPython,
    localPackage,
    localAllowDownload,
  };
}

/** Saved Pick Data defaults. Empty symbol and interval stay empty here; callers fall back. */
function readChartPickSettings(): { symbol: string; interval: string; barsPath: string } {
  let symbol = '';
  let interval = '';
  let barsPath = '';
  try {
    const chartCfg = workspace.getConfiguration('axis.chart');
    const symbolRaw = chartCfg.get<string>('symbol');
    if (typeof symbolRaw === 'string') symbol = symbolRaw.trim();
    const intervalRaw = chartCfg.get<string>('interval');
    if (typeof intervalRaw === 'string') interval = intervalRaw.trim();
    const barsRaw = chartCfg.get<string>('barsPath');
    if (typeof barsRaw === 'string') barsPath = barsRaw.trim();
  } catch {
    // settings host missing — keep empty; new charts fall back to BTC/USDT and 1m
  }
  return { symbol, interval, barsPath };
}

async function writeDataPickSettings(settings: readonly DataPickSettingWrite[]): Promise<void> {
  if (settings.length === 0) return;
  const target = workspace.workspaceFolders?.length
    ? ConfigurationTarget.Workspace
    : ConfigurationTarget.Global;
  for (const write of settings) {
    await workspace.getConfiguration(write.section).update(write.key, write.value, target);
  }
}

/** Read `axis.profiler.enabled` (default true; never throws). */
function readProfilerEnabled(): boolean {
  try {
    return workspace.getConfiguration('axis.profiler').get<boolean>('enabled', true) === true;
  } catch {
    return true;
  }
}

/** True when the extension-owned venv console script exists. */
function localEngineProvisioned(): boolean {
  const root = extensionContext?.globalStorageUri;
  if (!root) return false;
  const bin = venvConsoleScript(
    Uri.joinPath(root, LOCAL_ENGINE_VENV_DIR).fsPath,
    process.platform,
    joinPath,
  );
  try {
    return existsSync(bin);
  } catch {
    return false;
  }
}

/** Selected engine id; `auto` prefers a provisioned local engine. */
function selectedEngineId(
  settings: ReturnType<typeof readEngineSettings>,
  localProvisioned = localEngineProvisioned(),
): Exclude<EngineMode, 'auto'> {
  return chooseEngine({
    mode: settings.engineMode,
    localCommand: settings.localCommand,
    localProvisioned,
  });
}

/** Resolve a VSIX-relative icon for QuickPick / StatusBar `iconPath`. */
function mediaIconUri(rel: string | undefined): Uri | undefined {
  const root = extensionContext;
  if (!root || !rel) return undefined;
  return Uri.file(root.asAbsolutePath(rel));
}

/** Push the current engine state into the status bar. */
function refreshEngineStatusBar(): void {
  if (!engineStatusBar) return;
  const view = engineStatusView(localEngine?.status(), readEngineSettings().engineMode);
  if (!view.show) {
    engineStatusBar.hide();
    return;
  }
  engineStatusBar.text = view.text;
  engineStatusBar.tooltip = engineStatusBarTooltip(view.tooltip);
  // HOOX mark via iconPath; run-state glyphs stay ThemeIcons in `text` (engine limit).
  const mark = mediaIconUri('media/axis-activity.svg');
  if (mark) (engineStatusBar as { iconPath?: Uri }).iconPath = mark;
  engineStatusBar.show();
}

function chartSourcePathForDesk(chartUri: Uri): string {
  const data = openChartDocumentData(chartUri);
  const pinned = data?.sourceFile?.trim() ?? '';
  if (pinned && isPineFilePath(pinned)) return pinned;
  const chartPath = chartUri.scheme === 'file' ? chartUri.fsPath : '';
  if (!chartPath) return '';
  return (
    resolveChartSourcePath(chartPath, data?.scripts, pinned ? dirOfPath(pinned) : undefined) ?? ''
  );
}

/** Same confirm modal as Run. Anything other than Run must not reach an engine POST. */
async function allowConfirmedRun(
  script: string,
  inputs: Record<string, unknown> | undefined,
  interactive = true,
): Promise<boolean> {
  const gate = buildConfirmGatePlan(declarePineInputs(script), inputs);
  if (!gate.required) return true;
  if (!interactive) return false;
  const detail = gate.rows.map((row) => `${row.title}: ${row.value}`).join('\n');
  const choice = await window.showWarningMessage(
    'Confirm inputs before running',
    { modal: true, detail },
    'Cancel',
    'Run',
  );
  return confirmChoiceAllowsRun(script, inputs, choice);
}

function currentScriptName(): string {
  try {
    const active = window.activeTextEditor?.document;
    const fsPath = active?.uri?.scheme === 'file' ? String(active.uri.fsPath ?? '') : '';
    const activeIsPine = Boolean(fsPath) && (active?.languageId === PINE_LANGUAGE_ID || isPineFilePath(fsPath));
    const chartUri = findOpenChartUri();
    deskScriptName = deskScriptLabel({
      activePath: fsPath,
      activeIsPine: Boolean(activeIsPine && isPineFilePath(fsPath)),
      chartOpen: Boolean(chartUri),
      chartSourcePath: chartUri ? chartSourcePathForDesk(chartUri) : '',
    });
  } catch {
    deskScriptName = '';
  }
  return deskScriptName;
}

/**
 * Wiring facts for the desk flowchart. `edgeCurrent` stays false: `src/run`
 * and settings name `pynescript.online` as the hosted server, and pyne-worker
 * is not an `EngineMode`. No endpoint check here may invent that signal.
 */
async function readDeskEngineFacts(): Promise<DeskEngineFacts> {
  const settings = readEngineSettings();
  let localProvisioned = false;
  try {
    localProvisioned = localEngineProvisioned();
  } catch {
    localProvisioned = false;
  }
  let resolved: DeskEngineFacts['resolvedEngine'] = 'server';
  try {
    resolved = selectedEngineId(settings, localProvisioned);
  } catch {
    resolved = 'server';
  }
  let proKeyPresent = proKeyPresentCache ?? false;
  if (proKeyPresentCache === undefined && secrets) {
    try {
      proKeyPresent = (await secrets.hasProKey()) === true;
    } catch {
      proKeyPresent = false;
    }
    proKeyPresentCache = proKeyPresent;
  }
  return {
    resolvedEngine: resolved,
    modeAuto: settings.engineMode === 'auto',
    localProvisioned,
    allowPyodide: settings.allowPyodide === true,
    proKeyPresent,
    edgeCurrent: false,
  };
}

function toDeskTab(tab: { input: unknown }): DeskTabInput<Uri> {
  const input = tab.input;
  if (input instanceof TabInputCustom) {
    return { kind: 'custom', viewType: input.viewType, uri: input.uri };
  }
  if (input instanceof TabInputText) {
    return { kind: 'text', fsPath: input.uri.fsPath, uri: input.uri };
  }
  return { kind: 'other' };
}

/** The chart tab itself when the active editor is `axis.chart` (custom editors have no activeTextEditor). */
function activeChartUri(): Uri | undefined {
  try {
    const input = window.tabGroups.activeTabGroup.activeTab?.input;
    if (input instanceof TabInputCustom && input.viewType === CHART_VIEW_TYPE) return input.uri;
  } catch {
    // tab API unavailable
  }
  return undefined;
}

function findOpenChartUri(): Uri | undefined {
  try {
    const groups = window.tabGroups.all;
    const active = window.tabGroups.activeTabGroup;
    const ordered = [active, ...groups.filter((group) => group !== active)];
    return findChartUri(
      ordered.map((group) => {
        const tabs = [...group.tabs];
        const activeIndex = group.activeTab ? tabs.indexOf(group.activeTab) : -1;
        return {
          tabs: tabs.map((tab) => toDeskTab(tab)),
          ...(activeIndex >= 0 ? { activeIndex } : {}),
        };
      }),
      CHART_VIEW_TYPE,
    );
  } catch {
    // tab API unavailable
  }
  return undefined;
}

async function readUriText(uri: Uri): Promise<string | undefined> {
  const open = workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
  if (open) return open.getText();
  try {
    const bytes = await workspace.fs.readFile(uri);
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

async function loadDeskChart(
  scriptName: string,
  facts: DeskEngineFacts,
): Promise<DeskChartState> {
  const settings = readEngineSettings();
  const pick = readChartPickSettings();
  const uri = findOpenChartUri();
  return loadDeskChartState({
    scriptName,
    engineLabel: deskWiringLabel(facts),
    engineFacts: facts,
    useMockBars: settings.useMockBars,
    datafeedSource: settings.datafeedSource,
    datafeedExchange: settings.datafeedExchange,
    closedDefaults: pick,
    uri,
    openDoc: uri ? openChartDocumentData(uri) : undefined,
    readText: (target) => readUriText(target),
    parse: (text) => parseChartDocument(text),
  });
}

/**
 * Flowchart choice. Unknown args do nothing. Writes use the same
 * workspace-or-global target as Pick Data, then the desk repaints.
 */
async function deskSelectCommand(choice: unknown): Promise<void> {
  if (deactivated) return;
  const settings = readEngineSettings();
  let provisioned = false;
  try {
    provisioned = localEngineProvisioned();
  } catch {
    provisioned = false;
  }
  let resolved: 'server' | 'local' | 'pyodide' = 'server';
  try {
    resolved = selectedEngineId(settings, provisioned);
  } catch {
    resolved = 'server';
  }
  const plan = planDeskSelect(deskSelectArg(choice), {
    localProvisioned: provisioned,
    allowPyodide: settings.allowPyodide === true,
    resolvedEngine: resolved,
  });
  if (plan.writes.length === 0 && !plan.command) return;
  const target = workspace.workspaceFolders?.length
    ? ConfigurationTarget.Workspace
    : ConfigurationTarget.Global;
  for (const write of plan.writes) {
    await workspace.getConfiguration(write.section).update(write.key, write.value, target);
  }
  if (plan.command) await commands.executeCommand(plan.command);
  void refreshDesk();
}

/** Pull the open chart, script, and engine into the side panel and status button. */
async function refreshDesk(): Promise<void> {
  const facts = await readDeskEngineFacts();
  await refreshDeskSnapshot({
    getSession: () => desk,
    deactivated: () => deactivated,
    bump: () => deskGuard.bump(),
    current: () => deskGuard.current(),
    scriptName: currentScriptName,
    load: (scriptName) => loadDeskChart(scriptName, facts),
    engineLabel: () => deskWiringLabel(facts),
    engineFacts: () => facts,
  });
}

/** Bind a loopback port, read it, close, then hand it to the sidecar. */
function findFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, LOCAL_ENGINE_HOST, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('could not allocate a loopback port'));
      });
    });
  });
}

/** Build (or rebuild) the sidecar manager from current settings. */
function ensureLocalEngine(): LocalEngine {
  const settings = readEngineSettings();
  const key = `${settings.localCommand}\u0000${settings.localArgs.join('\u0000')}\u0000${settings.localCwd ?? ''}`;
  if (localEngine && localEngineKey === key) return localEngine;
  localEngine?.stop();
  localEngine = new LocalEngine({
    command: settings.localCommand,
    args: settings.localArgs,
    ...(settings.localCwd ? { cwd: settings.localCwd } : {}),
    findFreePort: findFreeLoopbackPort,
    spawn: (command, args, options) => {
      const child = spawnProcess(command, args, {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        env: { ...process.env, ...options.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      child.stdout?.on('data', (chunk) => {
        const line = String(chunk).trimEnd();
        if (line) appendRunLine(line);
      });
      child.stderr?.on('data', (chunk) => {
        const line = String(chunk).trimEnd();
        if (line) appendRunLine(line);
      });
      return child;
    },
    log: (line) => appendRunLine(line),
    onStateChange: () => refreshEngineStatusBar(),
  });
  localEngineKey = key;
  return localEngine;
}

type LocalEngineStartResult =
  | { ok: true; endpoint: string }
  | { ok: false; error: string };

async function startLocalEngine(): Promise<LocalEngineStartResult> {
  const engine = ensureLocalEngine();
  const status = await engine.start();
  refreshEngineStatusBar();
  if (status.state === 'ready') return { ok: true, endpoint: status.endpoint };
  if (status.state === 'error') return { ok: false, error: status.error };
  return { ok: false, error: 'AXIS local engine did not start.' };
}

async function engineStartCommand(): Promise<void> {
  const result = await startLocalEngine();
  if (!result.ok) {
    void window
      .showErrorMessage(scrubSecrets(result.error), 'Install Local Engine')
      .then((choice) => {
        if (choice) void commands.executeCommand(COMMANDS.engineSetup);
      });
    return;
  }
  void window.showInformationMessage(`AXIS local engine ready at ${result.endpoint}`);
}

function engineStopCommand(): void {
  localEngine?.stop();
  refreshEngineStatusBar();
  runOutput?.appendLine('local engine stopped');
}

function engineStatusCommand(): void {
  refreshEngineStatusBar();
  const settings = readEngineSettings();
  const status = localEngine?.status();
  const message = engineStatusMessage(status, settings.engineMode, settings.endpoint);
  void window.showInformationMessage(scrubSecrets(message));
}

type EngineMenuItem = {
  label: string;
  description?: string;
  command: string;
  iconPath?: Uri;
};

/** QuickPick actions for the `PYNE local` status item. */
async function engineMenuCommand(): Promise<void> {
  refreshEngineStatusBar();
  const status = localEngine?.status() ?? { state: 'stopped' as const };
  const view = engineStatusView(status, 'local');
  const items: EngineMenuItem[] = [];

  if (status.state !== 'ready') {
    items.push({
      label: 'Start Local Engine',
      command: COMMANDS.engineStart,
      iconPath: mediaIconUri(AXIS_ICON_MEDIA.play),
    });
  }
  if (status.state === 'ready' || status.state === 'starting') {
    items.push({
      label: 'Stop Local Engine',
      command: COMMANDS.engineStop,
      iconPath: mediaIconUri(AXIS_ICON_MEDIA.stop),
    });
  }
  items.push({
    label: 'Install Local Engine',
    command: COMMANDS.engineSetup,
    iconPath: mediaIconUri(AXIS_ICON_MEDIA.install),
  });
  items.push({
    label: 'Show AXIS Run Output',
    command: COMMANDS.showRunOutput,
    iconPath: mediaIconUri(AXIS_ICON_MEDIA.output),
  });
  items.push({
    label: 'Local Engine Status',
    description: view.tooltip,
    command: COMMANDS.engineStatus,
    iconPath: mediaIconUri(AXIS_ICON_MEDIA.info),
  });

  const pick = await window.showQuickPick(items, {
    title: 'AXIS local engine',
    placeHolder: view.tooltip,
  });
  if (pick) await commands.executeCommand(pick.command);
}

/** Stream one provisioning command into the AXIS Run channel. */
function runProvisionCommand(
  command: string,
  args: string[],
  options?: { cwd?: string; signal?: AbortSignal },
): Promise<ProvisionCommandResult> {
  const signal = options?.signal;
  if (signal?.aborted) return Promise.resolve({ code: -1, stderr: 'cancelled' });
  return new Promise((resolve) => {
    const child = spawnProcess(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
      windowsHide: true,
      ...(options?.cwd ? { cwd: options.cwd } : {}),
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: ProvisionCommandResult): void => {
      if (settled) return;
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const onAbort = (): void => {
      try {
        child.kill('SIGTERM');
      } catch {
        // The process may already be gone.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // The process may already be gone.
        }
      }, 2_000);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    child.stdout?.on('data', (chunk) => {
      const text = String(chunk);
      stdout += text;
      appendRunLine(text.trimEnd());
    });
    child.stderr?.on('data', (chunk) => {
      const text = String(chunk);
      stderr += text;
      appendRunLine(text.trimEnd());
    });
    child.once('error', (err) => finish({ code: -1, stderr: err.message }));
    child.once('close', (code) => finish({ code: code ?? -1, stdout, stderr }));
  });
}

/** Download a pinned runtime archive into `dest`. */
async function downloadToFile(url: string, dest: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(url, { redirect: 'follow', ...(signal ? { signal } : {}) });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (signal?.aborted) throw new Error('cancelled');
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, bytes);
}

async function sha256File(file: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw new Error('cancelled');
  const { createHash } = await import('node:crypto');
  const fs = await import('node:fs/promises');
  const data = await fs.readFile(file);
  if (signal?.aborted) throw new Error('cancelled');
  return createHash('sha256').update(data).digest('hex');
}

/** Extract a `.tar.gz` with the platform `tar` (bsdtar on Win10+). */
async function extractTarGz(
  archive: string,
  destDir: string,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new Error('cancelled');
  const fs = await import('node:fs/promises');
  await fs.mkdir(destDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    const child = spawnProcess('tar', ['-xzf', archive, '-C', destDir], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = (): void => {
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const onAbort = (): void => {
      try {
        child.kill('SIGTERM');
      } catch {
        // The process may already be gone.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // The process may already be gone.
        }
      }, 2_000);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.once('error', (err) => finish(() => reject(err)));
    child.once('close', (code) => {
      if (code !== 0) {
        finish(() => reject(new Error(`tar exited with code ${code}: ${stderr.trim()}`)));
        return;
      }
      // The extracted tree is enough; drop the ~68 MB archive.
      void fs.rm(archive, { force: true }).then(
        () => finish(resolve),
        () => finish(resolve),
      );
    });
  });
}

type StepReport = (id: string, state: StartStepState, detail?: string) => void;
type EngineSetupResult = 'ok' | 'failed' | 'cancelled';

/** Create the extension-owned venv, install the backend, select local mode. */
async function engineSetupCommand(
  context: ExtensionContext,
  report?: StepReport,
): Promise<EngineSetupResult> {
  const settings = readEngineSettings();
  const venvDir = Uri.joinPath(context.globalStorageUri, LOCAL_ENGINE_VENV_DIR).fsPath;
  const pkg = await resolveLocalEnginePackage({
    extensionRoot: context.extensionPath,
    exists: (path) => existsSync(path),
    joinPath,
    configured: settings.localPackage,
  });
  runOutput?.appendLine(`local engine package: ${pkg.source} ${pkg.spec}`);
  const runtimeDir = Uri.joinPath(context.globalStorageUri, 'pyne-runtime').fsPath;
  let lastStep = 'python';
  const install = async (
    signal: AbortSignal,
    progress?: { report: (update: { message?: string }) => void },
  ): Promise<ProvisionResult> => {
    const provision = (python: string) =>
      provisionLocalEngine({
        python,
        venvDir,
        packageSpec: pkg.spec,
        run: runProvisionCommand,
        exists: async (path) => existsSync(path),
        joinPath,
        platform: process.platform,
        signal,
        log: (line) => appendRunLine(line),
        onStep: (step, state, detail) => {
          if (state === 'run') lastStep = step;
          report?.(step, state, detail === undefined ? undefined : scrubSecrets(detail));
        },
      });

    lastStep = 'python';
    report?.('python', 'run');
    const first = await provision(settings.localPython);
    const canDownload =
      settings.localAllowDownload && settings.localPython === 'python3';
    if (first.ok || first.step !== 'python' || !canDownload || signal.aborted) return first;

    const target = resolveRuntimeTarget(process.platform, process.arch);
    if (!target) {
      return {
        ok: false,
        step: 'python',
        error: `no standalone Python build for ${process.platform}/${process.arch}; set axis.engine.local.python.`,
      };
    }

    progress?.report({ message: 'downloading standalone Python…' });
    lastStep = 'runtime';
    report?.('runtime', 'run', 'downloading standalone Python…');
    const runtime = await ensureStandalonePython({
      target,
      cacheDir: joinPath(runtimeDir, target.key),
      download: downloadToFile,
      sha256: sha256File,
      extract: extractTarGz,
      exists: (path) => existsSync(path),
      joinPath,
      signal,
      log: (line) => appendRunLine(line),
    });
    if (signal.aborted) {
      return { ok: false, step: 'python', error: 'cancelled' };
    }
    if (!runtime.ok) {
      report?.('runtime', 'bad', runtime.error);
      return {
        ok: false,
        step: 'python',
        error: `standalone Python ${runtime.step} failed: ${runtime.error}`,
      };
    }
    report?.('runtime', 'ok');

    progress?.report({ message: 'installing backend…' });
    lastStep = 'python';
    return provision(runtime.python);
  };

  const controller = new AbortController();
  let result: ProvisionResult;
  if (report) {
    result = await install(controller.signal);
  } else {
    result = await window.withProgress(
      {
        location: ProgressLocation.Notification,
        title: 'AXIS: installing local engine',
        cancellable: true,
      },
      async (progress, token) => {
        const sub = token.onCancellationRequested(() => controller.abort());
        try {
          return await install(controller.signal, progress);
        } finally {
          sub.dispose();
        }
      },
    );
  }
  if (controller.signal.aborted) {
    report?.(result.ok ? 'save' : lastStep, 'skip', 'Cancelled');
    if (!report) {
      void window.showInformationMessage(
        'AXIS local engine install cancelled. Local mode was not selected.',
      );
    }
    return 'cancelled';
  }
  if (!result.ok) {
    const hint =
      pkg.source === 'pypi'
        ? ' The vendored wheel is missing from this build; set axis.engine.local.package to a wheel or repo path.'
        : '';
    const message = `Local engine setup failed (${result.step}): ${scrubSecrets(result.error)}${hint}`;
    report?.(result.step, 'bad', scrubSecrets(result.error));
    if (!report) void window.showErrorMessage(`AXIS ${message}`);
    return 'failed';
  }
  report?.('save', 'run');
  const cfg = workspace.getConfiguration('axis.engine');
  await cfg.update('local.command', result.command, ConfigurationTarget.Global);
  await cfg.update('mode', 'local', ConfigurationTarget.Global);
  refreshEngineStatusBar();
  void refreshDesk();
  report?.('save', 'ok');
  if (!report) {
    void window.showInformationMessage(
      'AXIS local engine installed. Run a script with Ctrl+Enter (Cmd+Enter on macOS).',
    );
  }
  return 'ok';
}

/** Last remote host the user approved in this profile (globalState, not a setting). */
function consentedHost(): string {
  try {
    return extensionContext?.globalState.get<string>(CONSENT_HOST_KEY) ?? '';
  } catch {
    return '';
  }
}

async function rememberConsentHost(host: string): Promise<void> {
  if (!host || !extensionContext) return;
  try {
    await extensionContext.globalState.update(CONSENT_HOST_KEY, host);
  } catch {
    // Best-effort: a failed write only means the next run asks again.
  }
}

/**
 * Ask once per remote host before a server-mode run. Local and in-editor runs
 * never prompt. Non-interactive callers (save hot reload) cancel instead of
 * showing a modal; the caller reports the skip on the output channel.
 */
async function ensureHostedConsent(
  endpoint: string,
  interactive: boolean,
): Promise<'run' | 'choose' | 'cancel'> {
  const previous = consentedHost();
  const result = await requestHostedConsent({
    endpoint,
    consentedHost: previous,
    interactive,
    show: (message, detail, labels) =>
      Promise.resolve(window.showWarningMessage(message, { modal: true, detail }, ...labels)),
  });
  if (result.decision === 'run') {
    // Only write on a new approval; repeated runs must not touch globalState.
    if (result.host && previous.trim().toLowerCase() !== result.host) {
      await rememberConsentHost(result.host);
    }
    return 'run';
  }
  if (result.decision === 'choose') {
    startPanel?.show(pickingView());
    startPanel?.reveal();
  }
  return result.decision;
}

/** Run the setup for one start-screen card and paint each step on the panel. */
async function applyStartChoice(card: StartCardId, panel: StartPanel): Promise<void> {
  const context = extensionContext;
  const view = await runStartChoice(
    card,
    {
      update: async (section, key, value) => {
        await workspace.getConfiguration(section).update(key, value, ConfigurationTarget.Global);
      },
      probe: (url) => probeHost(url, fetch, 8000),
      pyodideBundled: context
        ? isPyodideBundleComplete(
            joinPath(context.extensionPath, ...PYODIDE_BUNDLE_PARTS),
            existsSync,
            joinPath,
          )
        : false,
      ...(context ? { setupLocal: (report) => engineSetupCommand(context, report) } : {}),
    },
    (next) => panel.show(next),
  );
  // Picking Hosted is explicit consent for that host; local/editor choices
  // leave the consent slot empty so a later manual switch to server asks.
  if (view.phase === 'done' && card === 'hosted') {
    const host = hostedConsentHost(readEngineSettings().endpoint);
    if (host) await rememberConsentHost(host);
  }
  if (shouldMarkStartSeen(view.phase === 'done' ? 'done' : 'error') && context) {
    void context.globalState.update(START_SEEN_KEY, true);
  }
  refreshEngineStatusBar();
  void refreshDesk();
}

function beginCommandAbort(): AbortSignal {
  commandAbort = beginCommandAbortController(commandAbort);
  return commandAbort.signal;
}

function stopRunCommand(): string {
  const stoppedEpoch = runGuard.bump();
  const stopped = abortInflightRun(commandAbort);
  try {
    orchestrator?.abortAll();
  } catch {
    // ignore
  }
  setRunRunning(false);
  if (stopped === 'stopped') {
    runOutput?.appendLine('AXIS: Run stopped.');
    publishRunChrome('stopped', stoppedEpoch);
  }
  return stopped;
}

function showRunOutputCommand(): string {
  try {
    runOutput?.show(true);
  } catch {
    // ignore
  }
  return RUN_OUTPUT_CHANNEL_NAME;
}

async function profilerShowCommand(): Promise<void> {
  const profile = profiler?.getLast();
  if (!profile) {
    void window.showInformationMessage('AXIS: No run profile yet.');
    return;
  }
  void window.showInformationMessage(
    `AXIS profile run=${profile.runId} epoch=${profile.epoch} engine=${Math.round(profile.engineMs)}ms paint=${Math.round(profile.paintMs)}ms delta=${Math.round(profile.deltaMs)}ms step=${Math.round(profile.stepMs)}ms total=${Math.round(profile.totalMs)}ms`,
  );
}

async function profilerToggleCommand(): Promise<void> {
  await profiler?.toggle();
  void window.showInformationMessage(
    `AXIS profiler ${profiler?.enabled ? 'on' : 'off'}`,
  );
}

/** Chart location for the current `axis.chart.location` setting. */
function chartSaveLocationSetting(): ChartSaveLocation {
  try {
    return chartSaveLocationFromConfig(workspace.getConfiguration('axis.chart').get('location'));
  } catch {
    return 'tmp';
  }
}

/** Active chart JSON path for a Pine file honoring `axis.chart.location` (and legacy tmp charts). */
function chartPathForPineSetting(pinePath: string): string | null {
  return resolveChartPathForPine(
    pinePath,
    chartSaveLocationSetting(),
    undefined,
    (path) => existsSync(path),
  );
}

async function readSiblingChartJson(pineFsPath: string): Promise<string | null> {
  try {
    const sibling = chartPathForPineSetting(pineFsPath);
    if (!sibling) return null;
    const bytes = await workspace.fs.readFile(Uri.file(sibling));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

interface SaveHotReloadTarget {
  text: string;
  path: string;
}

const SAVE_HOT_RELOAD_DEBOUNCE_MS = 300;
const pendingSaveHotReloads = new Map<string, SaveHotReloadTarget>();
let saveHotReloadTimer: ReturnType<typeof setTimeout> | undefined;
let saveHotReloadQueue: Promise<void> = Promise.resolve();

/** `axis.run.onSave` — default true. */
function hotReloadOnSaveEnabled(): boolean {
  try {
    return workspace.getConfiguration('axis.run').get<boolean>('onSave', true) !== false;
  } catch {
    return true;
  }
}

function normalizeFsPath(path: string): string {
  return String(path ?? '').replace(/\\/g, '/').toLowerCase();
}

/**
 * Open chart coupled to `pinePath`, preferring the active tab group. A chart is
 * coupled when its `sourceFile` / `scripts[].uri` resolves to the Pine file, or
 * when it is the canonical chart path for that Pine file.
 */
function findCoupledOpenChart(
  pinePath: string,
): { uri: Uri; doc?: AxisChartDocV1 } | undefined {
  const target = normalizeFsPath(pinePath);
  const canonical = chartPathForPineSetting(pinePath);
  const canonicalKey = canonical ? normalizeFsPath(canonical) : '';
  try {
    const groups = window.tabGroups.all;
    const activeGroup = window.tabGroups.activeTabGroup;
    const orderedGroups = [activeGroup, ...groups.filter((group) => group !== activeGroup)];
    for (const group of orderedGroups) {
      const tabs = [...group.tabs];
      const activeIndex = group.activeTab ? tabs.indexOf(group.activeTab) : -1;
      const orderedTabs =
        activeIndex >= 0
          ? [tabs[activeIndex], ...tabs.filter((_, index) => index !== activeIndex)]
          : tabs;
      for (const tab of orderedTabs) {
        const input = tab.input;
        if (!(input instanceof TabInputCustom) || input.viewType !== CHART_VIEW_TYPE) {
          continue;
        }
        const uri = input.uri;
        if (uri.scheme !== 'file') continue;
        if (canonicalKey && normalizeFsPath(uri.fsPath) === canonicalKey) {
          return { uri, doc: openChartDocumentData(uri) };
        }
        const source = chartSourcePathForDesk(uri);
        if (source && normalizeFsPath(source) === target) {
          return { uri, doc: openChartDocumentData(uri) };
        }
      }
    }
  } catch {
    // Tab API unavailable.
  }
  return undefined;
}

/**
 * Re-run a saved Pine script against its coupled open chart. Chart-bound
 * (`scriptSource` present) so no sibling chart is created and the run uses the
 * chart's bars/seriesKey. Focus and modal errors stay put.
 */
async function hotReloadCoupledChart(target: SaveHotReloadTarget): Promise<void> {
  if (deactivated) return;
  const coupled = findCoupledOpenChart(target.path);
  if (!coupled) return;
  let chartJson: string | undefined;
  if (coupled.doc) {
    try {
      chartJson = JSON.stringify(coupled.doc);
    } catch {
      chartJson = undefined;
    }
  } else {
    // Custom-editor doc not in the open map (unlikely); read the exact open
    // chart URI rather than the canonical sibling path.
    chartJson = await readUriText(coupled.uri);
  }
  await runScriptCore({
    mode: 'auto',
    focus: false,
    showErrors: false,
    interactive: false,
    scriptSource: { text: target.text, path: target.path },
    ...(chartJson ? { chartJson } : {}),
  });
}

/** Debounce save events; Save All queues one run per saved Pine file. */
function scheduleSaveHotReload(doc: TextDocument): void {
  if (deactivated || !hotReloadOnSaveEnabled()) return;
  const fsPath = doc.uri.scheme === 'file' ? doc.uri.fsPath : '';
  if (!fsPath) return;
  if (doc.languageId !== PINE_LANGUAGE_ID && !isPineFilePath(fsPath)) return;
  let text = '';
  try {
    text = doc.getText();
  } catch {
    return;
  }
  // Blank Pine is the existing no-script state; do not send an empty run.
  if (!text.trim()) return;
  pendingSaveHotReloads.set(doc.uri.toString(), { text, path: fsPath });
  if (saveHotReloadTimer) clearTimeout(saveHotReloadTimer);
  saveHotReloadTimer = setTimeout(() => {
    saveHotReloadTimer = undefined;
    const targets = [...pendingSaveHotReloads.values()];
    pendingSaveHotReloads.clear();
    for (const target of targets) {
      // Serialize: runScriptCore aborts the previous command-level run.
      saveHotReloadQueue = saveHotReloadQueue
        .then(() => hotReloadCoupledChart(target))
        .catch(() => undefined);
    }
  }, SAVE_HOT_RELOAD_DEBOUNCE_MS);
}

const LIBRARY_PICK_TITLE = 'This script imports libraries';
const LIBRARY_CHOOSE_LABEL = 'Choose a file or folder…';
const LIBRARY_CANCELLED =
  'Library import was cancelled. Nothing was saved, and the run did not start.';

function readLibrariesPath(): string {
  try {
    const raw = workspace.getConfiguration('axis.libraries').get<string>('path');
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

async function writeLibrariesPath(picked: string): Promise<void> {
  const target = workspace.workspaceFolders?.length
    ? ConfigurationTarget.Workspace
    : ConfigurationTarget.Global;
  await workspace.getConfiguration('axis.libraries').update('path', picked, target);
}

function libraryPathKind(p: string): 'file' | 'folder' | 'missing' {
  try {
    const st = statSync(p);
    if (st.isDirectory()) return 'folder';
    if (st.isFile()) return 'file';
  } catch {
    return 'missing';
  }
  return 'missing';
}

function readLibraryText(absPath: string): string | undefined {
  try {
    return readFileSync(absPath, 'utf8');
  } catch {
    return undefined;
  }
}

type LibraryQuickPick = {
  label: string;
  description?: string;
  action: 'import' | 'choose';
};

/**
 * Saved path first. A full hit skips the dialog. Anything missing opens the
 * quick pick. Cancel writes nothing and returns an error — it does not throw.
 */
async function resolveLibrariesForRun(
  script: string,
  interactive = true,
): Promise<{ ok: true; libraries?: ResolvedLibrary[] } | { ok: false; error: string }> {
  const imports = parsePineLibraryImports(script);
  if (imports.length === 0) return { ok: true };
  const saved = readLibrariesPath();
  let missing: PineLibraryImport[] = [];
  if (saved) {
    const kind = libraryPathKind(saved);
    if (kind === 'file' || kind === 'folder') {
      const resolved = resolvePineLibraries({
        imports,
        root: saved,
        kind,
        readFile: readLibraryText,
      });
      if (resolved.ok) return { ok: true, libraries: resolved.libraries };
      missing = resolved.missing;
    } else {
      missing = [...imports];
    }
  }
  if (!interactive) {
    return {
      ok: false,
      error:
        'AXIS: This script imports libraries. Choose a library path once (Run) before save hot-reload can run it.',
    };
  }
  return promptLibraryPath(imports, missing);
}

async function promptLibraryPath(
  imports: readonly PineLibraryImport[],
  missing: readonly PineLibraryImport[],
): Promise<{ ok: true; libraries: ResolvedLibrary[] } | { ok: false; error: string }> {
  const missingKeys = new Set(missing.map((imp) => `${imp.namespace}/${imp.name}/${imp.version}`));
  let picking = true;
  while (picking) {
    picking = false;
    const items: LibraryQuickPick[] = [
      ...imports.map((imp) => {
        const label = `${imp.namespace}/${imp.name}/${imp.version}`;
        const row: LibraryQuickPick = { label, action: 'import' };
        if (missingKeys.has(label)) row.description = 'not found';
        return row;
      }),
      { label: LIBRARY_CHOOSE_LABEL, action: 'choose' },
    ];
    let pick: LibraryQuickPick | undefined;
    try {
      pick = await window.showQuickPick(items, {
        title: LIBRARY_PICK_TITLE,
        ignoreFocusOut: true,
        placeHolder: 'Choose a file or folder to resolve these imports',
      });
    } catch (error) {
      return { ok: false, error: `Could not open the library list. ${errorMessage(error)}` };
    }
    if (!pick) return { ok: false, error: LIBRARY_CANCELLED };
    if (pick.action !== 'choose') {
      picking = true;
      continue;
    }
    const saved = readLibrariesPath();
    let opened: readonly Uri[] | undefined;
    try {
      opened = await window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Use for imports',
        title: LIBRARY_PICK_TITLE,
        defaultUri: saved ? Uri.file(saved) : undefined,
      });
    } catch (error) {
      return { ok: false, error: `Could not open a library path. ${errorMessage(error)}` };
    }
    const picked = opened?.[0]?.fsPath;
    if (!picked) return { ok: false, error: LIBRARY_CANCELLED };
    try {
      await writeLibrariesPath(picked);
    } catch (error) {
      return { ok: false, error: `Could not save the library path. ${errorMessage(error)}` };
    }
    const kind = libraryPathKind(picked);
    if (kind !== 'file' && kind !== 'folder') {
      return { ok: false, error: 'The chosen path is not a file or folder. The run did not start.' };
    }
    const resolved = resolvePineLibraries({
      imports,
      root: picked,
      kind,
      readFile: readLibraryText,
    });
    if (!resolved.ok) return { ok: false, error: resolved.error };
    return { ok: true, libraries: resolved.libraries };
  }
  return { ok: false, error: LIBRARY_CANCELLED };
}

async function runScriptCommand(focus: boolean): Promise<string | undefined> {
  const result = await runScriptCore({ mode: 'auto', focus, showErrors: focus });
  if (result.ok) return result.runId ? `ok:${result.runId}` : 'ok';
  if (result.reason === 'stale') return 'stale';
  if (result.reason === 'aborted') return 'aborted';
  return result.error;
}

/**
 * Shared run path for commands. Summaries only.
 * Uses Pro key (auto from secret or AXIS_PRO_KEY env) or Worker key.
 */
/** Pine text candidate for a document, or undefined when it is not a Pine doc. */
function pineCandidateFromDocument(doc: TextDocument | undefined): RunScriptCandidate | undefined {
  if (!doc) return undefined;
  const isPine =
    doc.languageId === PINE_LANGUAGE_ID ||
    (doc.uri.scheme === 'file' && isPineFilePath(doc.uri.fsPath));
  if (!isPine) return undefined;
  try {
    return {
      text: doc.getText(),
      path: doc.uri.scheme === 'file' ? doc.uri.fsPath : undefined,
    };
  } catch {
    return undefined;
  }
}

async function runScriptCore(opts: {
  mode: RunMode;
  focus: boolean;
  showErrors: boolean;
  token?: CancellationToken;
  document?: TextDocument;
  inputs?: Record<string, unknown>;
  /**
   * Chart-bound source (Apply inputs rerun). Presence is authoritative: the
   * focused editor is never consulted, because a custom chart editor has or
   * shadows `activeTextEditor`. Pass the serialized chart doc as `chartJson`
   * so bars/seriesKey come from THIS chart, not a sibling file.
   */
  scriptSource?: RunScriptCandidate;
  /** Serialized chart document for THIS run. Falls back to the sibling of pinePath. */
  chartJson?: string;
  /**
   * Default true. False for background hot reloads: never open a library picker
   * or a confirm-inputs modal; skip with an output-channel note instead.
   */
  interactive?: boolean;
}): Promise<{ ok: boolean; mode: RunMode; focus: boolean; runId?: string; error?: string; reason?: string; epoch?: number }> {
  const { mode, focus, showErrors } = opts;
  if (deactivated) {
    return { ok: false, mode, focus, error: 'AXIS IDE deactivated' };
  }
  if (!pyneLanguageInstalled()) {
    const err =
      'AXIS: PYNE Language Support (hoox-sh.pyne) is not installed. Hover/diagnostics will be dead until you install it.';
    if (showErrors) warnIfPyneBelowRecommended();
    return { ok: false, mode, focus, error: err };
  }
  let myGen = 0;
  let markedRunning = false;
  try {
    // Chart-bound reruns pass scriptSource; the command path resolves the
    // focused Pine editor. An explicit source is authoritative — we never
    // fall back to an unrelated editor when the chart's script is unreadable.
    let explicit = opts.scriptSource ?? pineCandidateFromDocument(opts.document);
    const active = explicit ? undefined : pineCandidateFromDocument(window.activeTextEditor?.document);
    // A focused chart is a custom editor: activeTextEditor is undefined. Run the
    // chart's own script instead of failing with "no Pine editor".
    let chartBound = opts.scriptSource !== undefined;
    let chartJson: string | null | undefined = opts.chartJson;
    if (!explicit && !active) {
      const chartUri = activeChartUri();
      const chartDoc = chartUri ? openChartDocumentData(chartUri) : undefined;
      if (chartUri && chartDoc) {
        const source = resolveChartScriptSource(chartDoc, chartUri.fsPath);
        // Only Pine sources: a hand-edited chart must not turn Ctrl+Enter into
        // "read an arbitrary file and send it to the engine".
        const usable = source && isPineFilePath(source.path) ? source : undefined;
        // An explicit empty candidate keeps the failure as `chart-no-script`.
        explicit = usable ?? { text: '' };
        chartBound = true;
        try {
          chartJson = JSON.stringify(chartDoc);
        } catch {
          chartJson = opts.chartJson;
        }
      }
    }
    const chosen = chooseRunScript({ explicit, active });
    if (!chosen) {
      const gap = classifyMissingRunScript({ explicit, active });
      const err =
        gap === 'chart-no-script'
          ? RUN_NO_CHART_SCRIPT_MESSAGE
          : gap === 'empty-pine'
            ? RUN_EMPTY_PINE_MESSAGE
            : RUN_NO_PINE_MESSAGE;
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, mode, focus, error: err };
    }
    const script = chosen.script;
    const pinePath = chosen.pinePath;
    if (!secrets || !orchestrator || !runOutput) {
      const err = 'AXIS: Run Script is not ready (activate incomplete).';
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, mode, focus, error: err };
    }
    const secretStore = secrets;
    const runOrch = orchestrator;
    const output = runOutput;

    if (!chartBound && pinePath) {
      const siblingDoc = opts.document ?? window.activeTextEditor?.document;
      if (siblingDoc) {
        try {
          // Keep typing in the script: the chart opens beside it and paints
          // without taking focus. A same-group chart still takes focus so the
          // paint is visible; silent / LM runs keep editor focus too.
          await ensureSiblingChart(pinePath, siblingDoc, true);
        } catch {
          // run still proceeds
        }
      }
    }
    if (chartJson === undefined) {
      chartJson = pinePath ? await readSiblingChartJson(pinePath) : null;
    }
    if (deactivated) {
      return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
    }

    const settings = readEngineSettings();
    const engineId = selectedEngineId(settings);
    const endpointCheck = checkEngineEndpoint(settings.endpoint, {
      allowRemote: settings.allowRemote,
    });
    if (engineId === 'server' && !endpointCheck.ok) {
      const err = scrubSecrets(endpointCheck.error);
      output.appendLine(err);
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, mode, focus, error: err };
    }
    const endpoint = endpointCheck.ok ? endpointCheck.endpoint : DEFAULT_ENGINE_ENDPOINT;

    // First run against a remote host: ask before the source leaves the machine.
    // Save hot reload (interactive: false) skips instead of opening a modal.
    if (engineId === 'server') {
      const consent = await ensureHostedConsent(endpoint, opts.interactive !== false);
      if (consent !== 'run') {
        if (consent === 'cancel' && opts.interactive === false) {
          const host = hostedConsentHost(endpoint) ?? 'the remote engine';
          output.appendLine(
            `AXIS: Run skipped: no consent to send the script to ${host}. Run once manually.`,
          );
        }
        return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
      }
    }

    const librariesForRun = await resolveLibrariesForRun(script, opts.interactive !== false);
    if (!librariesForRun.ok) {
      output.appendLine(librariesForRun.error);
      if (showErrors) void window.showErrorMessage(librariesForRun.error);
      return { ok: false, mode, focus, error: librariesForRun.error };
    }
    if (deactivated) {
      return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
    }

    const signal = beginCommandAbort();
    myGen = runGuard.bump();
    markedRunning = true;
    setRunRunning(true);
    publishRunChrome('running', myGen);
    const token = opts.token;
    if (token) {
      if (token.isCancellationRequested) {
        try { commandAbort?.abort(); } catch {}
        publishRunChrome('stopped', myGen);
        return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
      }
      token.onCancellationRequested(() => { try { commandAbort?.abort(); } catch {} });
    }

    const resolved = await resolveRunContext(chartJson, {
      historyBarsSetting: settings.historyBarsSetting,
      engineId,
      activeEngineId: undefined,
      endpoint,
      useMockBars: settings.useMockBars,
      datafeedSource: settings.datafeedSource,
      defaultExchange: settings.datafeedExchange,
      signal,
      chartDir: pinePath ? joinPath(pinePath, '..') : undefined,
      workspaceRoot: workspace.workspaceFolders?.[0]?.uri.fsPath,
      scriptSource: script,
    });
    if (deactivated) {
      return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
    }
    if (!resolved.ok) {
      if (resolved.reason === 'aborted') {
        publishRunChrome('stopped', myGen);
        return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
      }
      const err = scrubSecrets(resolved.error);
      output.appendLine(err);
      if (showErrors) void window.showErrorMessage(err);
      publishRunChrome('error', myGen);
      return { ok: false, mode, focus, error: err };
    }
    const ctx = resolved.ctx;
    const runMode: RunMode = mode || ctx.mode || 'auto';
    // Confirm gate: declarations with `confirm=true` need explicit user
    // acknowledgement before a plain run. The Apply path (chart.applyInputs)
    // already passed confirmation in the webview and sends opts.inputs, so it
    // skips the modal. Anything other than 'Run' aborts before any engine call.
    if (opts.inputs === undefined) {
      const allowed = await allowConfirmedRun(
        script,
        ctx.inputs,
        opts.interactive !== false,
      );
      if (!allowed) {
        if (opts.interactive === false) {
          output.appendLine(
            'AXIS: Hot reload skipped: script inputs require confirmation. Run once manually.',
          );
        }
        publishRunChrome('stopped', myGen);
        return { ok: false, mode: runMode, focus, reason: 'aborted', error: 'aborted' };
      }
    }

    let sidecarEndpoint: string | undefined;
    if (engineId === 'local') {
      const started = await startLocalEngine();
      if (!started.ok) {
        const err = scrubSecrets(started.error);
        output.appendLine(err);
        if (showErrors) {
          void window.showErrorMessage(err, 'Install Local Engine').then((choice) => {
            if (choice) void commands.executeCommand(COMMANDS.engineSetup);
          });
        }
        publishRunChrome('error', myGen);
        return { ok: false, mode, focus, error: err };
      }
      sidecarEndpoint = started.endpoint;
    }
    if (signal.aborted) {
      publishRunChrome('stopped', myGen);
      return { ok: false, mode, focus, reason: 'aborted', error: 'aborted' };
    }

    const deps: RunDeps = {
      secrets: {
        getProKey: async () => {
          const k = await secretStore.getProKey();
          return k || (process.env.AXIS_PRO_KEY || undefined);
        },
        getWorkerKey: async () => {
          const k = await secretStore.getWorkerKey();
          return k || (process.env.AXIS_WORKER_KEY || undefined);
        },
      },
      endpoint,
      allowRemote: settings.allowRemote,
      pyodideAllowed: settings.allowPyodide,
      runPyodide: settings.allowPyodide && pyodideCalc
        ? (req) => pyodideCalc!.run(true, req)
        : undefined,
      runLocal: sidecarEndpoint
        ? (req) =>
            postEngineRun({
              endpoint: sidecarEndpoint,
              script: req.script,
              bars: req.bars,
              mode: req.mode,
              symbol: req.symbol,
              inputs: req.inputs,
              timeframe: req.timeframe,
              fromBar: req.fromBar,
              toBar: req.toBar,
              libraries: req.libraries,
              allowRemote: false,
              signal: req.signal,
              timeoutMs: 120_000,
            })
        : undefined,
      bus: { notifyChart },
      output: {
        appendLine(line: string) {
          output.appendLine(scrubSecrets(line));
        },
      },
      diagnostics: {
        set: (_uri, _items) => {
          // diagnostics stripped in lightweight core (errors still logged to output)
        },
      },
      profiler,
    };

    const outcome = await runOrch.run(
      {
        script,
        uri: pinePath ? Uri.file(pinePath).toString() : "untitled:axis-chart",
        mode: runMode,
        focus,
        bars: ctx.bars,
        seriesKey: ctx.seriesKey,
        engineId: ctx.engineId,
        baseSeq: ctx.seq,
        signal,
        inputs: opts.inputs ?? ctx.inputs,
        timeframe: ctx.timeframe,
        fromBar: ctx.fromBar,
        toBar: ctx.toBar,
        libraries: librariesForRun.libraries,
      },
      deps,
    );
    if (deactivated) {
      return { ok: false, mode: runMode, focus, reason: 'aborted', error: 'aborted' };
    }

    if (outcome.ok) {
      try {
        rememberBarDebugLaunch(
          launchFromRun(ctx.bars, outcome.result.series, pinePath || undefined),
        );
      } catch {
        // debug snapshot is best-effort
      }
      publishRunChrome('ok', myGen);
      return {
        ok: true,
        mode: runMode,
        focus,
        epoch: outcome.epoch,
        runId: outcome.runId,
      };
    }
    if (outcome.reason === 'stale') {
      publishRunChrome('idle', myGen);
      return { ok: false, mode: runMode, focus, reason: 'stale', epoch: outcome.epoch };
    }
    if (outcome.reason === 'aborted') {
      publishRunChrome('stopped', myGen);
      return {
        ok: false,
        mode: runMode,
        focus,
        reason: 'aborted',
        epoch: outcome.epoch,
        error: 'aborted',
      };
    }
    const err = scrubSecrets(outcome.error || 'AXIS run failed');
    if (showErrors) void window.showErrorMessage(err);
    publishRunChrome('error', myGen);
    return {
      ok: false,
      mode: runMode,
      focus,
      reason: 'error',
      epoch: outcome.epoch,
      error: err,
    };
  } catch (e) {
    const message = errorMessage(e);
    const err = scrubSecrets(`AXIS: Run Script failed: ${message}`);
    runOutput?.appendLine(err);
    if (showErrors) void window.showErrorMessage(err);
    if (markedRunning) publishRunChrome('error', myGen);
    return { ok: false, mode, focus, error: err };
  } finally {
    if (markedRunning && (deactivated || runGuard.isCurrent(myGen))) {
      setRunRunning(false);
    }
  }
}

/** Trust-the-trade: seek last/selected trade bar and return a scrubbed inspect payload. */
async function inspectTradeCommand(barIndexArg?: unknown): Promise<Record<string, unknown>> {
  const lasts = listLastChartFulls();
  const latest = lasts.length > 0 ? lasts[lasts.length - 1] : undefined;
  const strategy = latest?.payload.strategy;
  const lookahead = latest?.payload.lookahead;
  const adapterRaw = workspace.getConfiguration('axis.debug').get<string>('adapter', 'inline');
  const adapter = adapterRaw === 'executable' ? 'executable' : 'inline';

  if (typeof barIndexArg === 'number' && Number.isFinite(barIndexArg)) {
    rememberSelectedBar(Math.trunc(barIndexArg), { strategy });
    await barDebug?.seekToBar(Math.trunc(barIndexArg));
  } else {
    const last = lastSelectedTrade();
    if (!last) {
      void window.showInformationMessage(
        'AXIS: Click a strategy trade first (or pass a bar index). Run a strategy, then click a row.',
      );
      return buildInspectTradePayload({ adapter, strategy, lookahead });
    }
    await barDebug?.seekToBar(last.barIndex);
  }

  const payload = buildInspectTradePayload({ adapter, strategy, lookahead });
  if (payload.available && typeof payload.barIndex === 'number') {
    void window.showInformationMessage(
      `AXIS: Inspecting bar ${payload.barIndex}${payload.trade?.kind ? ` (${payload.trade.kind})` : ''}. Check Variables for Bar/Series.`,
    );
  }
  return payload;
}

/** Reveal a contributed view by id (`<viewId>.focus` is generated by VS Code). */
async function revealViewCommand(viewId: string): Promise<void> {
  try {
    await commands.executeCommand(`${viewId}.focus`);
  } catch (error) {
    logWarn(`AXIS: could not reveal ${viewId}: ${String(error)}`);
  }
}

/** True when the document is a Pine script we can rewrite (language id or file extension). */
function isPineTextDocument(doc: TextDocument): boolean {
  return (
    doc.languageId === PINE_LANGUAGE_ID ||
    (doc.uri.scheme === 'file' && isPineFilePath(doc.uri.fsPath))
  );
}

/** Plot series names from the last successful run's `chart.full`, if any. */
function lastRunSeriesNames(): string[] | undefined {
  try {
    const { full } = getLatestRunResults();
    const series = full?.payload.series;
    if (!isPlainObject(series)) return undefined;
    const names = Object.keys(series).filter((k) => k.length > 0 && !k.startsWith('__'));
    return names.length > 0 ? names : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Insert missing Pine type1 (series/simple/const) and type2 (int/float/…)
 * qualifiers on untyped `name = expr` bindings in the active Pine editor.
 * Mirrors the AXIS PWA editor action. Lines inside comments/strings are left
 * alone; `:=` reassignments and already-typed declarations are untouched.
 * The rewrite is line-local, so cursor offsets are mapped through the edits.
 */
async function addTypeDeclarationsCommand(): Promise<void> {
  const editor = window.activeTextEditor;
  const doc = editor?.document;
  if (!editor || !doc || !isPineTextDocument(doc)) {
    void window.showInformationMessage(
      'AXIS: Open a Pine script (.pine/.pyne) to add type declarations.',
    );
    return;
  }
  const source = doc.getText();
  const { source: next, changed, edits } = addMissingTypeDeclarations(source, {
    seriesNames: lastRunSeriesNames(),
  });
  if (changed === 0 || next === source) {
    void window.showInformationMessage('AXIS: No missing type declarations.');
    return;
  }
  const edit = new WorkspaceEdit();
  for (const e of edits) {
    const line = e.line - 1;
    edit.replace(doc.uri, new Range(line, 0, line, e.before.length), e.after);
  }
  const byLine = new Map(edits.map((e) => [e.line - 1, e] as const));
  const mapPos = (pos: Position): Position => {
    const e = byLine.get(pos.line);
    if (!e) return pos;
    return new Position(pos.line, mapColumnThroughLineEdit(e.before, e.after, pos.character));
  };
  const selections = editor.selections.map((sel) => new Selection(mapPos(sel.anchor), mapPos(sel.active)));
  let applied = false;
  try {
    applied = await workspace.applyEdit(edit);
  } catch (error) {
    logWarn(`AXIS: add type declarations failed: ${errorMessage(error)}`);
  }
  if (!applied) {
    void window.showErrorMessage('AXIS: Could not apply type declarations.');
    return;
  }
  // Line count is unchanged, so the mapped selections stay valid.
  editor.selections = selections;
  void window.showInformationMessage(
    `AXIS: Added type declarations on ${changed} line${changed === 1 ? '' : 's'}.`,
  );
}

/** Copy the latest strategy trades to the clipboard as CSV. */
async function copyStrategyCsvCommand(): Promise<void> {
  const { strategy } = getLatestRunResults();
  const trades = strategy?.trades ?? [];
  if (trades.length === 0) {
    void window.showInformationMessage('AXIS: no strategy trades to copy yet — run a strategy first.');
    return;
  }
  const csv = strategyTradesCsv(trades);
  try {
    await env.clipboard.writeText(csv);
    void window.showInformationMessage(
      `AXIS: copied ${trades.length} trade${trades.length === 1 ? '' : 's'} as CSV.`,
    );
  } catch (error) {
    logWarn(`AXIS: clipboard write failed: ${String(error)}`);
    void window.showErrorMessage('AXIS: could not write the trades CSV to the clipboard.');
  }
}

async function compareEnginesCommand(showErrors = true): Promise<Record<string, unknown>> {
  return compareEnginesCore({ showErrors });
}

/**
 * Same script + same bars on two engines; paint primary (or secondary) + divergence markers.
 * Returns a scrubbed summary suitable for Copilot tools.
 */
async function compareEnginesCore(opts: {
  showErrors: boolean;
  token?: CancellationToken;
}): Promise<Record<string, unknown>> {
  const { showErrors } = opts;
  if (deactivated) {
    return { ok: false, error: 'AXIS IDE deactivated' };
  }
  if (!pyneLanguageInstalled()) {
    const err =
      'AXIS: PYNE Language Support (hoox-sh.pyne) is not installed. Hover/diagnostics will be dead until you install it.';
    if (showErrors) warnIfPyneBelowRecommended();
    return { ok: false, error: err };
  }
  let myGen = 0;
  let markedRunning = false;
  try {
    const activeDoc = window.activeTextEditor?.document;
    // A focused chart is a custom editor: resolve its coupled script instead
    // of failing with "no Pine editor".
    const chartUri = activeDoc ? undefined : activeChartUri();
    const chartDoc = chartUri ? openChartDocumentData(chartUri) : undefined;
    const chartSource =
      chartUri && chartDoc ? resolveChartScriptSource(chartDoc, chartUri.fsPath) : undefined;
    const pineDoc =
      activeDoc &&
      (activeDoc.languageId === PINE_LANGUAGE_ID ||
        (activeDoc.uri.scheme === 'file' && isPineFilePath(activeDoc.uri.fsPath)))
        ? activeDoc
        : undefined;
    if (!pineDoc && !(chartSource && isPineFilePath(chartSource.path))) {
      const err = chartUri ? RUN_NO_CHART_SCRIPT_MESSAGE : RUN_NO_PINE_MESSAGE;
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, error: err };
    }
    const script = pineDoc ? pineDoc.getText() : (chartSource?.text ?? '');
    if (script.trim().length === 0) {
      if (showErrors) void window.showErrorMessage(RUN_EMPTY_PINE_MESSAGE);
      return { ok: false, error: RUN_EMPTY_PINE_MESSAGE };
    }
    if (!secrets || !orchestrator || !runOutput) {
      const err = 'AXIS: Compare Engines is not ready (activate incomplete).';
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, error: err };
    }
    const secretStore = secrets;
    const runOrch = orchestrator;
    const output = runOutput;

    const settings = readEngineSettings();
    const localCmd =
      String(settings.localCommand ?? '').trim() || LOCAL_ENGINE_DEFAULT_COMMAND;
    const pair = pickComparePair({
      allowPyodide: settings.allowPyodide === true,
      localReady:
        localEngineProvisioned() || localCmd !== LOCAL_ENGINE_DEFAULT_COMMAND,
    });
    if (!pair.ok) {
      const err = scrubSecrets(pair.error);
      output.appendLine(err);
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, error: err };
    }

    const pinePath =
      pineDoc?.uri.scheme === 'file' ? pineDoc.uri.fsPath : (chartSource?.path ?? '');
    if (pineDoc && pinePath) {
      try {
        await ensureSiblingChart(pinePath, pineDoc, true);
      } catch {
        // compare still proceeds
      }
    }
    let chartJson: string | null = null;
    if (chartDoc) {
      try {
        chartJson = JSON.stringify(chartDoc);
      } catch {
        chartJson = null;
      }
    } else if (pinePath) {
      chartJson = await readSiblingChartJson(pinePath);
    }
    if (deactivated) return { ok: false, reason: 'aborted', error: 'aborted' };

    const endpointCheck = checkEngineEndpoint(settings.endpoint, {
      allowRemote: settings.allowRemote,
    });
    if (!endpointCheck.ok) {
      const err = scrubSecrets(endpointCheck.error);
      output.appendLine(err);
      if (showErrors) void window.showErrorMessage(err);
      return { ok: false, error: err };
    }
    const endpoint = endpointCheck.endpoint;

    // Compare always runs one side on the hosted engine; ask once per host.
    const consent = await ensureHostedConsent(endpoint, true);
    if (consent !== 'run') {
      return { ok: false, reason: 'aborted', error: 'aborted' };
    }

    const signal = beginCommandAbort();
    myGen = runGuard.bump();
    markedRunning = true;
    setRunRunning(true);
    publishRunChrome('running', myGen);
    const token = opts.token;
    if (token) {
      if (token.isCancellationRequested) {
        try {
          commandAbort?.abort();
        } catch {}
        publishRunChrome('stopped', myGen);
        return { ok: false, reason: 'aborted', error: 'aborted' };
      }
      token.onCancellationRequested(() => {
        try {
          commandAbort?.abort();
        } catch {}
      });
    }

    const resolved = await resolveRunContext(chartJson, {
      historyBarsSetting: settings.historyBarsSetting,
      engineId: pair.primary,
      activeEngineId: undefined,
      endpoint,
      useMockBars: settings.useMockBars,
      datafeedSource: settings.datafeedSource,
      defaultExchange: settings.datafeedExchange,
      signal,
      chartDir: pinePath ? joinPath(pinePath, '..') : undefined,
      workspaceRoot: workspace.workspaceFolders?.[0]?.uri.fsPath,
      scriptSource: script,
    });
    if (deactivated) return { ok: false, reason: 'aborted', error: 'aborted' };
    if (!resolved.ok) {
      if (resolved.reason === 'aborted') {
        publishRunChrome('stopped', myGen);
        return { ok: false, reason: 'aborted', error: 'aborted' };
      }
      const err = scrubSecrets(resolved.error);
      output.appendLine(err);
      if (showErrors) void window.showErrorMessage(err);
      publishRunChrome('error', myGen);
      return { ok: false, error: err };
    }
    const ctx = resolved.ctx;
    const runMode: RunMode = ctx.mode || 'auto';
    const inputs = ctx.inputs;
    const allowed = await allowConfirmedRun(script, inputs);
    if (!allowed) {
      publishRunChrome('stopped', myGen);
      return { ok: false, reason: 'aborted', error: 'aborted' };
    }

    output.appendLine(
      scrubSecrets(
        `compare start engines=${pair.primary}+${pair.secondary} series=${ctx.seriesKey} bars=${ctx.bars.length}`,
      ),
    );

    let sidecarEndpoint: string | undefined;
    if (pair.secondary === 'local' || pair.primary === 'local') {
      const started = await startLocalEngine();
      if (!started.ok) {
        const err = scrubSecrets(started.error);
        output.appendLine(err);
        if (showErrors) {
          void window.showErrorMessage(err, 'Install Local Engine').then((choice) => {
            if (choice) void commands.executeCommand(COMMANDS.engineSetup);
          });
        }
        publishRunChrome('error', myGen);
        return { ok: false, error: err };
      }
      sidecarEndpoint = started.endpoint;
    }
    if (signal.aborted) {
      publishRunChrome('stopped', myGen);
      return { ok: false, reason: 'aborted', error: 'aborted' };
    }

    const runOne = async (engineId: typeof pair.primary): Promise<EngineRunResult> => {
      if (engineId === 'pyodide') {
        if (!settings.allowPyodide || !pyodideCalc) {
          return {
            status: 'error',
            plots: [],
            series: {},
            events: [],
            error: 'AXIS Pyodide calculator is off or not ready.',
            diagnostics: [],
            meta: { transport: 'rest' },
          };
        }
        return pyodideCalc.run(
          true,
          pyodideCompareRunRequest({
            script,
            bars: ctx.bars,
            mode: runMode,
            signal,
            inputs,
            timeframe: ctx.timeframe,
            fromBar: ctx.fromBar,
            toBar: ctx.toBar,
          }),
        );
      }
      if (engineId === 'local') {
        if (!sidecarEndpoint) {
          return {
            status: 'error',
            plots: [],
            series: {},
            events: [],
            error: 'AXIS local engine is not ready.',
            diagnostics: [],
            meta: { transport: 'rest' },
          };
        }
        return postEngineRun({
          endpoint: sidecarEndpoint,
          script,
          bars: ctx.bars,
          mode: runMode,
          symbol: ctx.doc.symbol,
          inputs,
          timeframe: ctx.timeframe,
          fromBar: ctx.fromBar,
          toBar: ctx.toBar,
          allowRemote: false,
          signal,
          timeoutMs: 120_000,
        });
      }
      const rawPro = await secretStore.getProKey();
      const rawWorker = await secretStore.getWorkerKey();
      const workerKey = typeof rawWorker === 'string' ? rawWorker.trim() : '';
      const proKey = typeof rawPro === 'string' ? rawPro.trim() : '';
      const envKey = process.env.AXIS_WORKER_KEY || process.env.AXIS_PRO_KEY;
      const apiKey = workerKey || proKey || (typeof envKey === 'string' ? envKey : undefined);
      return postEngineRun({
        endpoint,
        script,
        bars: ctx.bars,
        mode: runMode,
        symbol: ctx.doc.symbol,
        apiKey: typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : undefined,
        allowRemote: settings.allowRemote,
        signal,
        inputs,
        timeframe: ctx.timeframe,
        fromBar: ctx.fromBar,
        toBar: ctx.toBar,
      });
    };

    const [resultA, resultB] = await Promise.all([
      runOne(pair.primary),
      runOne(pair.secondary),
    ]);
    if (deactivated || signal.aborted) {
      publishRunChrome('stopped', myGen);
      return { ok: false, reason: 'aborted', error: 'aborted' };
    }

    const report = diffEngineResults(pair.primary, resultA, pair.secondary, resultB, {
      bars: ctx.bars,
      times: resultA.times ?? resultB.times,
    });
    const painted = pickPaintResult(resultA, resultB);
    const nextSeq = runOrch.advanceSeq(ctx.seq);
    const full = withDivergence(
      withLookahead(
        chartFullFromRunResult(painted.result, ctx.bars, nextSeq),
        scanPineLookahead(script),
      ),
      report,
    );
    notifyChart({ type: 'chart.full', payload: full, seriesKey: ctx.seriesKey });

    const summary = summarizeCompareReport(report);
    summary.paintFrom = painted.from;
    summary.seq = nextSeq;
    summary.seriesKey = scrubSecrets(ctx.seriesKey);
    summary.barsSource = ctx.barsSource;

    output.appendLine(
      scrubSecrets(
        `compare ok engines=${pair.primary}+${pair.secondary} divergences=${report.divergenceCount} seq=${nextSeq}`,
      ),
    );
    if (showErrors) {
      const msg =
        report.divergenceCount === 0
          ? `AXIS compare: ${pair.primary} vs ${pair.secondary} — no divergences (${ctx.bars.length} bars).`
          : `AXIS compare: ${pair.primary} vs ${pair.secondary} — ${report.divergenceCount} divergence(s) marked on chart.`;
      void window.showInformationMessage(msg);
    }
    publishRunChrome('ok', myGen);
    return summary;
  } catch (e) {
    const message = errorMessage(e);
    const err = scrubSecrets(`AXIS: Compare Engines failed: ${message}`);
    runOutput?.appendLine(err);
    if (showErrors) void window.showErrorMessage(err);
    if (markedRunning) publishRunChrome('error', myGen);
    return { ok: false, error: err };
  } finally {
    if (markedRunning && (deactivated || runGuard.isCurrent(myGen))) {
      setRunRunning(false);
    }
  }
}

async function openWalkthroughFixture(extensionPath: string): Promise<void> {
  const pine = Uri.file(joinPath(extensionPath, 'fixtures', 'orb.pine'));
  const chart = Uri.file(joinPath(extensionPath, 'fixtures', 'orb.axis.json'));
  if (!existsSync(pine.fsPath) || !existsSync(chart.fsPath)) {
    void window.showErrorMessage('AXIS walkthrough fixtures are missing from this install.');
    return;
  }
  await window.showTextDocument(pine, { preview: false, viewColumn: ViewColumn.One });
  await commands.executeCommand('vscode.openWith', chart, CHART_VIEW_TYPE, ViewColumn.Beside);
}

function pyneLanguageInstalled(): boolean {
  try {
    return Boolean(extensions.getExtension(PYNE_EXT_ID));
  } catch {
    return false;
  }
}

function warnIfPyneBelowRecommended(): void {
  if (deactivated) return;
  if (pyneLanguageInstalled()) return;
  logWarn(`Required dependency ${PYNE_EXT_ID} is not installed.`);
  void window
    .showErrorMessage(
      'AXIS needs PYNE Language Support (hoox-sh.pyne) for hover, diagnostics, and .pine/.pyne. Install PYNE, then reload.',
      'Install PYNE',
    )
    .then((pick) => {
      if (pick !== 'Install PYNE' || deactivated) return;
      return commands.executeCommand('workbench.extensions.installExtension', PYNE_EXT_ID);
    });
}

async function promptAndSetProKey(): Promise<string | undefined> {
  if (deactivated || !secrets) return undefined;
  const raw = await window.showInputBox({
    ...proKeyPromptCopy(),
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => {
      const t = value.trim();
      if (!t) return null;
      const r = validateProKey(t);
      return r.ok ? null : r.error;
    },
  });
  if (deactivated || raw === undefined || !secrets) return undefined;
  try {
    const result = await secrets.setProKey(raw);
    if (!result.ok) {
      void window.showErrorMessage(result.error);
      return result.error;
    }
    const cleared = raw.trim().length === 0;
    void window.showInformationMessage(
      cleared ? 'AXIS Pro key cleared (SecretStorage).' : 'AXIS Pro key saved (SecretStorage).',
    );
    proKeyPresentCache = undefined;
    void refreshDesk();
    return cleared ? 'cleared' : 'ok';
  } catch {
    void window.showErrorMessage(SECRET_STORE_ERROR);
    return SECRET_STORE_ERROR;
  }
}

async function promptAndSetWorkerKey(): Promise<string | undefined> {
  if (deactivated || !secrets) return undefined;
  const raw = await window.showInputBox({
    ...workerKeyPromptCopy(),
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => {
      const t = value.trim();
      if (!t) return null;
      const r = validateWorkerKey(t);
      return r.ok ? null : r.error;
    },
  });
  if (deactivated || raw === undefined || !secrets) return undefined;
  try {
    const result = await secrets.setWorkerKey(raw);
    if (!result.ok) {
      void window.showErrorMessage(result.error);
      return result.error;
    }
    const cleared = raw.trim().length === 0;
    void window.showInformationMessage(
      cleared ? 'AXIS Worker key cleared (SecretStorage).' : 'AXIS Worker key saved (SecretStorage).',
    );
    return cleared ? 'cleared' : 'ok';
  } catch {
    void window.showErrorMessage(SECRET_STORE_ERROR);
    return SECRET_STORE_ERROR;
  }
}

async function promptAndClearSecrets(): Promise<string | undefined> {
  if (deactivated || !secrets) return undefined;
  const confirm = await window.showWarningMessage(
    'Clear stored AXIS Worker and Pro API keys from SecretStorage?',
    { modal: true },
    'Clear',
  );
  if (deactivated || confirm !== 'Clear' || !secrets) return undefined;
  try {
    await secrets.clearWorkerAndProKeys();
    proKeyPresentCache = undefined;
    void window.showInformationMessage('AXIS Worker and Pro secrets cleared.');
    void refreshDesk();
    return 'cleared';
  } catch {
    void window.showErrorMessage(SECRET_STORE_ERROR);
    return SECRET_STORE_ERROR;
  }
}

/**
 * Column of an already-open chart tab, or undefined when the chart is not open.
 * Reusing the existing column keeps a source/chart side-by-side layout intact;
 * `ViewColumn.Active` is only the fallback for a chart that is not open yet.
 */
function findOpenChartColumn(target: Uri): ViewColumn | undefined {
  try {
    const key = target.toString();
    for (const group of window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (
          input instanceof TabInputCustom &&
          input.viewType === CHART_VIEW_TYPE &&
          input.uri.toString() === key
        ) {
          return group.viewColumn;
        }
        if (input instanceof TabInputText && input.uri.toString() === key) {
          return group.viewColumn;
        }
      }
    }
  } catch {
    // tab API unavailable
  }
  return undefined;
}

/** `axis.chart.openBeside` — default true: new charts split beside the script. */
function openChartBesideEnabled(): boolean {
  try {
    return workspace.getConfiguration('axis.chart').get<boolean>('openBeside', true) !== false;
  } catch {
    return true;
  }
}

/**
 * Open/reveal a chart. An already-open chart keeps its column (so an existing
 * source/chart split survives); a new chart opens beside the script unless
 * `axis.chart.openBeside` is false.
 */
async function revealChart(uri: Uri, preserveFocus: boolean): Promise<void> {
  const column = findOpenChartColumn(uri) ?? openChartColumn(openChartBesideEnabled());
  const opts = { ...openChartEditorOptions(preserveFocus), viewColumn: column };
  try {
    await commands.executeCommand('vscode.openWith', uri, CHART_VIEW_TYPE, opts);
    return;
  } catch {
    // fall through
  }
  await commands.executeCommand('vscode.open', uri, {
    viewColumn: column,
    preview: opts.preview,
    preserveFocus: opts.preserveFocus,
  });
}

async function ensureSiblingChart(
  pinePath: string,
  doc: TextDocument,
  preserveFocus: boolean,
): Promise<void> {
  const pineFileName =
    doc.uri.path.split('/').pop() ||
    doc.fileName.split(/[/\\]/).pop() ||
    'script.pyne';
  const location = chartSaveLocationSetting();
  const chartPath = chartPathForPineSetting(pinePath);
  if (!chartPath) return;
  const openFs = findOpenChartUri()?.fsPath;
  const reveal = resolveOpenChartReveal({
    siblingPath: chartPath,
    openChartFsPath: openFs,
  });
  const siblingUri = Uri.file(reveal.path);
  // Keep the script focused only when the chart will be visible beside it.
  // Same-group charts (or `openBeside: false`) must take focus to show paint.
  const chartColumn = findOpenChartColumn(siblingUri);
  const activeColumn = window.tabGroups.activeTabGroup.viewColumn;
  const chartBeside =
    chartColumn === undefined ? openChartBesideEnabled() : chartColumn !== activeColumn;
  const keepEditorFocus = preserveFocus && chartBeside;
  if (reveal.reuseExisting) {
    if (deactivated) return;
    // Already open beside the script: the run paints through the chart bus.
    // Do not reveal/focus it — that would move keyboard focus on every run.
    if (keepEditorFocus) return;
    await revealChart(siblingUri, false);
    return;
  }
  let exists = false;
  try {
    await workspace.fs.stat(siblingUri);
    exists = true;
  } catch {
    exists = false;
  }
  if (deactivated) return;
  let historyBarsSetting: number | undefined;
  try {
    const hb = workspace.getConfiguration('axis.chart').get<number>('historyBars');
    if (typeof hb === 'number' && Number.isFinite(hb)) historyBarsSetting = hb;
  } catch {
    historyBarsSetting = undefined;
  }
  const exchange = readEngineSettings().datafeedExchange;
  const pick = readChartPickSettings();
  const plan = planChartOpen({
    pinePath,
    pineFileName,
    chartExists: exists,
    chartPath,
    historyBarsSetting,
    exchange,
    symbol: pick.symbol,
    interval: pick.interval,
    barsPath: pick.barsPath,
    location,
  });
  if (!plan.ok) return;
  if (plan.writeBytes) {
    await workspace.fs.createDirectory(Uri.file(dirnamePath(siblingUri.fsPath)));
    await workspace.fs.writeFile(siblingUri, plan.writeBytes);
  }
  if (deactivated) return;
  await revealChart(siblingUri, keepEditorFocus);
}

async function openChartCommand(): Promise<string | undefined> {
  if (deactivated) return undefined;
  try {
    // A focused chart is already "open"; reveal it instead of asking for a Pine editor.
    const focusedChart = activeChartUri();
    if (focusedChart) {
      await revealChart(focusedChart, false);
      return focusedChart.toString();
    }
    const editor = window.activeTextEditor;
    const doc = editor?.document;
    const fsPath = doc?.uri?.fsPath ?? '';
    const langOk = doc?.languageId === PINE_LANGUAGE_ID;
    const pathOk = isPineFilePath(fsPath);
    if (doc?.uri.scheme !== 'file' || (!langOk && !pathOk)) {
      void window.showErrorMessage(OPEN_CHART_NO_PINE_MESSAGE);
      return OPEN_CHART_NO_PINE_MESSAGE;
    }

    await ensureSiblingChart(fsPath, doc, false);
    const chartPath = chartPathForPineSetting(fsPath);
    void refreshDesk();
    return chartPath ? Uri.file(chartPath).toString() : undefined;
  } catch (e) {
    const message = errorMessage(e);
    const err = `AXIS: Open Chart failed: ${message}`;
    void window.showErrorMessage(err);
    return err;
  }
}

async function pickDataCommand(): Promise<string | undefined> {
  if (deactivated) return undefined;
  try {
    const editor = window.activeTextEditor;
    const doc = editor?.document;
    // A focused chart is a custom editor, so activeTextEditor is undefined.
    // Treat the visible chart as the target instead of only saving defaults.
    const focusedChart = doc ? undefined : activeChartUri();
    const classified = resolvePickDataTarget({
      activeEditor: doc
        ? { scheme: doc.uri.scheme, fsPath: doc.uri.fsPath ?? '', languageId: doc.languageId }
        : undefined,
      activeChart: focusedChart
        ? { scheme: focusedChart.scheme, fsPath: focusedChart.fsPath }
        : undefined,
    });

    let chartPath: string | undefined;
    let chartDoc: AxisChartDocV1 | undefined;
    if (classified.kind === 'pine' && doc) {
      await ensureSiblingChart(classified.pinePath, doc, true);
      const chartPathNew = chartPathForPineSetting(classified.pinePath);
      if (!chartPathNew) {
        void window.showErrorMessage(OPEN_CHART_NO_PINE_MESSAGE);
        return OPEN_CHART_NO_PINE_MESSAGE;
      }
      chartPath = chartPathNew;
    } else if (classified.kind === 'chart') {
      chartPath = classified.chartPath;
    }

    if (chartPath) {
      const chartUri = Uri.file(chartPath);
      let diskText: string | null = null;
      try {
        const bytes = await workspace.fs.readFile(chartUri);
        diskText = new TextDecoder().decode(bytes);
      } catch {
        diskText = null;
      }
      const picked = resolveChartDocForPick(chartUri, diskText);
      if (!picked.ok) {
        const err = `AXIS: Pick Data failed: ${picked.error}`;
        void window.showErrorMessage(err);
        return err;
      }
      chartDoc = picked.doc;
    }

    const saved = chartDoc ? undefined : readChartPickSettings();
    const seedSymbol = fallbackPickSymbol(chartDoc?.symbol || saved?.symbol);
    const seedInterval = fallbackPickInterval(chartDoc?.interval || saved?.interval);
    const seedBars = chartDoc?.barsPath || saved?.barsPath || '';

    const symbol = await window.showInputBox({
      title: DATA_PICK_COPY.symbolTitle,
      prompt: DATA_PICK_COPY.symbolPrompt,
      placeHolder: 'BTC/USDT',
      value: seedSymbol,
      ignoreFocusOut: true,
    });
    if (deactivated || symbol === undefined) return 'cancelled';

    const tfPick = await window.showQuickPick(
      DATA_TIMEFRAME_CHOICES.map((item) => ({
        label: item.label,
        description: item.description,
      })),
      {
        title: DATA_PICK_COPY.timeframeTitle,
        placeHolder: seedInterval || DATA_PICK_COPY.timeframePlaceholder,
        ignoreFocusOut: true,
      },
    );
    if (deactivated || !tfPick || !isDataTimeframe(tfPick.label)) return 'cancelled';
    let tf = tfPick.label;

    const workspaceRoot = workspace.workspaceFolders?.[0]?.uri.fsPath;
    const barsMode = await window.showQuickPick(
      dataSourceChoices({ barsPath: seedBars }),
      {
        title: DATA_PICK_COPY.sourceTitle,
        placeHolder: DATA_PICK_COPY.sourcePlaceholder,
        ignoreFocusOut: true,
      },
    );
    if (deactivated || !barsMode) return 'cancelled';

    // The timeframe is picked before the source; Coinbase has no 4h bucket.
    let sourceId = barsMode.id;
    if (!timeframeSupportedByExchange(sourceId, tf)) {
      const choice = await window.showWarningMessage(
        'Coinbase does not offer 4h candles.',
        { modal: true, detail: 'Use 1h on Coinbase, switch to Bybit, or cancel.' },
        'Use 1h',
        'Switch to Bybit',
        'Cancel',
      );
      if (deactivated || choice === undefined || choice === 'Cancel') return 'cancelled';
      if (choice === 'Use 1h') tf = '1h';
      else if (choice === 'Switch to Bybit') sourceId = 'bybit';
    }

    let barsPath = '';
    if (sourceId === 'csv') {
      const found = await workspace.findFiles(
        '**/*.csv',
        '**/{node_modules,.git,out,dist,coverage}/**',
        50,
      );
      const picks: Array<{ label: string; description: string; path: string | '__browse__' }> = [
        ...found.map((uri) => ({
          label: uri.fsPath.split(/[/\\]/).pop() || uri.fsPath,
          description: toStoredBarsPath(uri.fsPath, workspaceRoot),
          path: uri.fsPath,
        })),
        {
          label: DATA_PICK_COPY.csvBrowseLabel,
          description: DATA_PICK_COPY.csvBrowseDescription,
          path: '__browse__',
        },
      ];
      const filePick = await window.showQuickPick(picks, {
        title: DATA_PICK_COPY.csvTitle,
        placeHolder: 'Choose a CSV of candles',
        ignoreFocusOut: true,
      });
      if (deactivated || !filePick) return 'cancelled';
      let abs = filePick.path;
      if (abs === '__browse__') {
        const opened = await window.showOpenDialog({
          canSelectMany: false,
          filters: { CSV: ['csv'] },
          title: DATA_PICK_COPY.csvTitle,
        });
        if (deactivated || !opened?.[0]) return 'cancelled';
        abs = opened[0].fsPath;
      }
      if (!isCsvBarsPath(abs)) {
        const err = 'AXIS: Pick a .csv file. The path cannot contain "..".';
        void window.showErrorMessage(err);
        return err;
      }
      barsPath = toStoredBarsPath(abs, workspaceRoot);
    }

    const plan = planDataPickPersist({
      chartPath,
      symbol,
      interval: tf,
      source: sourceId,
      barsPath,
    });
    let summarySymbol = fallbackPickSymbol(symbol);
    let summaryInterval: string = tf;
    let summaryBars = barsPath;
    if (plan.chart && chartDoc && chartPath) {
      const nextDoc = applyDataPickToDoc(chartDoc, plan.chart.fields);
      const chartUri = Uri.file(chartPath);
      await workspace.fs.writeFile(
        chartUri,
        new TextEncoder().encode(serializeChartDocument(nextDoc)),
      );
      applyChartDocumentQuiet(chartUri, nextDoc);
      summarySymbol = nextDoc.symbol;
      summaryInterval = nextDoc.interval;
      summaryBars = nextDoc.barsPath;
    }
    await writeDataPickSettings(plan.settings);

    const sourceLabel = dataSourceLabel(sourceId, summaryBars);
    const summary = formatDataPickSummary(summarySymbol, summaryInterval, sourceLabel);
    void window.showInformationMessage(`AXIS: ${summary}`);
    void refreshDesk();
    return summary;
  } catch (e) {
    const message = errorMessage(e);
    const err = `AXIS: Pick Data failed: ${message}`;
    void window.showErrorMessage(err);
    return err;
  }
}

/**
 * VS Code-backed `StatusbarHost` for `AxisStatusbar`. Lives in the host so
 * `src/statusbar.ts` stays free of runtime `vscode` imports (unit-testable).
 */
function makeStatusbarHost(): StatusbarHost {
  return {
    readEnabled: () =>
      workspace
        .getConfiguration('axis')
        .get<boolean>('statusbar.enabled', true) === true,
    writeEnabled: async (enabled: boolean) =>
      workspace
        .getConfiguration('axis')
        .update('statusbar.enabled', enabled, ConfigurationTarget.Global),
    createItem: (alignment: unknown, priority: number) =>
      window.createStatusBarItem(alignment as StatusBarAlignment, priority),
    registerCommand: (id: string, fn: () => unknown) =>
      commands.registerCommand(id, fn),
    runCommand: async (id: string, ...args: unknown[]) =>
      commands.executeCommand(id, ...args),
    pick: async (items, options) =>
      window.showQuickPick(items, { title: options.title }),
  };
}

/**
 * Extension activation entry point. Wires up secret storage, the chart editor
 * provider, the `axis.desk` activity-bar desk, Post language support, status bar,
 * and the Copilot language-model tools (`runScript`, `compareEngines`, etc.).
 * Registers all `axis.*` commands and starts the hot-reload watcher for coupled
 * Pine saves.
 */
export function activate(context: ExtensionContext): void {
  // Instrumented for the Extension Host profiler (Performance: measures are
  // named `axis:activate`); the duration is also logged to the AXIS Run output.
  const activateStarted = performance.now();
  performance.mark('axis:activate/start');
  deactivated = false;
  extensionContext = context;

  secrets = new AxisSecretStorage(context.secrets);
  context.subscriptions.push(
    context.secrets.onDidChange((event) => {
      if (event.key !== SECRET_SLOTS.engineServerApiKey) return;
      proKeyPresentCache = undefined;
      void refreshDesk();
    }),
  );
  orchestrator = new RunOrchestrator();
  profiler = new Profiler(readProfilerEnabled);
  const cacheDir = context.globalStorageUri
    ? Uri.joinPath(context.globalStorageUri, 'pyodide', LOCAL_PYODIDE_VERSION).fsPath
    : '';
  const bundledDir = Uri.joinPath(context.extensionUri, ...PYODIDE_BUNDLE_PARTS).fsPath;
  pyodideCalc = createPyodideCalculator({
    load: async (indexURL) => {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');
      const { pathToFileURL: toUrl } = await import('node:url');
      // Local: bundled Pyodide + read-only VSIX copy with CDN fallback and a
      // boot-level timeout in pyodide-calculator (PYODIDE_LOAD_TIMEOUT_MS).
      // Remote's per-fetch 20s AbortSignal is subsumed by that boot timeout.
      return loadPyodideRuntime(
        { cacheDir, bundledDir, downloadBase: indexURL },
        {
          fetchImpl: (url) => fetch(url),
          mkdir: async (dir) => {
            await fs.mkdir(dir, { recursive: true });
          },
          writeFile: (filePath, data) => fs.writeFile(filePath, data),
          importModule: (fileUrl) => import(fileUrl),
          joinPath: (...parts) => path.join(...parts),
          toFileUrl: (fsPath) => toUrl(fsPath).href,
          exists: async (filePath) => {
            try {
              await fs.access(filePath);
              return true;
            } catch {
              return false;
            }
          },
          log: (message) => logInfo(message),
        },
      );
    },
    install: async (py) => {
      const fs = await import('node:fs/promises');
      const wheelUrl = readEngineSettings().pyodideWheelUrl;
      const assets = resolvePyodideAssets({
        extensionRoot: context.extensionPath,
        cwd: process.cwd(),
        wheelUrl,
        exist: existsSync,
        joinPath,
        toFileUrl: (fsPath) => pathToFileURL(fsPath).href,
      });
      if (!assets.ok) throw new Error(assets.missing);
      let runtimeSource = '';
      if (assets.runtimePath) {
        runtimeSource = await fs.readFile(assets.runtimePath, 'utf8');
      }
      await installPynescriptRuntime(py, {
        wheelUrl: assets.wheelUrl,
        antlrUrl: assets.antlrUrl,
        runtimeSource,
      });
    },
  });

  runOutput = window.createOutputChannel(RUN_OUTPUT_CHANNEL_NAME);
  context.subscriptions.push(runOutput);

  engineStatusBar = window.createStatusBarItem(StatusBarAlignment.Right, 90);
  engineStatusBar.command = COMMANDS.engineMenu;
  context.subscriptions.push(engineStatusBar);
  refreshEngineStatusBar();
  context.subscriptions.push(
    workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('axis.engine')) refreshEngineStatusBar();
      if (
        event.affectsConfiguration('axis.engine') ||
        event.affectsConfiguration('axis.chart') ||
        event.affectsConfiguration('axis.datafeed')
      ) {
        void refreshDesk();
      }
    }),
  );
  setLogSink((level, message) => {
    const line = `[${level}] ${message}`;
    try {
      appendRunLine(line);
    } catch {}
    if (level === 'error') console.error(`[axis] ${scrubSecrets(message)}`);
    else if (level === 'warn') console.warn(`[axis] ${scrubSecrets(message)}`);
  });

  // Register chart editor (core)
  context.subscriptions.push(
    registerChartEditorProvider(context, {
      onStopRun: () => {
        stopRunCommand();
      },
      onApplyInputs: (titleMap, chartDoc) => {
        // Chart-bound rerun: the chart editor is focused, so the active-editor
        // path would find no Pine document. Resolve this chart's script and
        // serialize THIS chart so bars/seriesKey come from the same document.
        let chartJson: string | undefined;
        try {
          chartJson = JSON.stringify(chartDoc.documentData);
        } catch {
          chartJson = undefined;
        }
        void runScriptCore({
          mode: 'auto',
          focus: false,
          showErrors: true,
          inputs: titleMap,
          scriptSource: chartScriptCandidate(chartDoc),
          chartJson,
        });
      },
      onBarBreakpoint: (barIndex) => {
        barDebug?.toggleBarBreakpoint(barIndex);
      },
      onSelectTrade: (barIndex) => {
        const lasts = listLastChartFulls();
        const latest = lasts.length > 0 ? lasts[lasts.length - 1] : undefined;
        rememberSelectedBar(barIndex, { strategy: latest?.payload.strategy });
        void barDebug?.seekToBar(barIndex);
      },
      onDidSaveChart: () => {
        void refreshDesk();
      },
      profiler,
    }),
  );
  barDebug = registerAxisBarDebugger(context, { profiler });
  context.subscriptions.push({ dispose: () => barDebug?.dispose() });

  context.subscriptions.push(
    commands.registerCommand(COMMANDS.openChart, () => openChartCommand()),
    commands.registerCommand(COMMANDS.runScript, () => runScriptCommand(true)),
    commands.registerCommand(COMMANDS.runScriptSilent, () => runScriptCommand(false)),
    commands.registerCommand(COMMANDS.compareEngines, () => compareEnginesCommand(true)),
    commands.registerCommand(COMMANDS.setProKey, () => promptAndSetProKey()),
    commands.registerCommand(COMMANDS.setWorkerKey, () => promptAndSetWorkerKey()),
    commands.registerCommand(COMMANDS.clearSecrets, () => promptAndClearSecrets()),
    commands.registerCommand(COMMANDS.stopRun, () => stopRunCommand()),
    commands.registerCommand(COMMANDS.showRunOutput, () => showRunOutputCommand()),
    commands.registerCommand(COMMANDS.pickData, () => pickDataCommand()),
    commands.registerCommand(COMMANDS.inspectTrade, (barIndex?: unknown) =>
      inspectTradeCommand(barIndex),
    ),
    commands.registerCommand(COMMANDS.debugStart, () => {
      const doc = window.activeTextEditor?.document;
      const pinePath =
        doc && doc.uri.scheme === 'file' && isPineFilePath(doc.uri.fsPath) ? doc.uri.fsPath : '';
      if (pinePath) {
        const last = lastBarDebugLaunch();
        rememberBarDebugLaunch({
          bars: last?.bars ?? [],
          series: last?.series,
          stopOnEntry: last?.stopOnEntry !== false,
          program: pinePath,
        });
      }
      return barDebug?.start();
    }),
    commands.registerCommand(COMMANDS.debugStepBar, () => barDebug?.stepBar()),
    commands.registerCommand(COMMANDS.debugToggleBarBreakpoint, () => {
      const session = barDebug?.session();
      if (!session) return false;
      // Route through the handle so executable adapter mode shows the info
      // message instead of toggling the orphaned in-process session.
      return barDebug?.toggleBarBreakpoint(session.currentBar) ?? false;
    }),
    commands.registerCommand(COMMANDS.openWalkthroughFixture, () =>
      openWalkthroughFixture(context.extensionPath),
    ),
    commands.registerCommand(COMMANDS.engineStart, () => engineStartCommand()),
    commands.registerCommand(COMMANDS.engineStop, () => engineStopCommand()),
    commands.registerCommand(COMMANDS.engineStatus, () => engineStatusCommand()),
    commands.registerCommand(COMMANDS.engineSetup, () => engineSetupCommand(context)),
    commands.registerCommand(START_COMMAND, () => {
      startPanel?.reveal();
    }),
    commands.registerCommand(COMMANDS.engineMenu, () => engineMenuCommand()),
    commands.registerCommand(COMMANDS.profilerShow, () => void profilerShowCommand()),
    commands.registerCommand(COMMANDS.profilerToggle, () => void profilerToggleCommand()),
    commands.registerCommand(COMMANDS.deskSelect, (choice?: unknown) => deskSelectCommand(choice)),
    commands.registerCommand(COMMANDS.postOpenPreview, (uri?: Uri) =>
      previewPanel?.revealActive(ViewColumn.Active, uri),
    ),
    commands.registerCommand(COMMANDS.postOpenPreviewToSide, (uri?: Uri) =>
      previewPanel?.revealActive(ViewColumn.Beside, uri),
    ),
    commands.registerCommand(COMMANDS.strategyShow, () => revealViewCommand('axis.strategy')),
    commands.registerCommand(COMMANDS.logsShow, () => revealViewCommand('axis.logs')),
    commands.registerCommand(COMMANDS.glyphsShow, () => revealViewCommand('axis.glyphs')),
    commands.registerCommand(COMMANDS.colorsShow, () => revealViewCommand('axis.colors')),
    commands.registerCommand(COMMANDS.postSaveVersion, () => savePostVersion()),
    commands.registerCommand(COMMANDS.postSetStatus, () => setPostStatus()),
    commands.registerCommand(COMMANDS.postChooseLayout, () => choosePostLayout()),
    commands.registerCommand(COMMANDS.postCreate, () => createPostPreview(previewPanel)),
    commands.registerCommand(COMMANDS.addTypeDeclarations, () => addTypeDeclarationsCommand()),
    commands.registerCommand(COMMANDS.logsClear, () => clearRunResultLogs()),
    commands.registerCommand(COMMANDS.strategyCopyCsv, () => copyStrategyCsvCommand()),
  );

  // AXIS IDE statusbar item (HOOX logo) with a click popup.
  const sbHost = makeStatusbarHost();
  statusbar = new AxisStatusbar(
    sbHost,
    Uri.file(context.asAbsolutePath('media/icon.png')),
  );
  context.subscriptions.push({ dispose: () => statusbar?.dispose() });
  const sb = statusbar;
  context.subscriptions.push(
    commands.registerCommand(STATUSBAR_COMMAND_TOGGLE, () => void sb?.toggle()),
    commands.registerCommand(STATUSBAR_COMMAND_POPUP, () => void sb?.showPopup()),
  );
  sb?.showIfEnabled();

  desk = new DeskSession();
  const session = desk;
  const unsubDesk = session.subscribe((snap) => {
    statusbar?.setSession(deskStatusText(snap), deskStatusTooltip(snap));
  });
  registerPostLanguage(context);
  context.subscriptions.push(
    { dispose: () => unsubDesk() },
    registerAxisDesk(session),
    ...registerRunPanes(),
    window.onDidChangeActiveTextEditor(() => {
      void refreshDesk();
    }),
    window.tabGroups.onDidChangeTabs(() => {
      void refreshDesk();
    }),
    workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.fsPath.toLowerCase().endsWith('.axis.json')) {
        void refreshDesk();
      }
    }),
    workspace.onDidSaveTextDocument((doc) => scheduleSaveHotReload(doc)),
  );
  void refreshDesk();

  startPanel = registerStartPanel(
    (card, panel) => applyStartChoice(card, panel),
    () => {
      if (shouldMarkStartSeen('dismiss')) {
        void context.globalState.update(START_SEEN_KEY, true);
      }
    },
  );
  const panel = startPanel;
  context.subscriptions.push({ dispose: () => panel.dispose() });
  previewPanel = new PreviewPanel();
  context.subscriptions.push({
    dispose: () => {
      previewPanel?.dispose();
      previewPanel = undefined;
    },
  });
  // Auto-reveal until a card finishes or the user skips. Closing the panel
  // without either must not permanently hide first-run.
  if (
    context.extensionMode !== ExtensionMode.Test &&
    context.globalState.get(START_SEEN_KEY) !== true
  ) {
    startPanel.reveal();
  }

  registerAxisLanguageModelTools(context, {
    readSettings: (): AxisSettingsSnapshot => {
      const s = readEngineSettings();
      return {
        engineMode: s.engineMode,
        engineEndpoint: s.endpoint,
        allowRemoteEndpoint: s.allowRemote,
        allowPyodide: s.allowPyodide,
        localCommand: s.localCommand,
        localPython: s.localPython,
        localPackage: s.localPackage,
        localAllowDownload: s.localAllowDownload,
        useMockBars: s.useMockBars,
        historyBars: s.historyBarsSetting,
        datafeedSource: s.datafeedSource,
        datafeedExchange: s.datafeedExchange,
        statusbarEnabled:
          workspace.getConfiguration('axis').get<boolean>('statusbar.enabled', true) === true,
        profilerEnabled: readProfilerEnabled(),
      };
    },
    secretsPresence: async () => {
      const store = secrets;
      if (!store) return { pro: 'missing' as const, worker: 'missing' as const };
      return {
        pro: (await store.hasProKey()) ? ('set' as const) : ('missing' as const),
        worker: (await store.hasWorkerKey()) ? ('set' as const) : ('missing' as const),
      };
    },
    engineStatus: async () => {
      const settings = readEngineSettings();
      const status = localEngine?.status() ?? { state: 'stopped' as const };
      const view = engineStatusView(status, settings.engineMode);
      return {
        mode: settings.engineMode,
        selected: selectedEngineId(settings),
        local: status,
        statusBar: view.show
          ? { text: view.text, tooltip: scrubSecrets(view.tooltip) }
          : null,
      };
    },
    runScript: async ({ focus, token }) =>
      runScriptCore({ mode: 'auto', focus, showErrors: focus, token }),
    compareEngines: async ({ token }) => compareEnginesCore({ showErrors: false, token }),
  });

  warnIfPyneBelowRecommended();
  performance.mark('axis:activate/end');
  performance.measure('axis:activate', 'axis:activate/start', 'axis:activate/end');
  const activateMs = Math.round(performance.now() - activateStarted);
  const ver = String(context.extension.packageJSON?.version ?? '');
  runOutput.appendLine(
    ver
      ? `AXIS IDE activated (lightweight core ${ver}) in ${activateMs}ms.`
      : `AXIS IDE activated (lightweight) in ${activateMs}ms.`,
  );
}

/** Extension deactivation: stops the hot-reload watcher and bumps the run guard. */
export function deactivate(): void {
  deactivated = true;
  runGuard.bump();
  if (saveHotReloadTimer) clearTimeout(saveHotReloadTimer);
  saveHotReloadTimer = undefined;
  pendingSaveHotReloads.clear();
  try {
    commandAbort?.abort();
  } catch {}
  commandAbort = undefined;
  try {
    orchestrator?.abortAll();
  } catch {}
  setRunRunning(false);
  setLogSink(null);
  runOutput = undefined;
  secrets = undefined;
  proKeyPresentCache = undefined;
  orchestrator = undefined;
  try {
    pyodideCalc?.reset();
  } catch {}
  pyodideCalc = undefined;
  try {
    localEngine?.stop();
  } catch {}
  localEngine = undefined;
  localEngineKey = '';
  try {
    engineStatusBar?.dispose();
  } catch {}
  engineStatusBar = undefined;
  extensionContext = undefined;
  barDebug = undefined;
  profiler = undefined;
  statusbar?.dispose();
  statusbar = undefined;
  desk = undefined;
  deskScriptName = '';
  try {
    startPanel?.dispose();
  } catch {
    // The panel may already be gone.
  }
  startPanel = undefined;
  try {
    previewPanel?.dispose();
  } catch {
    // The panel may already be gone.
  }
  previewPanel = undefined;
}
