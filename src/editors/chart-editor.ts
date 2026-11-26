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

import { existsSync } from 'node:fs';
import { dirname, join as joinPath } from 'node:path';
import {
  type CancellationToken,
  CancellationError,
  ColorThemeKind,
  type CustomDocument,
  type CustomDocumentBackup,
  type CustomDocumentBackupContext,
  type CustomDocumentContentChangeEvent,
  type CustomDocumentOpenContext,
  type CustomEditorProvider,
  type ExtensionContext,
  type Uri,
  type Webview,
  type WebviewPanel,
  EventEmitter,
  Uri as UriClass,
  ViewColumn,
  commands,
  window,
  workspace,
} from 'vscode';
import {
  CHART_HANDSHAKE_SEQ,
  CHART_HISTORY_SEQ,
  buildChartSession,
  buildSeriesKey,
  type ChartSessionSnapshot,
} from '../host/chart-session';

import { logError, logProtocolReject, logWarn } from '../host/logger';
import { resolveHistoryBars } from '../host/resolve-bars';
import { DEFAULT_VENUE_EXCHANGE, legacyDatafeedSource, normalizeVenueExchange } from '../host/venue-exchange';
import { encode, HOST_TO_VIEW } from '../protocol';
import { getLastChartFull, notifyChart, subscribeChartNotify } from '../run/chart-bus';
import { type Profiler } from '../run/profiler';
import { recordChartViewport } from '../run/run-context';
import {
  type AxisChartDocV1,
  CHART_VIEW_TYPE,
  defaultChartDocument,
  parseChartDocument,
  serializeChartDocument,
} from './chart-document';
import { applyChartInputs } from './apply-inputs';
import { resolveChartScriptSource } from '../host/script-source';
import { appendDrawingToDoc } from './chart-drawings';
import {
  ALLOW_PYODIDE_DEFAULT,
  isPyodideAllowed,
  isPyodideBundleComplete,
  PYODIDE_BUNDLE_PARTS,
  PYODIDE_CDN_INDEX,
} from '../host/pyodide-profile';
import { buildChartWebviewHtml } from './chart-html';
import { handleChartWebviewMessage } from './chart-messages';
import {
  OPEN_CHART_SOURCE_TOOL,
  PINE_LANGUAGE_ID,
  dirOfPath,
  isPineFilePath,
  resolveChartSourcePath,
  siblingPineCandidates,
} from '../host/open-chart';
import { errorMessage } from '../shared/guards';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Open custom-editor documents — data pick / open-source without a studio. */
const openChartDocuments = new Map<string, AxisChartDocument>();

/**
 * Apply a chart doc in-memory and refresh webviews without marking dirty
 * (caller already wrote the same bytes to disk).
 */
export function applyChartDocumentQuiet(uri: Uri, next: AxisChartDocV1): boolean {
  const doc = openChartDocuments.get(uri.toString());
  if (!doc) return false;
  doc.replaceQuiet(next);
  return true;
}

/** In-memory chart doc when this URI is open. Pick Data must start here, not from disk. */
export function openChartDocumentData(uri: { toString(): string }): AxisChartDocV1 | undefined {
  return openChartDocuments.get(uri.toString())?.documentData;
}

/**
 * Chart body for Pick Data. An open document wins over disk (unsaved drawings
 * and inputs). A missing file is a blank doc. Invalid JSON is an error — callers
 * must not write defaults over it.
 */
export function resolveChartDocForPick(
  uri: { toString(): string },
  diskText: string | null,
): { ok: true; doc: AxisChartDocV1 } | { ok: false; error: string } {
  const open = openChartDocuments.get(uri.toString());
  if (open) return { ok: true, doc: open.documentData };
  if (diskText === null) return { ok: true, doc: defaultChartDocument() };
  const parsed = parseChartDocument(diskText);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return { ok: true, doc: parsed.doc };
}

/** Basename for the desk script label. Non-Pine focus with no chart clears the sticky name. */
export function deskScriptLabel(input: {
  activePath: string;
  activeIsPine: boolean;
  chartOpen: boolean;
  chartSourcePath: string;
}): string {
  const base = (filePath: string): string => {
    const norm = String(filePath ?? '').replace(/\\/g, '/');
    const slash = norm.lastIndexOf('/');
    return slash >= 0 ? norm.slice(slash + 1) : norm;
  };
  if (input.activeIsPine && input.activePath && isPineFilePath(input.activePath)) {
    return base(input.activePath);
  }
  if (!input.chartOpen) return '';
  const source = input.chartSourcePath.trim();
  if (source && isPineFilePath(source)) return base(source);
  return '';
}

