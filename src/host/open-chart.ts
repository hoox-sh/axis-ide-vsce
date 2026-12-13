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
 * `axis.openChart` — sibling `*.axis.json` beside the active Pine buffer (Q1 / Task 08).
 */

import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import {
  defaultChartDocument,
  serializeChartDocument,
  type AxisChartDocV1,
} from '../editors/chart-document';
import { MOCK_BARS_DEFAULT, clampMockBarCount } from './mock-bars';
import { DEFAULT_VENUE_EXCHANGE } from './venue-exchange';
import { errorMessage } from '../shared/guards';

/** PYNE / Pine Script™ language id contributed by `hoox-sh.pyne`. */
export const PINE_LANGUAGE_ID = 'pinescript';

/** Filename suffixes treated as Pine sources (activation globs + sibling helper). */
export const PINE_FILE_SUFFIXES = [
  '.pyne',
  '.pine',
  '.pinev5',
  '.pinev6',
  '.pinescript',
] as const;

export const OPEN_CHART_NO_PINE_MESSAGE =
  'AXIS: Open Chart needs an active Pine Script™ file (.pyne / .pine). Open a script, then run the command again.';

/** Webview `drawing.setTool` value — host opens the sibling Pine source. */
export const OPEN_CHART_SOURCE_TOOL = 'open-source';

const AXIS_JSON_SUFFIX = '.axis.json';

/** Where `axis.openChart` creates the `*.axis.json` chart workspace. */
export type ChartSaveLocation = 'tmp' | 'file';

/** Setting value → known mode. Unknown / unset → `tmp` (chart files out of the repo). */
export function chartSaveLocationFromConfig(value: unknown): ChartSaveLocation {
  return value === 'file' || value === 'sibling' ? 'file' : 'tmp';
}

/** Filesystem-safe stem for tmp chart file names. */
function sanitizeChartStem(stem: string): string {
  const cleaned = stem
    .replace(/\.[^.]+$/, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '');
  return (cleaned || 'chart').slice(0, 48);
}

/** Stable hash of the absolute Pine path: keeps same-stem scripts from colliding. */
export function chartTmpHash(pinePath: string): string {
  return createHash('sha256').update(String(pinePath)).digest('hex').slice(0, 10);
}

/**
 * Legacy tmp file name: `<stem>-<hash>.axis.json`. Kept so charts created
 * before the `<hash>/<stem>.axis.json` layout still resolve.
 */
export function chartTmpFileName(pineFileName: string, pinePath: string): string {
  const stem = sanitizeChartStem(String(pineFileName ?? ''));
  return `${stem}-${chartTmpHash(pinePath)}${AXIS_JSON_SUFFIX}`;
}

/**
 * Where a new chart JSON for a Pine file goes.
 * `tmp` → `<tmpDir|os.tmpdir()>/axis-charts/<hash>/<stem>.axis.json` (default;
 * the hash directory keeps the tab label readable and same-stem scripts apart);
 * `file` → sibling `*.axis.json` next to the Pine file (previous behavior).
 */
export function chartPathForPine(
  pinePath: string,
  location: ChartSaveLocation,
  tmpDir?: string,
): string | null {
  if (!isPineFilePath(pinePath)) return null;
  if (location === 'file') return siblingAxisJsonPath(pinePath);
  const stem = sanitizeChartStem(basename(String(pinePath)));
  return join(tmpDir ?? tmpdir(), 'axis-charts', chartTmpHash(pinePath), `${stem}${AXIS_JSON_SUFFIX}`);
}

/** Pre-`<hash>/<stem>` tmp path, if it still exists on disk. */
export function legacyChartPathForPine(pinePath: string, tmpDir?: string): string | null {
  if (!isPineFilePath(pinePath)) return null;
  const stem = basename(String(pinePath));
  return join(tmpDir ?? tmpdir(), 'axis-charts', chartTmpFileName(stem, pinePath));
}

/**
 * Prefer the new tmp path, but reuse a legacy `<stem>-<hash>.axis.json` when
 * that file already exists (no data loss on upgrade). `exists` is injected so
 * the decision stays testable.
 */
