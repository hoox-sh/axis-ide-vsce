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
 * README screenshot generator (`bun run screenshots`).
 *
 * Launches the same downloaded VS Code 1.102 as the Electron suite with the
 * extension under development, PYNE installed, a CDP debugging port, and the
 * `.vscode-test` user-data wiped for a deterministic window. The in-window
 * suite (`out/test/capture.js`, from `src/test/capture.ts`) drives UI state
 * with the vscode API; this process owns CDP — screenshots, webview clicks,
 * DOM waits, layout sizing, and validation — because playwright-core cannot
 * load inside the extension host (its bundled zod touches `navigator`, which
 * the 1.102 ext host guards with a migration trap). The two sides talk over
 * `.vscode-test/capture.json`.
 *
 * Gates (every PNG, before it may replace an existing file):
 * - exact 1920x1080 viewport via CDP Emulation + PNG dimension check
 * - HOOX AXIS theme class + computed palette vars + activity-bar pixel
 * - HOOX AXIS token colors when a Pine editor is visible
 * - 300px (±6) sidebar and no wrapped/broken desk labels
 * - no visible notification toast; no quick pick unless the shot allows it
 * - no Extension Development Host title, no absolute-path breadcrumbs
 * - color count / variance thresholds
 *
 * Everything runs offline: Sample candles + the vendored Pyodide engine. The
 * profiler shot uses the bundled backend wheel extracted under `.vscode-test`
 * only when the host Python already has its dependencies; otherwise it is
 * reported deferred (never fabricated).
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliArgsFromVSCodeExecutablePath,
} from '@vscode/test-electron';
import { buildSync } from 'esbuild';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Frame,
  type Page,
} from 'playwright-core';
import { findPyneVsix, isCI } from './pyne-vsix';

const WINDOW_W = 1920;
const WINDOW_H = 1080;
const SIDEBAR_TARGET_W = 300;
const SIDEBAR_TOLERANCE = 6;
const HERO_W = 1280;
const HERO_H = 720;
const HERO_FPS = 12;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

const REQUIRED_SHOT_NAMES = [
  'theme-pine',
  'chart-beside-script',
  'run-output',
  'choose-engine',
  'plots-and-inputs',
  'strategy-results',
  'drawings',
  'pick-data',
  'pick-data-bars',
  'bar-debug',
  'profiler',
  'axis-desk',
  'axis-desk-flow',
  'logs',
  'glyphs',
  'colors',
  'post-preview',
  'statusbar',
] as const;

const OPTIONAL_SHOT_NAMES = ['theme-light', 'chart-draw-tools', 'chart-data-window'] as const;

const QUICK_INPUT_SHOTS = new Set(['pick-data', 'pick-data-bars', 'statusbar']);
const NO_DESK_SHOTS = new Set(['bar-debug']);

const DESK_MARKER = "document.querySelectorAll('.flow__disclose').length === 2";
const CHART_MARKER = "document.getElementById('chart-toolbar') !== null";
const THEME_CLASS_DARK = 'hoox-sh-axis-ide-themes-hoox-axis-dark-color-theme-json';
const THEME_CLASS_LIGHT = 'hoox-sh-axis-ide-themes-hoox-axis-light-color-theme-json';

type Command = {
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

type ThemeExpectation = {
  label: string;
  classToken: string;
  colors: Record<
    'editorBg' | 'activityBg' | 'sidebarBg' | 'statusBg' | 'titleBg' | 'panelBg' | 'tabActiveBg',
    string
  >;
  tokens: {
    comment: string;
    directive: string;
    string: string;
    keyword: string;
    number: string;
  };
  activityRgb: [number, number, number];
};

type ShotProbe = {
  wbClass: string;
  vars: Record<string, string>;
  toasts: number;
  quickInputVisible: boolean;
  sidebarWidth: number;
  titleBarText: string;
  breadcrumbText: string;
  token: {
    pine: boolean;
    comment: string | null;
    directive: string | null;
    string: string | null;
    number: string | null;
    keyword: string | null;
    forbidden: string[];
    sample: Array<[string, string]>;
  };
  desk:
    | { present: false }
    | {
        present: true;
        overflow: boolean;
        problems: Array<Record<string, unknown>>;
      };
  debugToolbar: boolean;
  profilerChipLines: number;
  chart: {
    present: boolean;
    debugCursor: boolean;
    toolbarScrollLeft: number;
  };
};

type Shot = {
  name: string;
  bytes: number;
  width: number;
  height: number;
  colors: number;
  stddev: number;
  sha256: string;
  sidebarWidth: number;
  themeClass: string;
  token: ShotProbe['token'];
  note?: string;
};

type LocalEngineStatus = {
  available: boolean;
  reason?: string;
  python?: string;
  cwd?: string;
};

const repoRoot = path.resolve(__dirname, '../..');
const shotDir = path.join(repoRoot, 'media', 'screenshots');
const testDir = path.join(repoRoot, '.vscode-test');
// Extensions live under a clean /tmp path (no home directory or username) so
// any absolute path that reaches the AXIS Run output (bundled Pyodide path)
// stays free of personal path segments in the screenshot.
const captureExtensionsDir = path.join(os.tmpdir(), 'axis-ide-capture-extensions');
const protocolFile = path.join(testDir, 'capture.json');
const protocolErrorFile = `${protocolFile}.error`;
const heroFramesDir = path.join(testDir, 'hero-frames');
const proofFile = path.join(testDir, 'screenshot-proof.json');
const localEngineStatusFile = path.join(testDir, 'local-engine', 'status.json');

const taken: Shot[] = [];
const startedAt = Date.now();
let expectedShots: string[] = [];
let wanted = new Set<string>();
let heroIntervalMs = 125;
let localEngineStatus: LocalEngineStatus = { available: false, reason: 'not prepared' };

function log(message: string): void {
  console.log(`[axis-ide screenshots] ${message}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeHex(value: string): string {
  const raw = String(value ?? '').trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(raw);
  if (short) {
    const [r, g, b] = short[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(raw);
  if (rgb) {
    const hex = (n: number) => Number(n).toString(16).padStart(2, '0');
    return `#${hex(Number(rgb[1]))}${hex(Number(rgb[2]))}${hex(Number(rgb[3]))}`;
  }
  return raw;
}

function parseRgb(value: string): [number, number, number] | undefined {
  const raw = String(value ?? '').trim();
  const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(raw);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /^#([0-9a-fA-F]{6})$/.exec(raw);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return undefined;
}

function rgbCss(rgb: [number, number, number]): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function themeRuleColor(theme: { tokenColors?: unknown }, scopeNeedle: string): string {
  const rules = Array.isArray(theme.tokenColors) ? theme.tokenColors : [];
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue;
    const rec = rule as { scope?: unknown; settings?: { foreground?: unknown } };
    const scopes = Array.isArray(rec.scope) ? rec.scope : [rec.scope];
    if (scopes.includes(scopeNeedle) && typeof rec.settings?.foreground === 'string') {
      return normalizeHex(rec.settings.foreground);
    }
  }
  throw new Error(`theme token rule missing for scope ${scopeNeedle}`);
}

function loadThemeExpectation(relFile: string, classToken: string): ThemeExpectation {
  const file = path.join(repoRoot, relFile);
  const theme = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    name?: string;
    colors?: Record<string, string>;
    tokenColors?: unknown;
  };
  const colors = theme.colors ?? {};
  const pick = (key: string): string => {
    const value = colors[key];
    if (typeof value !== 'string') throw new Error(`${relFile} missing color ${key}`);
    return normalizeHex(value);
  };
  const activity = pick('activityBar.background');
  return {
    label: theme.name ?? classToken,
    classToken,
    colors: {
      editorBg: pick('editor.background'),
      activityBg: activity,
      sidebarBg: pick('sideBar.background'),
      statusBg: pick('statusBar.background'),
      titleBg: pick('titleBar.activeBackground'),
      panelBg: pick('panel.background'),
      tabActiveBg: pick('tab.activeBackground'),
    },
    tokens: {
      comment: themeRuleColor(theme, 'comment'),
      directive: themeRuleColor(theme, 'keyword.control.directive.pinescript'),
      string: themeRuleColor(theme, 'string.quoted.double.pinescript'),
      keyword: themeRuleColor(theme, 'keyword.control.conditional.pinescript'),
      number: themeRuleColor(theme, 'constant.numeric.integer.pinescript'),
    },
    activityRgb: parseRgb(activity) ?? [0, 0, 0],
  };
}