function themeBodyClass(kind: ColorThemeKind): string {
  switch (kind) {
    case ColorThemeKind.Light:
      return 'vscode-light';
    case ColorThemeKind.HighContrast:
      return 'vscode-high-contrast';
    case ColorThemeKind.HighContrastLight:
      return 'vscode-high-contrast-light';
    default:
      return 'vscode-dark';
  }
}

function bytesToString(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

function stringToBytes(text: string): Uint8Array {
  return textEncoder.encode(text);
}

function throwIfCancelled(cancellation: CancellationToken): void {
  if (cancellation.isCancellationRequested) {
    throw new CancellationError();
  }
}

/** Editable chart workspace document (`*.axis.json`). */
export class AxisChartDocument implements CustomDocument {
  private readonly _onDidDispose = new EventEmitter<void>();
  readonly onDidDispose = this._onDidDispose.event;

  private readonly _onDidChange =
    new EventEmitter<CustomDocumentContentChangeEvent<AxisChartDocument>>();
  /** Content-change dirty (no undo stack yet — KD-4 early path). */
  readonly onDidChange = this._onDidChange.event;

  /** Fired after revert/reload without marking dirty — webviews should refresh. */
  private readonly _onDidRefresh = new EventEmitter<AxisChartDocument>();
  readonly onDidRefresh = this._onDidRefresh.event;

  private _doc: AxisChartDocV1;
  private _uri: Uri;
  private _disposed = false;

  private constructor(uri: Uri, doc: AxisChartDocV1) {
    this._uri = uri;
    this._doc = doc;
  }

  get uri(): Uri {
    return this._uri;
  }

  /**
   * Point this document at `destination` after a successful Save As.
   * Backup writes must not call this — they keep the live URI.
   */
  retarget(destination: Uri): void {
    const prev = this._uri.toString();
    const next = destination.toString();
    if (prev === next) return;
    if (openChartDocuments.get(prev) === this) openChartDocuments.delete(prev);
    this._uri = destination;
    openChartDocuments.set(next, this);
  }

  /**
   * Open from disk or backup. Empty file → default chart doc.
   * Invalid JSON / non-object root → throws (never silently overwrite on Save).
   */
  static async create(
    uri: Uri,
    backupId: string | undefined,
  ): Promise<AxisChartDocument> {
    let bytes: Uint8Array;
    try {
      if (backupId) {
        bytes = await workspace.fs.readFile(UriClass.parse(backupId));
      } else {
        try {
          bytes = await workspace.fs.readFile(uri);
        } catch {
          // New / missing file — empty chart workspace.
          bytes = stringToBytes('');
        }
      }
    } catch (e) {
      const message = errorMessage(e);
      throw new Error(`AXIS chart: failed to read document: ${message}`);
    }

    const parsed = parseChartDocument(bytesToString(bytes));
    if (!parsed.ok) {
      throw new Error(
        `AXIS chart: invalid document at ${uri.toString()}: ${parsed.error}`,
      );
    }
    const document = new AxisChartDocument(uri, parsed.doc);
    openChartDocuments.set(uri.toString(), document);
    document.onDidDispose(() => {
      openChartDocuments.delete(uri.toString());
    });
    return document;
  }

  get documentData(): AxisChartDocV1 {
    return this._doc;
  }

  /** Replace document content and mark dirty via content-change event. */
  update(doc: AxisChartDocV1): void {
    if (this._disposed) return;
    this._doc = doc;
    this._onDidChange.fire({ document: this });
  }

  /** Replace content and refresh webviews without dirtying (disk already matches). */
  replaceQuiet(doc: AxisChartDocV1): void {
    if (this._disposed) return;
    this._doc = doc;
    this._onDidRefresh.fire(this);
  }

  async save(cancellation: CancellationToken): Promise<void> {
    await this.saveAs(this.uri, cancellation);
  }

  async saveAs(target: Uri, cancellation: CancellationToken): Promise<void> {
    if (this._disposed) {
      throw new Error('AXIS chart: cannot save a disposed document');
    }
    throwIfCancelled(cancellation);
    const bytes = stringToBytes(serializeChartDocument(this._doc));
    throwIfCancelled(cancellation);
    await workspace.fs.writeFile(target, bytes);
    throwIfCancelled(cancellation);
  }

  /**
   * Reload from disk. Does **not** fire content-change (would re-dirty).
   * Fires `onDidRefresh` so open webviews can re-init.
   */
  async revert(cancellation: CancellationToken): Promise<void> {
    if (this._disposed) return;
    throwIfCancelled(cancellation);
    let bytes: Uint8Array;
    try {
      bytes = await workspace.fs.readFile(this.uri);
    } catch {
      bytes = stringToBytes('');
    }
    throwIfCancelled(cancellation);
    if (this._disposed) return;
    const parsed = parseChartDocument(bytesToString(bytes));
    if (!parsed.ok) {
      throw new Error(`AXIS chart: revert failed: ${parsed.error}`);
    }
    this._doc = parsed.doc;
    // Do not fire _onDidChange — that marks dirty again after a clean revert.
    this._onDidRefresh.fire(this);
  }

  async backup(
    destination: Uri,
    cancellation: CancellationToken,
  ): Promise<CustomDocumentBackup> {
    throwIfCancelled(cancellation);
    await this.saveAs(destination, cancellation);
    throwIfCancelled(cancellation);
    return {
      id: destination.toString(),
      delete: async () => {
        try {
          await workspace.fs.delete(destination);
        } catch {
          // best-effort cleanup
        }
      },
    };
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    // lightweight core: no live-doc snapshot to clear
    this._onDidDispose.fire();
    this._onDidDispose.dispose();
    this._onDidChange.dispose();
    this._onDidRefresh.dispose();
  }
}

function chartAssetPath(extensionUri: Uri, file: string): Uri {
  return UriClass.joinPath(extensionUri, 'dist', 'webview', 'chart', file);
}

function assertChartAssets(extensionUri: Uri): void {
  const mainJs = chartAssetPath(extensionUri, 'main.js');
  if (!existsSync(mainJs.fsPath)) {
    throw new Error(
      `AXIS chart webview assets missing at ${mainJs.fsPath}. Run: bun run compile:webview`,
    );
  }
}

/** Read `axis.engine.allowPyodide` (default true; never throws). */
function readAllowPyodide(): boolean {
  try {
    return isPyodideAllowed(
      workspace.getConfiguration('axis.engine').get<boolean>('allowPyodide', ALLOW_PYODIDE_DEFAULT),
    );
  } catch {
    return ALLOW_PYODIDE_DEFAULT;
  }
}

async function openChartSource(document: AxisChartDocument): Promise<void> {
  const fsPath = document.uri.scheme === 'file' ? document.uri.fsPath : '';
  if (!fsPath) {
    void window.showErrorMessage('AXIS: Open source needs a file-backed chart.');
    return;
  }
  const baseDir = document.documentData.sourceFile ? dirOfPath(document.documentData.sourceFile) : undefined;
  const preferred = resolveChartSourcePath(fsPath, document.documentData.scripts, baseDir);
  const fallback = document.documentData.sourceFile
    ? [document.documentData.sourceFile]
    : siblingPineCandidates(fsPath);
  const candidates = [
    ...(preferred ? [preferred] : []),
    ...fallback,
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const uri = UriClass.file(candidate);
      await workspace.fs.stat(uri);
      await window.showTextDocument(uri, {
        viewColumn: ViewColumn.Beside,
        preview: false,
      });
      return;
    } catch {
      // try next suffix
    }
  }
  void window.showErrorMessage('AXIS: No sibling Pine source found for this chart.');
}