export function resolveChartPathForPine(
  pinePath: string,
  location: ChartSaveLocation,
  tmpDir: string | undefined,
  exists: (path: string) => boolean,
): string | null {
  const next = chartPathForPine(pinePath, location, tmpDir);
  if (!next || location !== 'tmp' || exists(next)) return next;
  const legacy = legacyChartPathForPine(pinePath, tmpDir);
  return legacy && exists(legacy) ? legacy : next;
}

/** Directory of a path (posix or windows separators). */
export function dirOfPath(filePath: string): string {
  return parentDir(String(filePath ?? ''));
}

/** `vscode.ViewColumn.Active` — open/reveal in the current editor group. */
export const OPEN_CHART_VIEW_COLUMN_ACTIVE = -1;

/** `vscode.ViewColumn.Beside` — split the chart next to the script. */
export const OPEN_CHART_VIEW_COLUMN_BESIDE = -2;

/**
 * Column for a chart that is not open yet. `axis.chart.openBeside` (default
 * true) keeps the script visible; an existing chart always reuses its column.
 */
export function openChartColumn(openBeside: boolean): number {
  return openBeside ? OPEN_CHART_VIEW_COLUMN_BESIDE : OPEN_CHART_VIEW_COLUMN_ACTIVE;
}

/** Show options for `vscode.open` / `vscode.openWith` (preview off so the chart stays). */
export function openChartEditorOptions(preserveFocus = false): {
  viewColumn: number;
  preview: boolean;
  preserveFocus: boolean;
} {
  return {
    viewColumn: OPEN_CHART_VIEW_COLUMN_ACTIVE,
    preview: false,
    preserveFocus: preserveFocus === true,
  };
}

function normalizeFsPath(path: string): string {
  return String(path ?? '').replace(/\\/g, '/').toLowerCase();
}

/**
 * Decide which chart URI to reveal for Open Chart.
 * If the sibling is already open as a chart tab, reuse it; otherwise open the sibling.
 * The caller chooses the column (see {@link openChartColumn}).
 */
export function resolveOpenChartReveal(input: {
  siblingPath: string;
  /** fsPath of an already-open AXIS chart custom editor, if any. */
  openChartFsPath?: string | null;
}): { path: string; reuseExisting: boolean } {
  const sibling = String(input.siblingPath ?? '');
  const open = String(input.openChartFsPath ?? '');
  if (sibling && open && normalizeFsPath(open) === normalizeFsPath(sibling)) {
    return { path: sibling, reuseExisting: true };
  }
  return { path: sibling, reuseExisting: false };
}

export interface SiblingChartOptions {
  /** Copied from `axis.chart.historyBars` so the setting wins on new siblings. */
  historyBars?: number;
  /** Default venue exchange id (`axis.datafeed.exchange`) when the base doc omits one. */
  exchange?: string;
  /** Absolute Pine path for tmp-located charts so relative scripts still resolve. */
  sourceFile?: string;
  /** `axis.chart.symbol`. Empty falls back to BTC/USDT on a named chart. */
  symbol?: string;
  /** `axis.chart.interval`. Empty falls back to 1m on a named chart. */
  interval?: string;
  /** `axis.chart.barsPath`. Copied onto a new chart; empty leaves the base path. */
  barsPath?: string;
}

/**
 * True when the path ends with a known Pine suffix (case-insensitive).
 */