const DARK_THEME = loadThemeExpectation('themes/hoox-axis-dark-color-theme.json', THEME_CLASS_DARK);
const LIGHT_THEME = loadThemeExpectation(
  'themes/hoox-axis-light-color-theme.json',
  THEME_CLASS_LIGHT,
);

const FORBIDDEN_COLORS = new Set([
  '#000c18',
  '#10192c',
  '#051336',
  '#060621',
  '#1e1e1e',
  '#007acc',
  '#ce9178',
  '#569cd6',
  '#6a9955',
  '#b5cea8',
  '#22aa44',
]);

const FORBIDDEN_RGB_CSS = new Set([
  'rgb(0, 12, 24)',
  'rgb(16, 25, 44)',
  'rgb(5, 19, 51)',
  'rgb(30, 30, 30)',
  'rgb(0, 122, 204)',
  'rgb(206, 145, 120)',
  'rgb(86, 156, 214)',
  'rgb(106, 153, 85)',
  'rgb(181, 206, 168)',
  'rgb(34, 170, 68)',
]);

function writeProtocol(value: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(protocolFile), { recursive: true });
  const tmp = `${protocolFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, protocolFile);
}

function readProtocol(): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(protocolFile, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port ? resolve(port) : reject(new Error('no free port'))));
    });
  });
}

/**
 * Wipe the disposable test user-data (window state, stale token-color
 * overrides, ghost workspaces, and a webview service-worker store that goes
 * blank when it half-survives) so every capture run boots a fresh window and
 * the webview service worker registers cleanly. Extensions live in a sibling
 * directory (`.vscode-test/extensions`) and are untouched.
 */
function resetWindowState(): void {
  fs.rmSync(path.join(testDir, 'user-data'), { recursive: true, force: true });
  fs.rmSync(protocolFile, { force: true });
  fs.rmSync(protocolErrorFile, { force: true });
  fs.rmSync(path.join(testDir, 'capture-suite.log'), { force: true });
  fs.rmSync(heroFramesDir, { recursive: true, force: true });
  fs.rmSync(path.join(testDir, 'capture-fixtures'), { recursive: true, force: true });
}

/**
 * Install the repo extension into the disposable extensions dir as a normal
 * extension (real folder with symlinks to the live build output) plus a tiny
 * driver extension that runs `out/test/capture.js` on startup.
 *
 * Why not `--extensionDevelopmentPath` + `--extensionTestsPath`: in extension
 * development mode VS Code prepends `[Extension Development Host]` to the
 * window title (no setting can remove it) and auto-selects a builtin theme
 * because `.vscode-test` lives inside the development path. Installing the
 * same build as a normal extension keeps the real UI, the clean AXIS IDE
 * title, and the HOOX AXIS theme. The driver extension is removed after the
 * run so the regular Electron test suite keeps its own dev-host setup.
 */
const CAPTURE_EXT_PREFIX = 'axis-capture.axis-capture-driver-';
function installCaptureExtensions(): { cleanup: () => void } {
  const extensionsDir = captureExtensionsDir;
  fs.rmSync(extensionsDir, { recursive: true, force: true });
  fs.mkdirSync(extensionsDir, { recursive: true });
  // Bring the installed dependency (PYNE) along into the clean extensions dir.
  const sourceExtensionsDir = path.join(testDir, 'extensions');
  if (fs.existsSync(sourceExtensionsDir)) {
    for (const entry of fs.readdirSync(sourceExtensionsDir)) {
      if (entry.startsWith('hoox-sh.pyne-')) {
        fs.cpSync(
          path.join(sourceExtensionsDir, entry),
          path.join(extensionsDir, entry),
          { recursive: true },
        );
      }
    }
  }
  const version = String(
    (JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { version?: string })
      .version ?? '0.0.0',
  );
  const axisFolder = path.join(extensionsDir, `hoox-sh.axis-ide-${version}`);
  fs.mkdirSync(axisFolder, { recursive: true });
  for (const name of [
    'package.json',
    'out',
    'dist',
    'themes',
    'media',
    'syntaxes',
    'snippets',
    'language-configuration.json',
    'vendor',
  ]) {
    const source = path.join(repoRoot, name);
    if (fs.existsSync(source)) {
      // Real copies (not symlinks): VS Code attributes API calls and debugger
      // contributions by resolved path, and symlinks resolve outside the
      // installed extension folder.
      fs.cpSync(source, path.join(axisFolder, name), { recursive: true });
    }
  }
  const driverFolder = path.join(extensionsDir, `${CAPTURE_EXT_PREFIX}0.0.1`);
  fs.mkdirSync(path.join(driverFolder, 'out', 'test'), { recursive: true });
  buildSync({
    entryPoints: [path.join(repoRoot, 'src', 'test', 'capture.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    outfile: path.join(driverFolder, 'out', 'test', 'capture.js'),
    logLevel: 'silent',
  });
  fs.writeFileSync(
    path.join(driverFolder, 'package.json'),
    `${JSON.stringify(
      {
        name: 'axis-capture-driver',
        publisher: 'axis-capture',
        version: '0.0.1',
        engines: { vscode: '^1.95.0' },
        main: './extension.js',
        activationEvents: ['onStartupFinished'],
      },
      null,
      2,
    )}\n`,
  );
  fs.writeFileSync(
    path.join(driverFolder, 'extension.js'),
    [
      "const fs = require('fs');",
      `const protocol = ${JSON.stringify(protocolFile)};`,
      'exports.activate = () => {',
      "  const cap = require('./out/test/capture.js');",
      '  Promise.resolve(cap.run()).catch((err) => {',
      "    try { fs.writeFileSync(`${protocol}.error`, String((err && err.stack) || err)); } catch {}",
      "    console.error('[axis-ide capture] failed', err);",
      '  });',
      '};',
      'exports.deactivate = () => {};',
      '',
    ].join('\n'),
  );
  // Drop the extension scan cache so VS Code picks up the fresh folders.
  fs.rmSync(path.join(extensionsDir, 'extensions.json'), { force: true });
  fs.rmSync(path.join(extensionsDir, '.obsolete'), { force: true });
  return {
    cleanup: () => {
      fs.rmSync(extensionsDir, { recursive: true, force: true });
    },
  };
}

/**
 * Deterministic user-scoped settings for the capture run. The test user-data
 * accumulates leftovers from earlier sessions; the runner replaces them so the
 * capture window is clean. Chrome cleanup (command center off, clean window
 * title, breadcrumbs off, Git parent-repo prompt disabled) lives here only —
 * not in product defaults.
 */
function writeUserSettings(): void {
  const target = path.join(testDir, 'user-data', 'User', 'settings.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const settings = {
    'workbench.startupEditor': 'none',
    'workbench.colorTheme': 'HOOX AXIS',
    'window.autoDetectColorScheme': false,
    'window.commandCenter': false,
    'window.title': 'AXIS IDE',
    'breadcrumbs.enabled': false,
    'editor.fontSize': 15,
    'editor.minimap.enabled': false,
    'workbench.editor.enablePreview': false,
    'workbench.tips.enabled': false,
    'update.mode': 'none',
    'extensions.ignoreRecommendations': true,
    'extensions.autoCheckUpdates': false,
    'extensions.autoUpdate': false,
    'telemetry.telemetryLevel': 'off',
    'git.openRepositoryInParentFolders': 'never',
    'git.enabled': false,
    'git.autofetch': false,
    'git.detectSubmodules': false,
    'pynescript.syntaxHighlighting': 'none',
    'files.associations': {
      '*.pine': 'pinescript',
      '*.pyne': 'pinescript',
    },
    'axis.chart.useMockBars': true,
    'axis.chart.location': 'file',
    'axis.profiler.enabled': false,
  };
  fs.writeFileSync(target, `${JSON.stringify(settings, null, '\t')}\n`);
}

/**
 * Extract the bundled backend wheel under `.vscode-test/local-engine` and check
 * whether the host Python can import its dependencies. The profiler shot uses
 * this real local engine over loopback when available; otherwise the shot is
 * deferred with the exact blocker (never fabricated).
 */
function prepareLocalEngine(): LocalEngineStatus {
  const python = 'python3';
  const wheel = path.join(repoRoot, 'media', 'engine', 'hoox_pyne_backend-0.7.0-py3-none-any.whl');
  const engineDir = path.join(testDir, 'local-engine');
  const backendRoot = path.join(engineDir, 'backend-root');
  fs.mkdirSync(engineDir, { recursive: true });
  try {
    if (!fs.existsSync(wheel)) {
      return { available: false, reason: `bundled backend wheel missing: ${wheel}` };
    }
    const deps = spawnSync(
      python,
      ['-c', 'import flask, numpy, numba, matplotlib, redis, pynescript'],
      { encoding: 'utf8', cwd: engineDir },
    );
    if (deps.status !== 0) {
      const detail = `${deps.stderr ?? ''} ${deps.stdout ?? ''}`.trim().split('\n').slice(-1)[0];
      return {
        available: false,
        reason: `${python} cannot import the backend dependencies (${detail || `exit ${deps.status}`})`,
      };
    }
    fs.rmSync(backendRoot, { recursive: true, force: true });
    fs.mkdirSync(backendRoot, { recursive: true });
    const unzip = spawnSync(python, ['-m', 'zipfile', '-e', wheel, backendRoot], {
      encoding: 'utf8',
      cwd: engineDir,
    });
    if (unzip.status !== 0 || !fs.existsSync(path.join(backendRoot, 'backend', 'app.py'))) {
      return {
        available: false,
        reason: `could not extract ${path.basename(wheel)}: ${(unzip.stderr ?? '').trim() || `exit ${unzip.status}`}`,
      };
    }
    return { available: true, python, cwd: backendRoot };
  } catch (err) {
    return { available: false, reason: (err as Error).message };
  }
}

async function frameWithMarker(page: Page, marker: string, timeoutMs: number): Promise<Frame> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    for (const frame of page.frames()) {
      try {
        if (await frame.evaluate(marker)) return frame;
      } catch {
        // Frame may be mid-navigation; keep looking.
      }
    }
    if (Date.now() > deadline) {
      const dump: string[] = [];
      for (const frame of page.frames()) {
        try {
          const text = String(
            await frame.evaluate(
              "(document.documentElement?.outerHTML ?? '').replace(/\\n/g, ' ').slice(0, 3000)",
            ),
          );
          dump.push(`${frame.url().slice(0, 90)} => "${text}"`);
        } catch {
          dump.push(`${frame.url().slice(0, 90)} => <evaluate failed>`);
        }
      }
      throw new Error(
        `no frame matching ${marker} within ${timeoutMs}ms (frame dump: ${dump.join(' || ')})`,
      );
    }
    await sleep(200);
  }
}

async function findFrame(page: Page, marker: string): Promise<Frame | undefined> {
  for (const frame of page.frames()) {
    try {
      if (await frame.evaluate(marker)) return frame;
    } catch {
      // Detached or mid-reload; try the next frame.
    }
  }
  return undefined;
}

/**
 * Park the pointer away from the chart (so no hover crosshair), clear any
 * mouseleave-crosshair, and reset the chart toolbar horizontal scroll so the
 * first controls (Draw/Layers/Data/Legend) stay visible after Playwright had
 * to scroll them out of view to click a far-right toolbar button.
 */
async function resetChartChrome(page: Page): Promise<void> {
  await page.mouse.move(2, 2).catch(() => undefined);
  const frame = await findFrame(page, CHART_MARKER);
  if (frame) {
    try {
      await frame.evaluate(() => {
        const bar = document.getElementById('chart-toolbar');
        if (bar instanceof HTMLElement) bar.scrollLeft = 0;
        const host = document.getElementById('chart-host');
        for (const target of [host, ...document.querySelectorAll('#chart-host canvas')]) {
          if (target instanceof Element) {
            target.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
          }
        }
      });
    } catch {
      // chart frame mid-repaint; the next shot waits for its markers again
    }
  }
  await sleep(120);
}

/**
 * Evaluate an expression in the first frame matching the marker. Frame
 * handles go stale whenever a webview repaints (the desk and pane webviews
 * reassign `webview.html`, which recreates their iframes), so every call
 * re-finds its frame instead of holding a handle.
 */
async function evalInFrame(
  page: Page,
  marker: string,
  expression: string,
): Promise<unknown | undefined> {
  for (const frame of page.frames()) {
    try {
      if (await frame.evaluate(marker)) return await frame.evaluate(expression);
    } catch {
      // Detached or mid-reload; try the next frame.
    }
  }
  return undefined;
}

async function waitForProbe(
  label: string,
  probe: () => Promise<unknown>,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe().catch(() => undefined);
    if (value) return;
    if (Date.now() > deadline) {
      throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}`);
    }
    await sleep(200);
  }
}