function getChartHtml(webview: Webview, extensionUri: Uri): string {
  assertChartAssets(extensionUri);
  const script = webview.asWebviewUri(chartAssetPath(extensionUri, 'main.js'));
  const style = webview.asWebviewUri(chartAssetPath(extensionUri, 'main.css'));
  const allowPyodide = readAllowPyodide();
  return buildChartWebviewHtml({
    cspSource: webview.cspSource,
    scriptUri: script.toString(),
    styleUri: style.toString(),
    bodyClass: themeBodyClass(window.activeColorTheme.kind),
    allowPyodide,
    pyodideIndex: allowPyodide ? bundledPyodideIndex(webview, extensionUri) : undefined,
  });
}

/**
 * Webview URL for the Pyodide copy shipped in the VSIX. Falls back to the
 * jsDelivr index only when the vendor dir is absent (dev tree without
 * `bun run vendor:pyodide`).
 */
function bundledPyodideIndex(webview: Webview, extensionUri: Uri): string {
  const dir = UriClass.joinPath(extensionUri, ...PYODIDE_BUNDLE_PARTS);
  if (!isPyodideBundleComplete(dir.fsPath, existsSync, joinPath)) {
    return PYODIDE_CDN_INDEX;
  }
  const base = webview.asWebviewUri(dir).toString();
  return base.endsWith('/') ? base : `${base}/`;
}

interface ChartHostSettings {
  useMockBars: boolean;
  historyBarsSetting?: number;
  /** Legacy `axis.datafeed.source`. A leftover saved value is ignored. */
  datafeedSource: string;
  /** `axis.datafeed.exchange`. Empty in settings means bybit. */
  datafeedExchange: string;
}