export function isPineFilePath(filePath: string): boolean {
  const lower = String(filePath ?? '').toLowerCase();
  return PINE_FILE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * Map `rsi.pyne` → `rsi.axis.json` (same directory, stem + `.axis.json`).
 * Returns null when the path is not a Pine source.
 */
export function siblingAxisJsonPath(pinePath: string): string | null {
  const path = String(pinePath ?? '');
  const lower = path.toLowerCase();
  const suffix = PINE_FILE_SUFFIXES.find((s) => lower.endsWith(s));
  if (!suffix) return null;
  const stem = path.slice(0, path.length - suffix.length);
  if (!stem) return null;
  return `${stem}${AXIS_JSON_SUFFIX}`;
}

function parentDir(filePath: string): string {
  const i = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return i >= 0 ? filePath.slice(0, i) : '';
}

function joinDir(dir: string, name: string): string {
  if (!dir) return name;
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return `${dir}${sep}${name}`;
}

function isUnsafeRelativeName(name: string): boolean {
  return (
    !name ||
    name.includes('..') ||
    name.includes('/') ||
    name.includes('\\') ||
    name.includes(':')
  );
}

/**
 * Candidate sibling Pine paths for `rsi.axis.json` (suffix order from PYNE).
 */
export function siblingPineCandidates(chartPath: string): string[] {
  const path = String(chartPath ?? '');
  const lower = path.toLowerCase();
  if (!lower.endsWith(AXIS_JSON_SUFFIX)) return [];
  const stem = path.slice(0, path.length - AXIS_JSON_SUFFIX.length);
  if (!stem) return [];
  return PINE_FILE_SUFFIXES.map((suffix) => `${stem}${suffix}`);
}

/**
 * Resolve `scripts[].uri` (`./rsi.pyne`) beside the chart file.
 * Rejects absolute URLs and path traversal.
 */
export function chartSourceFromScripts(
  scripts: unknown,
  chartPath: string,
  baseDir?: string,
): string | null {
  if (!Array.isArray(scripts)) return null;
  const dir = typeof baseDir === 'string' && baseDir.trim() ? baseDir : parentDir(String(chartPath ?? ''));
  for (const entry of scripts) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const uri = (entry as { uri?: unknown }).uri;
    if (typeof uri !== 'string') continue;
    let name = uri.trim();
    if (!name) continue;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(name)) continue;
    if (name.startsWith('./')) name = name.slice(2);
    if (isUnsafeRelativeName(name)) continue;
    if (!isPineFilePath(name)) continue;
    return joinDir(dir, name);
  }
  return null;
}

/**
 * Preferred Pine source for a chart: linked script URI, else first suffix candidate.
 */
export function resolveChartSourcePath(
  chartPath: string,
  scripts?: unknown,
  baseDir?: string,
): string | null {
  const linked = chartSourceFromScripts(scripts, chartPath, baseDir);
  if (linked) return linked;
  return siblingPineCandidates(chartPath)[0] ?? null;
}

function pickedSymbol(opts: SiblingChartOptions | undefined, fallback: string): string {
  if (typeof opts?.symbol === 'string') {
    const trimmed = opts.symbol.trim();
    return trimmed || 'BTC/USDT';
  }
  return fallback;
}

function pickedInterval(opts: SiblingChartOptions | undefined, fallback: string): string {
  if (typeof opts?.interval === 'string') {
    const trimmed = opts.interval.trim();
    return trimmed || '1m';
  }
  return fallback;
}

function pickedBarsPath(opts: SiblingChartOptions | undefined, fallback: string): string {
  if (typeof opts?.barsPath === 'string') return opts.barsPath.trim();
  return fallback;
}

/** Default chart doc for a new sibling, optionally linking the Pine basename. */
export function defaultChartDocumentForPine(
  pineFileName: string,
  opts?: SiblingChartOptions,
): AxisChartDocV1 {
  const base = defaultChartDocument();
  const historyBars =
    typeof opts?.historyBars === 'number' && Number.isFinite(opts.historyBars) && opts.historyBars > 0
      ? clampMockBarCount(opts.historyBars)
      : MOCK_BARS_DEFAULT;
  const name = String(pineFileName ?? '').trim();
  if (!name) {
    return { ...base, historyBars, ...(opts?.sourceFile ? { sourceFile: opts.sourceFile } : {}) };
  }
  const id = name.replace(/\.[^.]+$/, '') || name;
  return {
    ...base,
    historyBars,
    symbol: pickedSymbol(opts, base.symbol || 'BTC/USDT'),
    interval: pickedInterval(opts, base.interval || '1m'),
    barsPath: pickedBarsPath(opts, base.barsPath),
    exchange: base.exchange || opts?.exchange || DEFAULT_VENUE_EXCHANGE,
    source: base.source || opts?.exchange || DEFAULT_VENUE_EXCHANGE,
    scripts: [{ id, uri: `./${name}`, inputs: {} }],
    ...(opts?.sourceFile ? { sourceFile: opts.sourceFile } : {}),
  };
}

/** Serialize bytes for a new sibling chart workspace. */
export function serializeSiblingChartDocument(
  pineFileName: string,
  opts?: SiblingChartOptions,
): Uint8Array {
  const text = serializeChartDocument(defaultChartDocumentForPine(pineFileName, opts));
  return new TextEncoder().encode(text);
}