/** The workbench page, discovered lazily once the suite opened the Pine editor. */
async function ensurePage(context: BrowserContext): Promise<{ page: Page; cdp: CDPSession }> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    for (const candidate of context.pages()) {
      try {
        // Bind to the window that actually shows the anchor tab: only the
        // tests' window has the desk and the chart.
        if (
          await candidate.evaluate(
            "[...document.querySelectorAll('.tab .label-name')].some((e) => (e.textContent ?? '').trim() === 'axis-capture-anchor.pine')",
          )
        ) {
          // Headless ozone ignores --window-size and defaults to 400x270, so
          // the viewport is set with CDP Emulation. Do NOT close other targets
          // here: webview OOPIFs can surface as context pages over CDP, and
          // closing one blanks the webview.
          const cdp = await context.newCDPSession(candidate);
          await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: WINDOW_W,
            height: WINDOW_H,
            deviceScaleFactor: 1,
            mobile: false,
          });
          await sleep(700);
          const [innerW, innerH] = (await candidate.evaluate(
            '[window.innerWidth, window.innerHeight]',
          )) as [number, number];
          log(`workbench window is ${innerW}x${innerH}`);
          if (innerW !== WINDOW_W || innerH !== WINDOW_H) {
            throw new Error(
              `viewport override failed: expected ${WINDOW_W}x${WINDOW_H}, got ${innerW}x${innerH}`,
            );
          }
          return { page: candidate, cdp };
        }
      } catch {
        // Not a workbench page yet; keep looking.
      }
    }
    if (Date.now() > deadline) throw new Error('workbench page not found over CDP');
    await sleep(300);
  }
}

async function readSidebarRect(
  page: Page,
): Promise<{ x: number; y: number; w: number; h: number; right: number; bottom: number } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('.part.sidebar');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  });
}

/** Drag the primary sidebar sash so the sidebar is SIDEBAR_TARGET_W wide. */
async function setSidebarWidth(page: Page, target: number): Promise<number> {
  await waitForProbe(
    'sidebar visible',
    async () => {
      const rect = await readSidebarRect(page);
      return rect && rect.w > 100 ? true : undefined;
    },
    30_000,
  );
  const rect = await readSidebarRect(page);
  if (!rect) throw new Error('sidebar part not found');
  if (Math.abs(rect.w - target) <= 2) return rect.w;
  const sashes = await page.evaluate(() =>
    [...document.querySelectorAll('.monaco-sash.vertical')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
        disabled: el.classList.contains('disabled'),
      };
    }),
  );
  const candidates = sashes
    .filter((s) => Math.abs(s.x - (rect.right - 2)) <= 8 && s.y < rect.bottom && s.y + s.h > rect.y)
    .sort((a, b) => Number(a.disabled) - Number(b.disabled));
  const sash = candidates[0];
  if (!sash) throw new Error(`no vertical sash found near sidebar right edge ${rect.right}`);
  const startX = sash.x + sash.w / 2;
  const y = rect.y + Math.min(200, Math.max(40, rect.h / 2));
  const targetX = rect.x + target;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX + (targetX > startX ? 20 : -20), y, { steps: 4 });
  await page.mouse.move(targetX, y, { steps: 12 });
  await page.mouse.up();
  await sleep(500);
  let after = await readSidebarRect(page);
  if (!after) throw new Error('sidebar disappeared after resize');
  if (Math.abs(after.w - target) > SIDEBAR_TOLERANCE) {
    // One retry with the freshly measured edge.
    const retrySashes = await page.evaluate(() =>
      [...document.querySelectorAll('.monaco-sash.vertical')].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, disabled: el.classList.contains('disabled') };
      }),
    );
    const retry = retrySashes
      .filter((s) => Math.abs(s.x - (after!.right - 2)) <= 8 && s.y < after!.bottom && s.y + s.h > after!.y)
      .sort((a, b) => Number(a.disabled) - Number(b.disabled))[0];
    if (retry) {
      const x0 = retry.x + retry.w / 2;
      const y0 = after.y + Math.min(200, Math.max(40, after.h / 2));
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x0 + 20, y0, { steps: 4 });
      await page.mouse.move(after.x + target, y0, { steps: 12 });
      await page.mouse.up();
      await sleep(500);
      after = await readSidebarRect(page);
    }
  }
  if (!after) throw new Error('sidebar disappeared after resize retry');
  log(`sidebar width is ${Math.round(after.w)}px (target ${target}px)`);
  if (Math.abs(after.w - target) > SIDEBAR_TOLERANCE) {
    throw new Error(
      `sidebar width ${Math.round(after.w)}px is outside ${target}±${SIDEBAR_TOLERANCE}px`,
    );
  }
  return after.w;
}