/** Read chart + datafeed settings (never throws). */
function readChartHostSettings(): ChartHostSettings {
  let useMockBars = true;
  let historyBarsSetting: number | undefined;
  let datafeedSource = '';
  let datafeedExchange = DEFAULT_VENUE_EXCHANGE;
  try {
    const cfg = workspace.getConfiguration('axis.chart');
    // Sample/mock is the Marketplace default. Live candles are opt-in.
    useMockBars = cfg.get<boolean>('useMockBars', true) !== false;
    const hb = cfg.get<number>('historyBars');
    if (typeof hb === 'number' && Number.isFinite(hb)) historyBarsSetting = hb;
  } catch {
    useMockBars = true;
  }
  try {
    const df = workspace.getConfiguration('axis.datafeed');
    datafeedSource = legacyDatafeedSource(df.get('source'));
    const ex = df.get<string>('exchange');
    datafeedExchange = normalizeVenueExchange(ex, DEFAULT_VENUE_EXCHANGE);
  } catch {
    // keep default
  }
  return {
    useMockBars,
    historyBarsSetting,
    datafeedSource,
    datafeedExchange,
  };
}

function pathsEqual(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Active Pine buffer only when it is this chart's resolved source.
 * A different Pine editor must not validate or rerun on this chart.
 */
function activePineTextIfSource(
  sourcePath: string | undefined,
): { text: string; path: string } | undefined {
  if (!sourcePath) return undefined;
  try {
    const active = window.activeTextEditor?.document;
    if (!active) return undefined;
    const fsPath = active.uri.scheme === 'file' ? active.uri.fsPath : '';
    if (!fsPath || !isPineFilePath(fsPath) || !pathsEqual(fsPath, sourcePath)) return undefined;
    if (active.languageId !== PINE_LANGUAGE_ID && !isPineFilePath(fsPath)) return undefined;
    return { text: active.getText(), path: fsPath };
  } catch {
    return undefined;
  }
}

/** Chart document path on disk, when file-backed. */
function chartPathOf(document: AxisChartDocument): string | undefined {
  return document.uri.scheme === 'file' && document.uri.fsPath ? document.uri.fsPath : undefined;
}

/** Resolve the Pine source for a chart: matching buffer, else the chart file. */
function scriptSourceFor(document: AxisChartDocument): string | undefined {
  const resolved = resolveChartScriptSource(document.documentData, chartPathOf(document));
  return activePineTextIfSource(resolved?.path)?.text ?? resolved?.text;
}

/**
 * Script candidate for a chart-bound rerun (Apply inputs).
 * The active Pine buffer is used only when its path is the chart source path
 * (unsaved edits on that file still apply). Otherwise the chart file is read.
 * Returns `undefined` when the chart has no readable script.
 */
export function chartScriptCandidate(
  document: AxisChartDocument,
): { text: string; path?: string } | undefined {
  const resolved = resolveChartScriptSource(document.documentData, chartPathOf(document));
  const active = activePineTextIfSource(resolved?.path);
  if (active) return { text: active.text, path: active.path };
  return resolved;
}

/** Read chart settings + document into a fresh session (no stale init closure). */
function sessionForDocument(document: AxisChartDocument, context: ExtensionContext) {
  const settings = readChartHostSettings();
  const fileBars = Boolean(document.documentData.barsPath?.trim());
  return buildChartSession({
    doc: document.documentData,
    useMockBars: settings.useMockBars && !fileBars,
    historyBarsSetting: settings.historyBarsSetting,
    scriptSource: scriptSourceFor(document),
  });
}

/** Post cached run chart.full so hide→show / late open keeps paint. */
function replayLastRunFull(webview: Webview, seriesKey: string): void {
  try {
    const last = getLastChartFull(seriesKey);
    if (!last || last.type !== 'chart.full') return;
    void webview.postMessage(encode(HOST_TO_VIEW.ChartFull, last.payload));
  } catch {
    // panel may be disposing
  }
}

/**
 * After handshake empty clear, fetch venue bars and post chart.full at history seq.
 * On failure: host.error + log — leave empty clear (do not silently mock).
 */
async function paintHistoryAfterHandshake(
  webview: Webview,
  document: AxisChartDocument,
  seriesKey: string,
  signal: AbortSignal,
  isDisposed: () => boolean,
  profiler?: Profiler,
): Promise<void> {
  const settings = readChartHostSettings();
  const doc = document.documentData;
  // Mock (no CSV) already painted in handshake — skip shared fetch.
  const barsPath = typeof doc.barsPath === 'string' ? doc.barsPath.trim() : '';
  if (!barsPath && settings.useMockBars) return;

  const roots: string[] = [];
  if (document.uri.scheme === 'file' && document.uri.fsPath) {
    roots.push(dirname(document.uri.fsPath));
  }
  // Tmp-located charts (axis.chart.location = 'tmp'): also resolve relative
  // barsPath against the Pine file's directory.
  if (document.documentData.sourceFile) {
    const base = dirOfPath(document.documentData.sourceFile);
    if (base && !roots.includes(base)) roots.push(base);
  }
  for (const folder of workspace.workspaceFolders ?? []) {
    if (folder.uri.scheme === 'file') roots.push(folder.uri.fsPath);
  }

  const resolved = await resolveHistoryBars({
    doc,
    // CSV wins inside the shared resolver even when mock is on.
    useMockBars: barsPath ? false : settings.useMockBars,
    datafeedSource: settings.datafeedSource,
    defaultExchange: settings.datafeedExchange,
    historyBarsSetting: settings.historyBarsSetting,
    pathRoots: roots,
    mockSeed: seriesKey,
    signal,
  });
  if (isDisposed() || signal.aborted) return;
  if (!resolved.ok) {
    logError(resolved.error);
    try {
      void webview.postMessage(
        encode(HOST_TO_VIEW.HostError, {
          code: 'HISTORY_FETCH',
          message: resolved.error,
        }),
      );
    } catch {
      // disposing
    }
    return;
  }

  const seq = resolved.source === 'mock' ? CHART_HANDSHAKE_SEQ : CHART_HISTORY_SEQ;
  try {
    const postBars = () =>
      void webview.postMessage(
        encode(HOST_TO_VIEW.ChartFull, {
          bars: resolved.bars,
          seq,
        }),
      );
    if (profiler) profiler.timePaint(postBars);
    else postBars();
    // Replay run paint only after history so a lower history seq cannot clobber it.
    if (!isDisposed()) replayLastRunFull(webview, seriesKey);
  } catch {
    // panel may be disposing
  }
}

function postHandshake(
  webview: Webview,
  session: ReturnType<typeof sessionForDocument>,
  opts?: {
    document?: AxisChartDocument;
    signal?: AbortSignal;
    isDisposed?: () => boolean;
    profiler?: Profiler;
  },
): void {
  try {
    // live doc removed in lightweight core; no publish
    void webview.postMessage(encode(HOST_TO_VIEW.ChartInit, session.init));
    if (session.full) {
      const postFull = () =>
        void webview.postMessage(encode(HOST_TO_VIEW.ChartFull, session.full));
      const p = opts?.profiler;
      if (p) p.timePaint(postFull); else postFull();
    }
    if (session.useMockBars) {
      replayLastRunFull(webview, session.seriesKey);
      return;
    }
    // Mock off: clear already posted; fetch history then replay run (if any).
    if (opts?.document && opts.signal && opts.isDisposed) {
      void paintHistoryAfterHandshake(
        webview,
        opts.document,
        session.seriesKey,
        opts.signal,
        opts.isDisposed,
        opts?.profiler,
      );
    }
  } catch {
    // panel may be disposing
  }
}

class AxisChartEditorProvider implements CustomEditorProvider<AxisChartDocument> {
  private readonly _onDidChangeCustomDocument = new EventEmitter<
    CustomDocumentContentChangeEvent<AxisChartDocument>
  >();
  readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

  /** Open webview panels per document — refresh on revert without re-dirty. */
  private readonly panels = new WeakMap<AxisChartDocument, Set<WebviewPanel>>();
  /** Strong refs + seriesKey so run-bus can filter which panels receive paint. */
  private readonly openPanels = new Map<
    WebviewPanel,
    {
      seriesKey: string;
      /** Last known bar count for viewport validation (no session rebuild per message). */
      barCount?: number;
      historyAbort?: AbortController;
      document?: AxisChartDocument;
    }
  >();
  private readonly busSub: { dispose(): void };
  private readonly onRequestReload: (() => void) | undefined;
  private readonly onApplyInputs:
    | ((inputs: Record<string, unknown>, document: AxisChartDocument) => void)
    | undefined;
  private readonly onStopRun: (() => void) | undefined;
  private readonly onBarBreakpoint: ((barIndex: number) => void) | undefined;
  private readonly onSelectTrade: ((barIndex: number) => void) | undefined;
  private readonly onDidSaveChart: ((document: AxisChartDocument) => void) | undefined;
  private readonly profiler: Profiler | undefined;

  constructor(
    private readonly context: ExtensionContext,
    opts?: ChartEditorProviderOptions,
  ) {
    this.onRequestReload = opts?.onRequestReload;
    this.onApplyInputs = opts?.onApplyInputs;
    this.onStopRun = opts?.onStopRun;
    this.onBarBreakpoint = opts?.onBarBreakpoint;
    this.onSelectTrade = opts?.onSelectTrade;
    this.onDidSaveChart = opts?.onDidSaveChart;
    this.profiler = opts?.profiler;
    this.busSub = subscribeChartNotify((message) => {
      for (const [panel, meta] of [...this.openPanels]) {
        try {
          // A keyed paint must not land on a different chart, or on a panel
          // that has not finished its handshake (empty seriesKey).
          if (message.seriesKey && message.seriesKey !== meta.seriesKey) {
            continue;
          }
          if (message.type === 'chart.full') {
            this.trackPaint(() =>
              void panel.webview.postMessage(
                encode(HOST_TO_VIEW.ChartFull, message.payload),
              ),
            );
          } else if (message.type === 'chart.delta') {
            this.trackDelta(() =>
              void panel.webview.postMessage(
                encode(HOST_TO_VIEW.ChartDelta, message.payload),
              ),
            );
          } else if (message.type === 'host.run.status') {
            void panel.webview.postMessage(
              encode(HOST_TO_VIEW.HostRunStatus, message.payload),
            );
          } else if (message.type === 'chart.debugCursor') {
            void panel.webview.postMessage(
              encode(HOST_TO_VIEW.ChartDebugCursor, message.payload),
            );
          }
        } catch {
          // panel may be disposing
        }
      }
    });
  }

  /** Run `fn`, timing it as chart paint when a profiler is wired; always runs `fn`. */
  private trackPaint(fn: () => void): void {
    if (this.profiler) this.profiler.timePaint(fn); else fn();
  }

  /** Run `fn`, timing it as a chart delta apply when a profiler is wired; always runs `fn`. */
  private trackDelta(fn: () => void): void {
    if (this.profiler) this.profiler.timeDelta(fn); else fn();
  }

  dispose(): void {
    this.busSub.dispose();
    for (const meta of this.openPanels.values()) {
      try {
        meta.historyAbort?.abort();
      } catch {
        // ignore
      }
    }
    this.openPanels.clear();
  }

  private beginHistoryFetch(
    panel: WebviewPanel,
    seriesKey?: string,
    barCount?: number,
  ): AbortSignal {
    const prev = this.openPanels.get(panel);
    try {
      prev?.historyAbort?.abort();
    } catch {
      // ignore
    }
    const ac = new AbortController();
    this.openPanels.set(panel, {
      seriesKey: seriesKey ?? prev?.seriesKey ?? '',
      barCount: barCount ?? prev?.barCount,
      historyAbort: ac,
      document: prev?.document,
    });
    return ac.signal;
  }

  private trackPanel(
    document: AxisChartDocument,
    panel: WebviewPanel,
    seriesKey: string,
    barCount?: number,
  ): void {
    let set = this.panels.get(document);
    if (!set) {
      set = new Set();
      this.panels.set(document, set);
    }
    set.add(panel);
    const prev = this.openPanels.get(panel);
    this.openPanels.set(panel, {
      seriesKey,
      barCount: barCount ?? prev?.barCount,
      historyAbort: prev?.historyAbort,
      document,
    });
  }

  private untrackPanel(document: AxisChartDocument, panel: WebviewPanel): void {
    const set = this.panels.get(document);
    if (set) set.delete(panel);
    const meta = this.openPanels.get(panel);
    try {
      meta?.historyAbort?.abort();
    } catch {
      // ignore
    }
    this.openPanels.delete(panel);
  }

  private refreshPanels(document: AxisChartDocument): void {
    const set = this.panels.get(document);
    if (!set) return;
    const session = sessionForDocument(document, this.context);
    for (const panel of set) {
      const signal = this.beginHistoryFetch(panel, session.seriesKey, session.bars.length);
      postHandshake(panel.webview, session, {
        document,
        signal,
        isDisposed: () => !this.openPanels.has(panel),
        profiler: this.profiler,
      });
    }
  }

  async openCustomDocument(
    uri: Uri,
    openContext: CustomDocumentOpenContext,
    _token: CancellationToken,
  ): Promise<AxisChartDocument> {
    const document = await AxisChartDocument.create(uri, openContext.backupId);
    const changeSub = document.onDidChange((e) => {
      this._onDidChangeCustomDocument.fire(e);
    });
    const refreshSub = document.onDidRefresh((doc) => {
      this.refreshPanels(doc);
    });
    document.onDidDispose(() => {
      changeSub.dispose();
      refreshSub.dispose();
    });
    return document;
  }

  async resolveCustomEditor(
    document: AxisChartDocument,
    webviewPanel: WebviewPanel,
    _token: CancellationToken,
  ): Promise<void> {
    let disposed = false;

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        UriClass.joinPath(this.context.extensionUri, 'dist', 'webview', 'chart'),
        UriClass.joinPath(this.context.extensionUri, 'media'),
        // Bundled Pyodide boot files (chart worker reads pyodide.js + Wasm).
        UriClass.joinPath(this.context.extensionUri, ...PYODIDE_BUNDLE_PARTS),
      ],
    };

    // Register message handler BEFORE assigning html — webview posts ready synchronously.
    // Build the session only for a ready/reload message; viewport/drawing traffic
    // must not regenerate mock bars or re-read the Pine source.
    const rememberSession = (session: ChartSessionSnapshot): void => {
      const prev = this.openPanels.get(webviewPanel);
      this.openPanels.set(webviewPanel, {
        seriesKey: session.seriesKey,
        barCount: session.bars.length,
        historyAbort: prev?.historyAbort,
        document,
      });
    };
    const msgSub = webviewPanel.webview.onDidReceiveMessage((raw) => {
      if (disposed) return;
      let handshake: ChartSessionSnapshot | undefined;
      const result = handleChartWebviewMessage(raw, () => {
        const session = sessionForDocument(document, this.context);
        handshake = session;
        // Keep bus filter in sync when handshake rebuilds the seriesKey.
        rememberSession(session);
        return { init: session.init, full: session.full };
      });
      if (disposed) return;
      if (result.kind === 'reject') {
        let typeHint: string | undefined;
        try {
          if (
            raw !== null &&
            typeof raw === 'object' &&
            !Array.isArray(raw) &&
            typeof (raw as { type?: unknown }).type === 'string'
          ) {
            typeHint = (raw as { type: string }).type;
          }
        } catch {
          typeHint = undefined;
        }
        logProtocolReject(result.error, typeHint);
        return;
      }
      if (result.kind === 'setTool') {
        if (result.tool === OPEN_CHART_SOURCE_TOOL) {
          void openChartSource(document);
        } else if (result.tool === CHART_STOP_RUN_TOOL) {
          try {
            this.onStopRun?.();
          } catch {
            // stop must not tear down the editor
          }
        }
        return;
      }
      if (result.kind === 'requestReload') {
        try {
          const session = sessionForDocument(document, this.context);
          rememberSession(session);
          postChartReload(webviewPanel.webview, session, session.seriesKey);
          this.onRequestReload?.();
        } catch {
          // resume must not tear down the editor
        }
        return;
      }
      if (result.kind === 'commit') {
        if (disposed) return;
        try {
          const next = appendDrawingToDoc(document.documentData, result.drawing);
          document.update(next);
          // live doc publish removed (lightweight)
        } catch (e) {
          const message = errorMessage(e);
          logError(`drawing.commit failed: ${message}`);
        }
        return;
      }
      if (result.kind === 'applyInputs') {
        if (disposed) return;
        try {
          const applied = applyChartInputs(
            document,
            result.inputs,
            {
              script: scriptSourceFor(document),
              showError: (message) => void window.showErrorMessage(message),
              logWarn,
            },
          );
          if (applied.ok) this.onApplyInputs?.(applied.titleMap, document);
        } catch (e) {
          const message = errorMessage(e);
          logError(`chart.applyInputs failed: ${message}`);
        }
        return;
      }
      if (result.kind === 'viewport') {
        const meta = this.openPanels.get(webviewPanel);
        recordChartViewport(result.from, result.to, meta?.seriesKey, meta?.barCount);
        return;
      }
      if (result.kind === 'barBreakpoint') {
        try {
          this.onBarBreakpoint?.(result.barIndex);
        } catch {
          // debug session must not tear down the editor
        }
        return;
      }
      if (result.kind === 'selectTrade') {
        try {
          this.onSelectTrade?.(result.barIndex);
        } catch {
          // debug session must not tear down the editor
        }
        return;
      }
      if (result.kind === 'fullscreen') {
        // DOM requestFullscreen cannot enlarge the workbench. Zen Mode can.
        try {
          void Promise.resolve(commands.executeCommand(CHART_FULLSCREEN_COMMAND)).catch(() => {
            // zen toggle must not tear down the editor
          });
        } catch {
          // zen toggle must not tear down the editor
        }
        return;
      }
      if (result.kind === 'init') {
        if (disposed) return;
        const session = handshake;
        if (!session) return;
        try {
          // live doc publish removed (lightweight)
          void webviewPanel.webview.postMessage(result.envelope);
          if (result.full && !disposed) {
            this.trackPaint(() =>
              void webviewPanel.webview.postMessage(result.full),
            );
          }
          if (disposed) return;
          const key =
            this.openPanels.get(webviewPanel)?.seriesKey ?? session.seriesKey;
          if (session.useMockBars) {
            replayLastRunFull(webviewPanel.webview, key);
          } else {
            const signal = this.beginHistoryFetch(
              webviewPanel,
              key,
              session.bars.length,
            );
            void paintHistoryAfterHandshake(
              webviewPanel.webview,
              document,
              key,
              signal,
              () => disposed || !this.openPanels.has(webviewPanel),
              this.profiler,
            );
          }
        } catch {
          // panel may be disposing
        }
      }
    });

    // Only the seriesKey is needed before the first handshake. Building the
    // full session here would generate mock bars twice (once now, once on ready).
    this.trackPanel(document, webviewPanel, buildSeriesKey(document.documentData));

    try {
      webviewPanel.webview.html = getChartHtml(
        webviewPanel.webview,
        this.context.extensionUri,
      );
    } catch (e) {
      disposed = true;
      msgSub.dispose();
      this.untrackPanel(document, webviewPanel);
      const message = errorMessage(e);
      logWarn(message);
      void window.showErrorMessage(message);
      throw e;
    }

    webviewPanel.onDidDispose(() => {
      disposed = true;
      msgSub.dispose();
      this.untrackPanel(document, webviewPanel);
    });
  }

  saveCustomDocument(
    document: AxisChartDocument,
    cancellation: CancellationToken,
  ): Thenable<void> {
    return document.save(cancellation).then(() => {
      try {
        this.onDidSaveChart?.(document);
      } catch {
        // Desk refresh must not fail the save.
      }
    });
  }

  async saveCustomDocumentAs(
    document: AxisChartDocument,
    destination: Uri,
    cancellation: CancellationToken,
  ): Promise<void> {
    await saveChartDocumentAs(document, destination, cancellation);
    try {
      this.onDidSaveChart?.(document);
    } catch {
      // Desk refresh must not fail the save.
    }
  }

  revertCustomDocument(
    document: AxisChartDocument,
    cancellation: CancellationToken,
  ): Thenable<void> {
    return document.revert(cancellation);
  }

  backupCustomDocument(
    document: AxisChartDocument,
    context: CustomDocumentBackupContext,
    cancellation: CancellationToken,
  ): Thenable<CustomDocumentBackup> {
    return document.backup(context.destination, cancellation);
  }
}