/**
 * Pure plan for openChart create-or-open (unit-testable without VS Code fs).
 * Existing siblings are opened as-is (not rewritten).
 */
function siblingCreateOpts(input: {
  historyBarsSetting?: number;
  exchange?: string;
  symbol?: string;
  interval?: string;
  barsPath?: string;
  sourceFile?: string;
}): SiblingChartOptions {
  const opts: SiblingChartOptions = {};
  if (typeof input.historyBarsSetting === 'number') opts.historyBars = input.historyBarsSetting;
  if (input.exchange) opts.exchange = input.exchange;
  if (typeof input.symbol === 'string') opts.symbol = input.symbol;
  if (typeof input.interval === 'string') opts.interval = input.interval;
  if (typeof input.barsPath === 'string') opts.barsPath = input.barsPath;
  if (input.sourceFile) opts.sourceFile = input.sourceFile;
  return opts;
}

export function planSiblingChartOpen(input: {
  pinePath: string;
  pineFileName: string;
  siblingExists: boolean;
  historyBarsSetting?: number;
  /** `axis.datafeed.exchange` for new siblings (bybit when unset). */
  exchange?: string;
  /** `axis.chart.symbol` for a new sibling. Empty falls back to BTC/USDT. */
  symbol?: string;
  /** `axis.chart.interval` for a new sibling. Empty falls back to 1m. */
  interval?: string;
  /** `axis.chart.barsPath` copied onto a new sibling. */
  barsPath?: string;
}):
  | { ok: true; siblingPath: string; writeBytes: Uint8Array | null }
  | { ok: false; error: string } {
  try {
    if (!isPineFilePath(input.pinePath)) {
      return { ok: false, error: OPEN_CHART_NO_PINE_MESSAGE };
    }
    const siblingPath = siblingAxisJsonPath(input.pinePath);
    if (!siblingPath) {
      return { ok: false, error: OPEN_CHART_NO_PINE_MESSAGE };
    }
    if (input.siblingExists) {
      return { ok: true, siblingPath, writeBytes: null };
    }
    const writeBytes = serializeSiblingChartDocument(input.pineFileName, siblingCreateOpts(input));
    return { ok: true, siblingPath, writeBytes };
  } catch (e) {
    const message = errorMessage(e);
    return { ok: false, error: `AXIS: Open Chart failed: ${message}` };
  }
}

/**
 * Pure plan for openChart create-or-open at the configured location
 * (`tmp` by default, `file` = legacy sibling beside the Pine file).
 */
export function planChartOpen(input: {
  pinePath: string;
  pineFileName: string;
  chartExists: boolean;
  historyBarsSetting?: number;
  /** `axis.datafeed.exchange` for new charts (bybit when unset). */
  exchange?: string;
  /** `axis.chart.symbol` for a new chart. Empty falls back to BTC/USDT. */
  symbol?: string;
  /** `axis.chart.interval` for a new chart. Empty falls back to 1m. */
  interval?: string;
  /** `axis.chart.barsPath` copied onto a new chart. */
  barsPath?: string;
  /** Default `tmp`. */
  location?: ChartSaveLocation;
  /** Override for tests; defaults to os.tmpdir(). */
  tmpDir?: string;
  /** Pre-resolved path (legacy tmp fallback). Defaults to the new tmp/sibling path. */
  chartPath?: string;
}):
  | { ok: true; chartPath: string; writeBytes: Uint8Array | null }
  | { ok: false; error: string } {
  try {
    const location = input.location ?? 'tmp';
    const chartPath = input.chartPath ?? chartPathForPine(input.pinePath, location, input.tmpDir);
    if (!chartPath) {
      return { ok: false, error: OPEN_CHART_NO_PINE_MESSAGE };
    }
    if (input.chartExists) {
      return { ok: true, chartPath, writeBytes: null };
    }
    const writeBytes = serializeSiblingChartDocument(
      input.pineFileName,
      siblingCreateOpts({
        ...input,
        ...(location === 'tmp' ? { sourceFile: input.pinePath } : {}),
      }),
    );
    return { ok: true, chartPath, writeBytes };
  } catch (e) {
    const message = errorMessage(e);
    return { ok: false, error: `AXIS: Open Chart failed: ${message}` };
  }
}