async function readPanelRect(
  page: Page,
): Promise<{ x: number; y: number; w: number; h: number; right: number; bottom: number } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('.part.panel');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
  });
}

/** Drag the horizontal panel sash so the bottom panel is `target` px tall. */
async function setPanelHeight(page: Page, target: number): Promise<number> {
  const rect = await readPanelRect(page);
  if (!rect || rect.h <= 1) throw new Error('bottom panel is not open');
  if (Math.abs(rect.h - target) <= 4) return rect.h;
  const sashes = await page.evaluate(() =>
    [...document.querySelectorAll('.monaco-sash.horizontal')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
        disabled: el.classList.contains('disabled'),
      };
    }),
  );
  const candidates = sashes
    .filter(
      (s) =>
        Math.abs(s.y - (rect.y - 2)) <= 12 &&
        s.x < rect.right &&
        s.x + s.w > rect.x &&
        s.w > 100,
    )
    .sort((a, b) => Math.abs(a.y - rect.y) - Math.abs(b.y - rect.y));
  const sash = candidates[0];
  if (!sash) throw new Error(`no horizontal sash found near panel top ${rect.y}`);
  const x = rect.x + Math.min(300, rect.w / 2);
  const startY = sash.y + sash.h / 2;
  const targetY = rect.bottom - target;
  await page.mouse.move(x, startY);
  await page.mouse.down();
  await page.mouse.move(x, startY + (targetY > startY ? 20 : -20), { steps: 4 });
  await page.mouse.move(x, targetY, { steps: 12 });
  await page.mouse.up();
  await sleep(450);
  const after = await readPanelRect(page);
  if (!after) throw new Error('bottom panel disappeared after resize');
  log(`panel height is ${Math.round(after.h)}px (target ${target}px)`);
  if (Math.abs(after.h - target) > 18) {
    throw new Error(`panel height ${Math.round(after.h)}px is outside ${target}±18px`);
  }
  return after.h;
}

/** Collapse every AXIS bottom-panel view except `keepTitle` so it gets the width. */
async function focusPanelView(page: Page, keepTitle: string): Promise<void> {
  await page.evaluate((keep) => {
    const want = keep.trim().toLowerCase();
    for (const pane of document.querySelectorAll('.part.panel .pane')) {
      const header = pane.querySelector('.pane-header');
      if (!(header instanceof HTMLElement)) continue;
      const title = (header.querySelector('.title')?.textContent ?? '').trim().toLowerCase();
      const expanded = header.classList.contains('expanded');
      const shouldExpand = title === want;
      if (expanded !== shouldExpand) {
        const twisty = header.querySelector('.twisty-container');
        if (twisty instanceof HTMLElement) twisty.click();
        else header.click();
      }
    }
  }, keepTitle);
  await sleep(350);
  const widths = await page.evaluate(() =>
    [...document.querySelectorAll('.part.panel .pane')].map((pane) => {
      const header = pane.querySelector('.pane-header');
      const title = (header?.querySelector('.title')?.textContent ?? '').trim();
      const r = pane.getBoundingClientRect();
      return { title, w: Math.round(r.width), expanded: header?.classList.contains('expanded') };
    }),
  );
  log(`panel views: ${JSON.stringify(widths)}`);
}