/**
 * Save As: write `destination`, then retarget the document.
 * `AxisChartDocument.saveAs` stays a pure write so backup can use it.
 */
export async function saveChartDocumentAs(
  document: AxisChartDocument,
  destination: Uri,
  cancellation: CancellationToken,
): Promise<void> {
  await document.saveAs(destination, cancellation);
  document.retarget(destination);
}

/**
 * `chart.requestReload`: re-post `chart.init` and one `chart.full`.
 * The cached run for `seriesKey` wins; otherwise the session handshake full.
 */
export function postChartReload(
  webview: { postMessage(message: unknown): void | Thenable<boolean> },
  session: Pick<ReturnType<typeof buildChartSession>, 'init' | 'full' | 'seriesKey'>,
  seriesKey: string,
): void {
  const key = seriesKey || session.seriesKey;
  void webview.postMessage(encode(HOST_TO_VIEW.ChartInit, session.init));
  const cached = key ? getLastChartFull(key) : undefined;
  if (cached?.type === 'chart.full') {
    void webview.postMessage(encode(HOST_TO_VIEW.ChartFull, cached.payload));
    return;
  }
  if (session.full) {
    void webview.postMessage(encode(HOST_TO_VIEW.ChartFull, session.full));
  }
}

/** Webview `drawing.setTool` value — host runs the existing `axis.stopRun` command. */
export const CHART_STOP_RUN_TOOL = 'axis.stopRun';