async function dismissNotifications(page: Page): Promise<number> {
  let dismissed = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const count = await page.evaluate(() =>
      [...document.querySelectorAll('.notifications-toasts .notification-toast')].filter((el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      }).length,
    );
    if (count === 0) return dismissed;
    await page.evaluate(() => {
      const toasts = [...document.querySelectorAll('.notifications-toasts .notification-toast')];
      for (const toast of toasts) {
        const buttons = [...toast.querySelectorAll('a.action-label, button, .codicon')];
        const close = buttons.find((el) => {
          const label = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${el.className ?? ''}`;
          return /clear notification|close notification|codicon-close|codicon-clear/i.test(label);
        });
        if (close instanceof HTMLElement) {
          close.click();
          dismissed += 1;
        }
      }
    });
    await sleep(300);
  }
  const left = await page.evaluate(() =>
    [...document.querySelectorAll('.notifications-toasts .notification-toast')].filter((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).length,
  );
  if (left > 0) throw new Error(`notification toast still visible (${left})`);
  return dismissed;
}

async function probeShotState(page: Page, shotName: string): Promise<ShotProbe> {
  const base = await page.evaluate(() => {
    const wb = document.querySelector('.monaco-workbench');
    const cs = wb ? getComputedStyle(wb) : undefined;
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const toasts = [...document.querySelectorAll('.notifications-toasts .notification-toast')].filter(
      visible,
    ).length;
    const quick = document.querySelector('.quick-input-widget');
    const sidebar = document.querySelector('.part.sidebar');
    const lines = [...document.querySelectorAll('.view-lines .view-line')];
    const hasPineTab = [...document.querySelectorAll('.tab .label-name')].some((el) =>
      (el.textContent ?? '').trim().endsWith('.pine'),
    );
    const isPine =
      hasPineTab && lines.some((line) => (line.textContent ?? '').includes('//@version'));
    let token: ShotProbe['token'] = {
      pine: false,
      comment: null,
      directive: null,
      string: null,
      number: null,
      keyword: null,
      forbidden: [],
      sample: [],
    };
    if (isPine) {
      const spans = [...document.querySelectorAll('.view-lines .view-line span')].filter(
        (span) => span.children.length === 0 && (span.textContent ?? '').trim().length > 0,
      );
      const find = (re: RegExp): Element | undefined =>
        spans.find((span) => re.test((span.textContent ?? '').replace(/\u00a0/g, ' ')));
      const color = (el: Element | undefined): string | null =>
        el ? getComputedStyle(el).color : null;
      const directive = find(/^\/\/@version/);
      const comment = find(/^\/\/(?!@version)/);
      const string = find(/"AXIS |"SMA"|"Close"|"Length"|"Source"|"Demo"/);
      const number = find(/^\d+$/);
      const keyword = find(/^(if|plot|indicator|strategy|input)$/);
      token = {
        pine: true,
        comment: color(comment),
        directive: color(directive),
        string: color(string),
        number: color(number),
        keyword: color(keyword),
        forbidden: spans
          .map((span) => getComputedStyle(span).color)
          .filter((c) =>
            [
              'rgb(0, 12, 24)',
              'rgb(16, 25, 44)',
              'rgb(5, 19, 51)',
              'rgb(30, 30, 30)',
              'rgb(0, 122, 204)',
              'rgb(206, 145, 120)',
              'rgb(86, 156, 214)',
              'rgb(106, 153, 85)',
              'rgb(181, 206, 168)',
              'rgb(34, 170, 68)',
            ].includes(c),
          )
          .slice(0, 5),
        sample: spans.slice(0, 14).map((span) => [span.textContent ?? '', getComputedStyle(span).color]),
      };
    }
    const titleBar = document.querySelector('.part.titlebar');
    const crumbs = document.querySelector('.breadcrumbs');
    const debugToolbarEl = document.querySelector('.debug-toolbar');
    const debugToolbar = debugToolbarEl ? visible(debugToolbarEl) : false;
    const profilerFound = new Set();
    for (const root of document.querySelectorAll('.view-lines, .view-overlays')) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        for (const pseudo of ['::before', '::after']) {
          let content = '';
          try { content = getComputedStyle(el, pseudo).content || ''; } catch {}
          if (/\d+(\.\d+)?%/.test(content)) profilerFound.add(el.closest('.view-line') || el);
        }
        if (/\d+(\.\d+)?%/.test(el.textContent || '') && el.children.length === 0) {
          profilerFound.add(el.closest('.view-line') || el);
        }
      }
    }
    return {
      wbClass: wb?.className ?? '',
      debugToolbar,
      profilerChipLines: profilerFound.size,
      vars: {
        editorBg: cs?.getPropertyValue('--vscode-editor-background').trim() ?? '',
        activityBg: cs?.getPropertyValue('--vscode-activityBar-background').trim() ?? '',
        sidebarBg: cs?.getPropertyValue('--vscode-sideBar-background').trim() ?? '',
        statusBg: cs?.getPropertyValue('--vscode-statusBar-background').trim() ?? '',
        titleBg: cs?.getPropertyValue('--vscode-titleBar-activeBackground').trim() ?? '',
        panelBg: cs?.getPropertyValue('--vscode-panel-background').trim() ?? '',
        tabActiveBg: cs?.getPropertyValue('--vscode-tab-activeBackground').trim() ?? '',
      },
      toasts,
      quickInputVisible: quick ? visible(quick) : false,
      sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : 0,
      titleBarText: titleBar ? (titleBar as HTMLElement).innerText : '',
      breadcrumbText: crumbs ? (crumbs as HTMLElement).innerText : '',
      token,
    };
  });
  const deskFrame = await findFrame(page, DESK_MARKER);
  let desk: ShotProbe['desk'] = { present: false };
  if (deskFrame) {
    const deskProbe = (await deskFrame.evaluate(`(() => {
      const root = document.documentElement;
      const overflow = root.scrollWidth > root.clientWidth + 1;
      const selectors = '.btn__label, .flow__summary-label, .flow__summary-value, .flow__title, .flow__opp, .flow__share-label, h1, .pill';
      const problems = [];
      const brokenWord = (el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const text = node.nodeValue || '';
          const re = /\\S+/g;
          let m;
          while ((m = re.exec(text))) {
            const range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            if (range.getClientRects().length > 1) return m[0];
          }
        }
        return null;
      };
      for (const el of document.querySelectorAll(selectors)) {
        const style = getComputedStyle(el);
        const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.25;
        const rect = el.getBoundingClientRect();
        const clippedX = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
        const clippedY = el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1;
        const broken = brokenWord(el);
        let multiLine = false;
        if (el.classList.contains('btn__label') || el.tagName === 'H1') {
          const range = document.createRange();
          range.selectNodeContents(el);
          multiLine = range.getClientRects().length > 1;
        }
        const tooTall = rect.height > lh * 1.7 + 2 && (el.classList.contains('btn__label') || el.tagName === 'H1');
        if (clippedX || clippedY || broken || multiLine || tooTall) {
          problems.push({
            cls: el.className || el.tagName,
            text: (el.textContent || '').trim().slice(0, 60),
            clippedX,
            clippedY,
            broken,
            multiLine,
            h: Math.round(rect.height),
            lh: Math.round(lh),
          });
        }
      }
      return { present: true, overflow, problems };
    })()`)) as { present: true; overflow: boolean; problems: Array<Record<string, unknown>> };
    desk = deskProbe;
  }
  let chart: ShotProbe['chart'] = { present: false, debugCursor: false, toolbarScrollLeft: 0 };
  const chartFrame = await findFrame(page, CHART_MARKER);
  if (chartFrame) {
    try {
      chart = await chartFrame.evaluate(() => {
        const cursor = document.getElementById('chart-debug-cursor');
        const cursorVisible = cursor
          ? !cursor.hidden && cursor.getBoundingClientRect().width > 0
          : false;
        const bar = document.getElementById('chart-toolbar');
        return {
          present: true,
          debugCursor: cursorVisible,
          toolbarScrollLeft: bar instanceof HTMLElement ? Math.round(bar.scrollLeft) : 0,
        };
      });
    } catch {
      chart = { present: false, debugCursor: false, toolbarScrollLeft: 0 };
    }
  }
  void shotName;
  return { ...base, desk, chart };
}

function validateShotProbe(name: string, probe: ShotProbe): ThemeExpectation {
  const theme = name === 'theme-light' ? LIGHT_THEME : DARK_THEME;
  const fail = (message: string): never => {
    throw new Error(`shot ${name} gate failed: ${message}`);
  };
  if (!probe.wbClass.includes(theme.classToken)) {
    fail(`theme class missing ${theme.classToken} (got "${probe.wbClass}")`);
  }
  for (const [key, expected] of Object.entries(theme.colors)) {
    const actual = normalizeHex(probe.vars[key] ?? '');
    if (actual !== expected) fail(`${key} is ${actual || 'empty'}, expected ${expected}`);
    if (FORBIDDEN_COLORS.has(actual)) fail(`${key} uses forbidden palette color ${actual}`);
  }
  if (probe.toasts !== 0) fail(`${probe.toasts} notification toast(s) visible`);
  const quickAllowed = QUICK_INPUT_SHOTS.has(name);
  if (quickAllowed && !probe.quickInputVisible) fail('expected quick input widget is not visible');
  if (!quickAllowed && probe.quickInputVisible) fail('unexpected quick input widget visible');
  if (probe.titleBarText.includes('Extension Development Host')) {
    fail('title bar contains Extension Development Host');
  }
  if (/\/mnt\/|\/home\//.test(probe.breadcrumbText)) {
    fail(`breadcrumb leaks an absolute path: ${probe.breadcrumbText.slice(0, 80)}`);
  }
  if (
    Math.abs(probe.sidebarWidth - SIDEBAR_TARGET_W) > SIDEBAR_TOLERANCE
  ) {
    fail(
      `sidebar width ${Math.round(probe.sidebarWidth)}px is outside ${SIDEBAR_TARGET_W}±${SIDEBAR_TOLERANCE}px`,
    );
  }
  if (!probe.desk.present && !NO_DESK_SHOTS.has(name)) fail('AXIS desk frame is not visible');
  if (probe.desk.present) {
    if (probe.desk.overflow) fail('desk document has horizontal overflow');
    if (probe.desk.problems.length > 0) {
      fail(`desk labels wrap/break/clip: ${JSON.stringify(probe.desk.problems.slice(0, 6))}`);
    }
  }
  if (name !== 'bar-debug' && probe.debugToolbar) fail('stale debug toolbar is visible');
  if (name === 'bar-debug' && !probe.debugToolbar) fail('debug toolbar is missing');
  if (name !== 'profiler' && probe.profilerChipLines > 0) {
    fail(`stale profiler chips present on ${probe.profilerChipLines} line(s)`);
  }
  if (name === 'profiler' && probe.profilerChipLines < 2) {
    fail(`expected profiler chips on >=2 lines, found ${probe.profilerChipLines}`);
  }
  if (probe.chart.present) {
    if (name !== 'bar-debug' && probe.chart.debugCursor) fail('stale chart debug cursor is visible');
    if (probe.chart.toolbarScrollLeft !== 0) {
      fail(`chart toolbar is horizontally scrolled (${probe.chart.toolbarScrollLeft}px)`);
    }
  }
  if (probe.token.pine) {
    const expectedString = rgbCss(parseRgb(theme.tokens.string) ?? [0, 0, 0]);
    const expectedComment = rgbCss(parseRgb(theme.tokens.comment) ?? [0, 0, 0]);
    const expectedDirective = rgbCss(parseRgb(theme.tokens.directive) ?? [0, 0, 0]);
    const expectedKeyword = rgbCss(parseRgb(theme.tokens.keyword) ?? [0, 0, 0]);
    const expectedNumber = rgbCss(parseRgb(theme.tokens.number) ?? [0, 0, 0]);
    if (probe.token.forbidden.length > 0) {
      fail(`forbidden token colors present: ${probe.token.forbidden.join(', ')}`);
    }
    if (!probe.token.string) {
      fail(
        `Pine string token not found in editor DOM (sample=${JSON.stringify(probe.token.sample)})`,
      );
    }
    if (probe.token.string !== expectedString) {
      fail(`Pine string token is ${probe.token.string}, expected ${expectedString}`);
    }
    if (!probe.token.directive) fail('Pine directive token not found in editor DOM');
    if (probe.token.directive !== expectedDirective) {
      fail(`Pine directive token is ${probe.token.directive}, expected ${expectedDirective}`);
    }
    if (probe.token.comment && probe.token.comment !== expectedComment) {
      fail(`Pine comment token is ${probe.token.comment}, expected ${expectedComment}`);
    }
    if (probe.token.keyword && probe.token.keyword !== expectedKeyword) {
      fail(`Pine keyword token is ${probe.token.keyword}, expected ${expectedKeyword}`);
    }
    if (probe.token.number && probe.token.number !== expectedNumber) {
      fail(`Pine number token is ${probe.token.number}, expected ${expectedNumber}`);
    }
  }
  return theme;
}

function pngDimensions(file: string): { width: number; height: number } {
  const buf = fs.readFileSync(file);
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`${file} is not a PNG`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function samplePixelRgb(file: string, x: number, y: number): [number, number, number] {
  const raw = execFileSync('magick', [file, '-format', `%[pixel:p{${x},${y}}]`, 'info:'], {
    encoding: 'utf8',
  }).trim();
  const parsed = parseRgb(raw);
  if (!parsed) throw new Error(`could not parse pixel ${raw} from ${path.basename(file)}`);
  return parsed;
}

function sha256File(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function identifyInfo(file: string): { width: number; height: number; colors: number; stddev: number } {
  const info = execFileSync('identify', ['-format', '%w %h %k %[fx:standard_deviation]', file], {
    encoding: 'utf8',
  });
  const [width, height, colors, stddev] = info.trim().split(/\s+/).map(Number);
  return { width, height, colors, stddev };
}

/** Serve the capture command file until `finish`; resolves with an error string or null. */
async function serveCaptureProtocol(port: number): Promise<string | null> {
  let browser: Browser | undefined;
  const deadline = Date.now() + 60_000;
  while (!browser) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      if (Date.now() > deadline) return 'CDP endpoint did not come up within 60s';
      await sleep(500);
    }
  }
  const context = browser.contexts()[0];
  if (!context) return 'no CDP browser context found';
  writeProtocol({ ready: true });

  let page: Page | undefined;
  let cdp: CDPSession | undefined;
  let lastAck = 0;
  let error: string | null = null;

  let heroRunning = false;
  let heroLoop: Promise<void> | undefined;
  let heroIndex = 0;
  let heroError: string | undefined;

  const captureHeroFrame = async (): Promise<void> => {
    if (!page || !cdp) return;
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.data, 'base64');
    if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
      throw new Error('hero frame is not a PNG');
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width !== WINDOW_W || height !== WINDOW_H) {
      throw new Error(`hero frame is ${width}x${height}, expected ${WINDOW_W}x${WINDOW_H}`);
    }
    heroIndex += 1;
    fs.writeFileSync(path.join(heroFramesDir, `frame-${String(heroIndex).padStart(4, '0')}.png`), buf);
  };

  const startHeroRecording = (intervalMs: number): void => {
    if (heroRunning) throw new Error('hero recording already running');
    heroIntervalMs = intervalMs;
    fs.rmSync(heroFramesDir, { recursive: true, force: true });
    fs.mkdirSync(heroFramesDir, { recursive: true });
    heroIndex = 0;
    heroError = undefined;
    heroRunning = true;
    heroLoop = (async () => {
      while (heroRunning) {
        const started = Date.now();
        try {
          await captureHeroFrame();
        } catch (err) {
          heroError = (err as Error).message;
          heroRunning = false;
          break;
        }
        const elapsed = Date.now() - started;
        if (elapsed < intervalMs) await sleep(intervalMs - elapsed);
      }
    })();
  };

  const stopHeroRecording = async (): Promise<number> => {
    heroRunning = false;
    if (heroLoop) await heroLoop;
    heroLoop = undefined;
    if (heroError) throw new Error(`hero recording failed: ${heroError}`);
    return heroIndex;
  };

  /**
   * Capture the workbench with CDP. In headless ozone (no presenting
   * output on this lid-closed laptop) Chromium paints normally and
   * `Page.captureScreenshot` works. Each frame is validated (dimensions,
   * theme/sidebar/popup DOM gates, pixel palette, color count, variance) in a
   * temp file before it replaces anything in media/screenshots.
   */
  const takeShot = async (name: string, note?: string): Promise<Shot> => {
    if (!page) throw new Error('no workbench page for the shot');
    await resetChartChrome(page);
    const dismissed = await dismissNotifications(page);
    if (dismissed > 0) log(`dismissed ${dismissed} notification toast(s) before ${name}`);
    const probe = await probeShotState(page, name);
    const theme = validateShotProbe(name, probe);
    const temp = path.join(testDir, `capture-${name}.png`);
    const file = path.join(shotDir, `${name}.png`);
    await page.screenshot({ path: temp, timeout: 30_000 });
    const info = identifyInfo(temp);
    if (info.width !== WINDOW_W || info.height !== WINDOW_H) {
      throw new Error(
        `shot ${name}.png is ${info.width}x${info.height}, expected ${WINDOW_W}x${WINDOW_H}`,
      );
    }
    if (!Number.isFinite(info.colors) || info.colors < 1500 || info.stddev < 0.02) {
      throw new Error(
        `shot ${name}.png looks wrong (${info.colors} colors, stddev ${info.stddev})`,
      );
    }
    const pixel = samplePixelRgb(temp, 4, 600);
    const [er, eg, eb] = theme.activityRgb;
    if (pixel[0] !== er || pixel[1] !== eg || pixel[2] !== eb) {
      throw new Error(
        `shot ${name}.png activity-bar pixel is rgb(${pixel.join(',')}), expected rgb(${er},${eg},${eb})`,
      );
    }
    fs.copyFileSync(temp, file);
    const bytes = fs.statSync(file).size;
    const record: Shot = {
      name,
      bytes,
      width: info.width,
      height: info.height,
      colors: info.colors,
      stddev: info.stddev,
      sha256: sha256File(file),
      sidebarWidth: Math.round(probe.sidebarWidth),
      themeClass: theme.classToken,
      token: probe.token,
      note,
    };
    taken.push(record);
    wanted.delete(name);
    log(
      `shot ${name}.png (${bytes} bytes, ${info.width}x${info.height}, ${info.colors} colors, ` +
        `sidebar ${record.sidebarWidth}px, ${theme.label})`,
    );
    return record;
  };

  const runCommand = async (command: Command): Promise<unknown> => {
    const timeoutMs = command.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    if (!page) {
      log('discovering the workbench page…');
      const bound = await ensurePage(context);
      page = bound.page;
      cdp = bound.cdp;
      log(`bound to workbench page ${page.url()}`);
      const width = await setSidebarWidth(page, SIDEBAR_TARGET_W);
      log(`initial sidebar width ${Math.round(width)}px`);
    }
    let value: unknown;
    const boundPage = page;
    if (command.resetChrome) {
      await resetChartChrome(boundPage);
    }
    if (command.setPanelHeight !== undefined) {
      value = await setPanelHeight(boundPage, command.setPanelHeight);
    }
    if (command.panelView) {
      await focusPanelView(boundPage, command.panelView);
    }
    if (command.waitPage) {
      const pageExpr = command.waitPage;
      await waitForProbe(
        `page expression ${pageExpr}`,
        () => boundPage.evaluate(pageExpr),
        timeoutMs,
      );
    }
    if (command.waitFrameMarker) {
      await frameWithMarker(boundPage, command.waitFrameMarker, timeoutMs);
    }
    if (command.waitFrameExpr) {
      const marker = command.waitFrameMarker ?? command.click?.marker;
      if (!marker) throw new Error('waitFrameExpr needs waitFrameMarker or click.marker');
      const frameExpr = command.waitFrameExpr;
      await waitForProbe(
        `frame expression ${frameExpr}`,
        () => evalInFrame(boundPage, marker, frameExpr),
        timeoutMs,
      );
    }
    if (command.click) {
      const frame = await frameWithMarker(boundPage, command.click.marker, timeoutMs);
      await frame.locator(command.click.selector).click();
    }
    if (command.fillFrame) {
      const frame = await frameWithMarker(boundPage, command.fillFrame.marker, timeoutMs);
      await frame.locator(command.fillFrame.selector).fill(command.fillFrame.value);
    }
    if (command.expandDebugScopes) {
      for (const label of ['Bar', 'Series']) {
        try {
          const target = boundPage
            .locator('.part.sidebar')
            .getByText(label, { exact: true })
            .first();
          if ((await target.count()) === 0) continue;
          await target.click({ timeout: 5_000 });
          await sleep(200);
          await boundPage.keyboard.press('ArrowRight');
          await sleep(400);
        } catch (err) {
          log(`warn: expand debug scope ${label} failed: ${(err as Error).message}`);
        }
      }
      const sidebarText = String(
        await boundPage.evaluate(
          () => (document.querySelector('.part.sidebar') as HTMLElement | null)?.innerText ?? '',
        ),
      );
      log(`debug sidebar after expand: ${JSON.stringify(sidebarText.slice(0, 700))}`);
    }
    if (command.clickPage) {
      const locator = boundPage.locator(command.clickPage.selector).nth(command.clickPage.index ?? 0);
      await locator.click({ timeout: timeoutMs });
    }
    if (command.canvasClick) {
      const { marker, x, y } = command.canvasClick;
      const frame = await frameWithMarker(boundPage, marker, timeoutMs);
      // Dispatch the click inside the webview directly: the chart point math
      // needs exact clientX/Y relative to #chart-host, and playwright's
      // hit-testing over stacked lightweight-charts canvases is unreliable.
      const clicked = await frame.evaluate(
        `(() => {
          const host = document.getElementById('chart-host');
          const stage = document.getElementById('chart-stage') ?? host;
          if (!host || !stage) return false;
          const r = host.getBoundingClientRect();
          const cx = r.left + r.width * ${x};
          const cy = r.top + r.height * ${y};
          stage.dispatchEvent(new MouseEvent('click', { clientX: cx, clientY: cy, bubbles: true }));
          return true;
        })()`,
      );
      if (!clicked) throw new Error('no chart host found for the click');
    }
    if (command.type) {
      await boundPage.keyboard.type(command.type, { delay: 20 });
    }
    if (command.press) {
      await boundPage.keyboard.press(command.press);
    }
    if (command.recordStart) {
      await dismissNotifications(boundPage);
      const probe = await probeShotState(boundPage, '__hero__');
      validateShotProbe('__hero__', probe);
      startHeroRecording(command.recordStart.intervalMs ?? 125);
      value = 0;
    }
    if (command.recordStop) {
      value = await stopHeroRecording();
    }
    if (command.readFrame) {
      value = await evalInFrame(boundPage, command.readFrame.marker, command.readFrame.expr);
    }
    if (command.readPage) {
      value = await boundPage.evaluate(command.readPage);
    }
    return value;
  };

  while (true) {
    await sleep(25);
    if (fs.existsSync(protocolErrorFile)) {
      error = `capture suite failed: ${fs.readFileSync(protocolErrorFile, 'utf8')}`;
      break;
    }
    const raw = readProtocol();
    const id = typeof raw.id === 'number' ? raw.id : undefined;
    if (id === undefined || id <= lastAck) continue;
    const command = raw as unknown as Command;
    log(`command ${id}${command.shot ? ` (shot ${command.shot})` : ''} received`);
    try {
      let value = await runCommand(command);
      if (command.shot) {
        const shot = await takeShot(command.shot, command.note);
        value = {
          ...(typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}),
          bytes: shot.bytes,
        };
      }
      if (command.settleMs) await sleep(command.settleMs);
      writeProtocol({ ack: id, ok: true, value });
      lastAck = id;
      if (command.finish) break;
    } catch (err) {
      error = `${(err as Error).message} (command ${JSON.stringify(command)})`;
      writeProtocol({ ack: id, ok: false, error });
      break;
    }
  }
  if (error === null && wanted.size > 0) {
    error = `missing screenshots: ${[...wanted].sort().join(', ')}`;
  }
  await browser.close().catch(() => undefined);
  return error;
}

function comparePngs(a: string, b: string): number {
  const result = spawnSync('magick', ['compare', '-metric', 'RMSE', a, b, 'null:'], {
    encoding: 'utf8',
  });
  const text = `${result.stderr ?? ''} ${result.stdout ?? ''}`;
  const match = /\(([0-9.]+)\)/.exec(text);
  return match ? Number(match[1]) : Number.NaN;
}

function buildHeroGif(): { ok: boolean; error?: string; info?: Record<string, unknown> } {
  const frames = fs
    .readdirSync(heroFramesDir)
    .filter((name) => /^frame-\d{4}\.png$/.test(name))
    .sort();
  if (frames.length < 8) {
    return { ok: false, error: `hero recording produced only ${frames.length} frame(s)` };
  }
  const loopDir = path.join(testDir, 'hero-loop');
  fs.rmSync(loopDir, { recursive: true, force: true });
  fs.mkdirSync(loopDir, { recursive: true });
  let n = 0;
  for (const frame of frames) {
    n += 1;
    fs.copyFileSync(
      path.join(heroFramesDir, frame),
      path.join(loopDir, `loop-${String(n).padStart(4, '0')}.png`),
    );
  }
  // Repeat the first frame at the end so the loop is seamless.
  n += 1;
  fs.copyFileSync(
    path.join(heroFramesDir, frames[0]),
    path.join(loopDir, `loop-${String(n).padStart(4, '0')}.png`),
  );
  const inputFps = Math.max(1, Math.round((1000 / heroIntervalMs) * 1000) / 1000);
  const out = path.join(repoRoot, 'media', 'hero.gif');
  const filter =
    `scale=${HERO_W}:${HERO_H}:flags=lanczos,split[s0][s1];` +
    '[s0]palettegen=max_colors=256:stats_mode=full[p];' +
    '[s1][p]paletteuse=dither=none:diff_mode=rectangle';
  const ffmpeg = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-framerate',
      String(inputFps),
      '-i',
      path.join(loopDir, 'loop-%04d.png'),
      '-vf',
      filter,
      '-r',
      String(HERO_FPS),
      '-loop',
      '0',
      out,
    ],
    { encoding: 'utf8' },
  );
  if (ffmpeg.status !== 0) {
    return { ok: false, error: `ffmpeg failed: ${(ffmpeg.stderr ?? '').trim()}` };
  }
  const dims = identifyInfo(out);
  const frameCountRaw = execFileSync('identify', ['-format', '%n\n', out], { encoding: 'utf8' });
  const frameCount = Number(frameCountRaw.trim().split('\n')[0]);
  const delaysRaw = execFileSync('identify', ['-format', '%T\n', out], { encoding: 'utf8' });
  const delaySum = delaysRaw
    .trim()
    .split('\n')
    .map(Number)
    .reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  const durationMs = delaySum * 10;
  const bytes = fs.statSync(out).size;
  const checkDir = path.join(testDir, 'hero-check');
  fs.rmSync(checkDir, { recursive: true, force: true });
  fs.mkdirSync(checkDir, { recursive: true });
  const coalesce = spawnSync('magick', [out, '-coalesce', path.join(checkDir, 'f-%04d.png')], {
    encoding: 'utf8',
  });
  if (coalesce.status !== 0) {
    return { ok: false, error: `could not coalesce hero.gif: ${(coalesce.stderr ?? '').trim()}` };
  }
  const first = path.join(checkDir, 'f-0000.png');
  const last = path.join(checkDir, `f-${String(frameCount - 1).padStart(4, '0')}.png`);
  const middle = path.join(checkDir, `f-${String(Math.floor(frameCount / 2)).padStart(4, '0')}.png`);
  const loopDiff = comparePngs(first, last);
  const motionDiff = comparePngs(first, middle);
  const activityPixel = samplePixelRgb(first, 4, 400);
  const sidebarPixel = samplePixelRgb(first, 100, 500);
  const info = {
    width: dims.width,
    height: dims.height,
    frames: frameCount,
    durationMs,
    bytes,
    inputFps,
    loopDiff,
    motionDiff,
    activityPixel,
    sidebarPixel,
  };
  const problems: string[] = [];
  if (dims.width !== HERO_W || dims.height !== HERO_H) {
    problems.push(`dimensions ${dims.width}x${dims.height}, expected ${HERO_W}x${HERO_H}`);
  }
  if (!Number.isFinite(frameCount) || frameCount < 24) {
    problems.push(`frame count ${frameCount} < 24`);
  }
  if (durationMs < 3000 || durationMs > 5000) {
    problems.push(`duration ${durationMs}ms outside 3000–5000ms`);
  }
  if (bytes > 2_000_000) problems.push(`bytes ${bytes} > 2,000,000`);
  if (!Number.isFinite(loopDiff) || loopDiff > 0.005) {
    problems.push(`first/last frame RMSE ${loopDiff} > 0.005`);
  }
  if (!Number.isFinite(motionDiff) || motionDiff < 0.002) {
    problems.push(`motion RMSE ${motionDiff} too small (static GIF)`);
  }
  if (
    activityPixel[0] !== DARK_THEME.activityRgb[0] ||
    activityPixel[1] !== DARK_THEME.activityRgb[1] ||
    activityPixel[2] !== DARK_THEME.activityRgb[2]
  ) {
    problems.push(`activity bar pixel ${activityPixel.join(',')} != HOOX AXIS ${DARK_THEME.activityRgb.join(',')}`);
  }
  if (
    sidebarPixel[0] !== DARK_THEME.activityRgb[0] ||
    sidebarPixel[1] !== DARK_THEME.activityRgb[1] ||
    sidebarPixel[2] !== DARK_THEME.activityRgb[2]
  ) {
    problems.push(`sidebar pixel ${sidebarPixel.join(',')} != HOOX AXIS ${DARK_THEME.activityRgb.join(',')}`);
  }
  if (problems.length > 0) {
    return { ok: false, error: `hero.gif gate failed: ${problems.join('; ')}`, info };
  }
  return { ok: true, info };
}

async function main(): Promise<void> {
  const port = await freePort();
  process.env.AXIS_IDE_CAPTURE_PORT = String(port);

  const vscodeExecutablePath = await downloadAndUnzipVSCode('1.102.0');

  resetWindowState();
  localEngineStatus = prepareLocalEngine();
  fs.mkdirSync(path.dirname(localEngineStatusFile), { recursive: true });
  fs.writeFileSync(localEngineStatusFile, JSON.stringify(localEngineStatus, null, 2));
  if (localEngineStatus.available) {
    log(`local engine available for profiler shot: ${localEngineStatus.python} -m backend.app`);
  } else {
    log(`local engine unavailable; profiler.png deferred: ${localEngineStatus.reason}`);
  }
  expectedShots = [
    ...REQUIRED_SHOT_NAMES.filter((name) => name !== 'profiler' || localEngineStatus.available),
    ...OPTIONAL_SHOT_NAMES,
  ];
  wanted = new Set<string>(expectedShots);

  const pyneVsix = findPyneVsix();
  if (pyneVsix) {
    const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(vscodeExecutablePath);
    console.log(`[axis-ide screenshots] Installing dependency VSIX: ${pyneVsix}`);
    const install = spawnSync(cli, [...cliArgs, '--install-extension', pyneVsix], {
      encoding: 'utf8',
      stdio: 'inherit',
    });
    if (install.status !== 0) {
      const msg = '[axis-ide screenshots] PYNE VSIX install failed.';
      if (isCI()) {
        console.error(msg);
        process.exit(1);
      }
      console.warn(`${msg} Continuing (a previously installed PYNE still works).`);
    }
  } else {
    console.warn(
      '[axis-ide screenshots] No PYNE VSIX found; relying on the one already in .vscode-test/extensions.',
    );
  }

  log(`CDP port ${port}`);
  writeUserSettings();
  const installed = installCaptureExtensions();

  const server = serveCaptureProtocol(port);

  // The machine is a laptop with the lid closed: kwin has no presenting
  // output, so every surface freezes after first paint. Headless ozone
  // renders without an output and CDP Page.captureScreenshot works there;
  // the real 1920x1080 viewport is applied with CDP Emulation because
  // headless ozone ignores --window-size.
  const child = spawn(
    vscodeExecutablePath,
    [
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--disable-updates',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
      '--ozone-platform=headless',
      `--window-size=${WINDOW_W},${WINDOW_H}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${path.join(testDir, 'user-data')}`,
      `--extensions-dir=${captureExtensionsDir}`,
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AXIS_IDE_CAPTURE_ROOT: repoRoot },
    },
  );
  const forward = (chunk: Buffer): void => {
    for (const line of String(chunk).split('\n')) {
      if (!line.trim()) continue;
      if (/^Fontconfig warning:/.test(line)) continue;
      if (/ERROR:(angle_platform_impl|gl_display|gl_ozone|viz_main)|^ERR: Display\.cpp/.test(line)) continue;
      console.log(line);
    }
  };
  child.stdout?.on('data', forward);
  child.stderr?.on('data', forward);

  let error = await server;
  if (!error) {
    // Give the suite's finally-block settings restore a beat to land.
    await sleep(500);
  }
  child.kill('SIGTERM');
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    sleep(3000),
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
  installed.cleanup();
  if (error) {
    console.error(`[axis-ide screenshots] capture protocol failed: ${error}`);
    process.exit(1);
  }

  const missing: string[] = [];
  const stale: string[] = [];
  const wrongSize: string[] = [];
  for (const name of expectedShots) {
    const file = path.join(shotDir, `${name}.png`);
    try {
      const stat = fs.statSync(file);
      if (stat.size < 20_000) stale.push(`${name}.png (${stat.size} bytes)`);
      if (stat.mtimeMs < startedAt - 5_000) stale.push(`${name}.png (not regenerated this run)`);
      const dims = pngDimensions(file);
      if (dims.width !== WINDOW_W || dims.height !== WINDOW_H) {
        wrongSize.push(`${name}.png (${dims.width}x${dims.height})`);
      }
    } catch {
      missing.push(`${name}.png`);
    }
  }
  if (missing.length > 0 || stale.length > 0 || wrongSize.length > 0) {
    console.error(
      `[axis-ide screenshots] incomplete: missing=[${missing.join(', ')}] ` +
        `suspicious=[${stale.join(', ')}] wrongSize=[${wrongSize.join(', ')}]`,
    );
    process.exit(1);
  }

  const hashes = new Map<string, string[]>();
  for (const name of expectedShots) {
    const file = path.join(shotDir, `${name}.png`);
    const hash = sha256File(file);
    const list = hashes.get(hash) ?? [];
    list.push(name);
    hashes.set(hash, list);
  }
  const duplicates = [...hashes.values()].filter((names) => names.length > 1);
  if (duplicates.length > 0) {
    console.error(
      `[axis-ide screenshots] duplicate images: ${duplicates.map((d) => d.join(' == ')).join('; ')}`,
    );
    process.exit(1);
  }

  const hero = buildHeroGif();
  if (!hero.ok) {
    console.error(`[axis-ide screenshots] ${hero.error}`);
    process.exit(1);
  }

  const deferred = localEngineStatus.available
    ? []
    : [{ shot: 'profiler.png', reason: localEngineStatus.reason ?? 'local engine unavailable' }];
  const proof = {
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date().toISOString(),
    viewport: `${WINDOW_W}x${WINDOW_H}`,
    theme: {
      dark: DARK_THEME,
      light: LIGHT_THEME,
    },
    sidebarWidth: SIDEBAR_TARGET_W,
    shots: taken,
    expectedShots,
    deferred,
    localEngine: localEngineStatus,
    hero,
  };
  fs.writeFileSync(proofFile, `${JSON.stringify(proof, null, 2)}\n`);

  log('summary:');
  for (const shot of taken) {
    log(
      `  ${shot.name}.png — ${shot.bytes} bytes — ${shot.width}x${shot.height} — ` +
        `${shot.colors} colors — sha ${shot.sha256.slice(0, 12)}` +
        `${shot.note ? ` — ${shot.note}` : ''}`,
    );
  }
  log(
    `hero.gif — ${hero.info?.width}x${hero.info?.height} — ${hero.info?.frames} frames — ` +
      `${hero.info?.durationMs}ms — ${hero.info?.bytes} bytes — ` +
      `loopRMSE ${hero.info?.loopDiff} motionRMSE ${hero.info?.motionDiff}`,
  );
  if (deferred.length > 0) {
    log(`deferred: ${deferred.map((d) => `${d.shot} (${d.reason})`).join(', ')}`);
  }
  log(`wrote ${taken.length} shots to media/screenshots/ (proof: .vscode-test/screenshot-proof.json)`);
}

void main().catch((err) => {
  console.error('Failed to capture screenshots', err);
  process.exit(1);
});