/**
 * Chart toolbar Fullscreen. `requestFullscreen` inside the webview cannot
 * enlarge the workbench; Zen Mode hides the side bar, panel, and activity bar.
 */
export const CHART_FULLSCREEN_COMMAND = 'workbench.action.toggleZenMode';

/** Register `axis.chart` CustomEditorProvider (editable, not Readonly). */
export type ChartEditorProviderOptions = {
  /** Optional extra hook after a `chart.requestReload` resume post. */
  onRequestReload?: () => void;
  /** Persist `scripts[].inputs` then re-run with title→value overrides (no Inputs studio). */
  onApplyInputs?: (inputs: Record<string, unknown>, document: AxisChartDocument) => void;
  /** Chart Stop control. Caller must use the existing `axis.stopRun` abort, not a second path. */
  onStopRun?: () => void;
  /** Chart-bar breakpoint from webview click (DAP, not a studio). */
  onBarBreakpoint?: (barIndex: number) => void;
  /** Strategy table row → seek DAP to that bar (click the lying trade). */
  onSelectTrade?: (barIndex: number) => void;
  /** After a chart document is saved (or Save As) — refresh desk fields. */
  onDidSaveChart?: (document: AxisChartDocument) => void;
  /** Shared run profiler for timing chart paint / delta posts. */
  profiler?: Profiler;
};

export function registerChartEditorProvider(
  context: ExtensionContext,
  opts?: ChartEditorProviderOptions,
): { dispose(): void } {
  const provider = new AxisChartEditorProvider(context, opts);
  const registration = window.registerCustomEditorProvider(CHART_VIEW_TYPE, provider, {
    webviewOptions: { retainContextWhenHidden: false },
    supportsMultipleEditorsPerDocument: true,
  });
  return {
    dispose() {
      registration.dispose();
      provider.dispose();
    },
  };
}
