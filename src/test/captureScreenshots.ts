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
 * README screenshot generator (`bun run screenshots`).
 *
 * Launches the same downloaded VS Code 1.102 as the Electron suite with the
 * extension under development, PYNE installed, a CDP debugging port, and the
 * `.vscode-test` user-data wiped for a deterministic window. The in-window
 * suite (`out/test/capture.js`, from `src/test/capture.ts`) drives UI state
 * with the vscode API; this process owns CDP — screenshots, webview clicks,
 * and DOM waits — because playwright-core cannot load inside the extension
 * host (its bundled zod touches `navigator`, which the 1.102 ext host guards
 * with a migration trap). The two sides talk over `.vscode-test/capture.json`.
 *
 * Everything runs offline: Sample candles + the vendored Pyodide engine.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliArgsFromVSCodeExecutablePath,
  runTests,
} from '@vscode/test-electron';
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from 'playwright-core';
import { findPyneVsix, isCI } from './pyne-vsix';

const WINDOW_W = 1600;
const WINDOW_H = 900;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

const SHOT_NAMES = [
  'theme-pine',
  'chart-beside-script',
  'plots-and-inputs',
  'strategy-results',
  'run-output',
  'drawings',
  'axis-desk',
  'pick-data',
  'bar-debug',
] as const;

type Command = {
  id: number;
  waitPage?: string;
  waitFrameMarker?: string;
  waitFrameExpr?: string;
  readFrame?: { marker: string; expr: string };
  readPage?: string;
  click?: { marker: string; selector: string };
  canvasClick?: { marker: string; x: number; y: number };
  press?: string;
  shot?: string;
  settleMs?: number;
  timeoutMs?: number;
  note?: string;
  finish?: boolean;
};

type Shot = { name: string; bytes: number; note?: string };

const repoRoot = path.resolve(__dirname, '../..');
const shotDir = path.join(repoRoot, 'media', 'screenshots');
const protocolFile = path.join(repoRoot, '.vscode-test', 'capture.json');
const wanted = new Set<string>(SHOT_NAMES);
const taken: Shot[] = [];

function log(message: string): void {
  console.log(`[axis-ide screenshots] ${message}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
 * directory (`.vscode-test/extensions`) and are untouched. The earlier
 * "fresh user-data crashes the run" turned out to be playwright-core hitting
 * VS Code's `navigator` migration trap inside the ext host — the capture
 * suite no longer imports playwright, so a fresh profile is safe.
 */
function resetWindowState(): void {
  fs.rmSync(path.join(repoRoot, '.vscode-test', 'user-data'), { recursive: true, force: true });
  fs.rmSync(protocolFile, { force: true });
}

/**
 * Deterministic user-scoped settings for the capture run. The test user-data
 * accumulates leftovers from earlier sessions (token-color overrides that
 * would paint over HOOX AXIS, engine modes); the runner replaces them so the
 * capture window is clean. Everything else screenshot-relevant lives in
 * `examples/.vscode/settings.json`, which the capture suite joins to the
 * workspace at runtime.
 */
function writeUserSettings(): void {
  const target = path.join(repoRoot, '.vscode-test', 'user-data', 'User', 'settings.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const settings = {
    'workbench.startupEditor': 'none',
    'workbench.colorTheme': 'HOOX AXIS',
    'window.autoDetectColorScheme': false,
    'editor.fontSize': 15,
    'editor.minimap.enabled': false,
    'workbench.editor.enablePreview': false,
    'files.associations': {
      '*.pine': 'pinescript',
      '*.pyne': 'pinescript',
    },
    'axis.chart.useMockBars': true,
    'axis.profiler.enabled': false,
  };
  fs.writeFileSync(target, `${JSON.stringify(settings, null, '\t')}\n`);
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

async function waitForProbe(label: string, probe: () => Promise<unknown>, timeoutMs: number): Promise<void> {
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
async function ensurePage(context: BrowserContext): Promise<Page> {
  const deadline = Date.now() + 90_000;
  for (;;) {
    for (const candidate of context.pages()) {
      try {
        // Bind to the window that actually shows the sma.pine tab: the
        // user-data may also restore a stale second window with its own
        // editors, and only the tests' window has the desk and the chart.
        if (
          await candidate.evaluate(
            "[...document.querySelectorAll('.tab .label-name')].some((e) => (e.textContent ?? '').trim() === 'axis-capture-anchor.pine')",
          )
        ) {
          // Do NOT close other targets here: webview OOPIFs can surface as
          // context pages over CDP, and closing one blanks the webview.
          // No Emulation.setDeviceMetricsOverride either: on this display
          // stack it wedges frame production and page.screenshot times out.
          // The fresh profile gives a deterministic default window instead.
          const [innerW, innerH] = (await candidate.evaluate(
            '[window.innerWidth, window.innerHeight]',
          )) as [number, number];
          log(`workbench window is ${innerW}x${innerH}`);
          await sleep(500);
          return candidate;
        }
      } catch {
        // Not a workbench page yet; keep looking.
      }
    }
    if (Date.now() > deadline) throw new Error('workbench page not found over CDP');
    await sleep(300);
  }
}

/** Serve the capture command file until `finish`; resolves with an error string or null. */
async function serveCaptureProtocol(port: number): Promise<string | null> {
  // VS Code opens the debugging port as it boots (after runTests spawns it),
  // so the connect is retried until it is up.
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
  let lastAck = 0;
  let error: string | null = null;

  /**
   * Capture the workbench with CDP. In headless ozone (no presenting
   * output on this lid-closed laptop) Chromium paints normally and
   * `Page.captureScreenshot` works — unlike on the XWayland/Wayland
   * surfaces where every capture transport freezes after first paint.
   * Each frame is validated (size, color count, variance) in a temp file
   * before it replaces anything in media/screenshots.
   */
  const takeShot = async (name: string): Promise<number> => {
    if (!page) throw new Error('no workbench page for the shot');
    const temp = path.join(repoRoot, '.vscode-test', `capture-${name}.png`);
    const file = path.join(shotDir, `${name}.png`);
    await page.screenshot({ path: temp, timeout: 30_000 });
    const info = execFileSync('identify', ['-format', '%w %h %k %[fx:standard_deviation]', temp], {
      encoding: 'utf8',
    });
    const [w, h, colors, stddev] = info.trim().split(/\s+/).map(Number);
    if (!w || !h || (colors ?? 0) < 1500 || (stddev ?? 0) < 0.02) {
      throw new Error(`shot ${name}.png looks wrong (${w}x${h}, ${colors} colors, stddev ${stddev})`);
    }
    fs.copyFileSync(temp, file);
    return fs.statSync(file).size;
  };

  const runCommand = async (command: Command): Promise<unknown> => {
    const timeoutMs = command.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
    if (!page) {
      log('discovering the workbench page…');
      page = await ensurePage(context);
      log(`bound to workbench page ${page.url()}`);
      // The headless ozone window defaults to 400x270; stretch the viewport
      // to README size. This is the standard headless viewport mechanism.
      const cdp = await context.newCDPSession(page);
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: WINDOW_W,
          height: WINDOW_H,
          deviceScaleFactor: 0,
          mobile: false,
        });
      } catch (err) {
        log(`viewport override unavailable (${(err as Error).message})`);
      }
      await sleep(800);
      const [innerW, innerH] = (await page.evaluate('[window.innerWidth, window.innerHeight]')) as [
        number,
        number,
      ];
      log(`workbench window is ${innerW}x${innerH}`);
    }
    let value: unknown;

    const boundPage = page;
    if (command.waitPage) {
      const pageExpr = command.waitPage;
      await waitForProbe(
        `page expression ${pageExpr}`,
        () => boundPage.evaluate(pageExpr),
        timeoutMs,
      );
    }
    if (command.waitFrameMarker) {
      await frameWithMarker(page, command.waitFrameMarker, timeoutMs);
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
      const frame = await frameWithMarker(page, command.click.marker, timeoutMs);
      await frame.locator(command.click.selector).click();
    }
    if (command.canvasClick) {
      const { marker, x, y } = command.canvasClick;
      const frame = await frameWithMarker(page, marker, timeoutMs);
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
    if (command.press) {
      await page.keyboard.press(command.press);
    }
    if (command.readFrame) {
      value = await evalInFrame(page, command.readFrame.marker, command.readFrame.expr);
    }
    if (command.readPage) {
      value = await page.evaluate(command.readPage);
    }
    return value;
  };

  while (true) {
    await sleep(100);
    const raw = readProtocol();
    const id = typeof raw.id === 'number' ? raw.id : undefined;
    if (id === undefined || id <= lastAck) continue;
    const command = raw as unknown as Command;
    log(`command ${id}${command.shot ? ` (shot ${command.shot})` : ''} received`);
    try {
      const value = await runCommand(command);
      if (command.shot) {
        const bytes = await takeShot(command.shot);
        taken.push({ name: command.shot, bytes, note: command.note });
        wanted.delete(command.shot);
        log(`shot ${command.shot}.png (${bytes} bytes)`);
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

async function main(): Promise<void> {
  const port = await freePort();
  process.env.AXIS_IDE_CAPTURE_PORT = String(port);

  const extensionDevelopmentPath = path.resolve(__dirname, '../../');
  const extensionTestsPath = path.resolve(__dirname, './capture');
  const vscodeExecutablePath = await downloadAndUnzipVSCode('1.102.0');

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
  resetWindowState();
  writeUserSettings();

  // CDP server: connect, then serve the command protocol until the suite
  // finishes, while runTests blocks on the VS Code process below.
  const server = serveCaptureProtocol(port);

  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath,
    extensionTestsPath,
    // The machine is a laptop with the lid closed: kwin has no presenting
    // output, so every surface freezes after first paint (XWayland shows
    // nothing at all; Wayland freezes; the occlusion flags don't help). The
    // headless ozone platform renders without an output — no Wayland frame
    // callbacks gate painting — and CDP Page.captureScreenshot works there,
    // which is the standard headless-Chromium screenshot path.
    launchArgs: [
      '--disable-workspace-trust',
      '--ozone-platform=headless',
      '--window-size=1600,900',
      `--remote-debugging-port=${port}`,
    ],
  });

  const error = await server;
  if (error) {
    console.error(`[axis-ide screenshots] capture protocol failed: ${error}`);
    process.exit(1);
  }

  const missing: string[] = [];
  const stale: string[] = [];
  for (const name of SHOT_NAMES) {
    const file = path.join(shotDir, `${name}.png`);
    try {
      const stat = fs.statSync(file);
      if (stat.size < 20_000) stale.push(`${name}.png (${stat.size} bytes)`);
    } catch {
      missing.push(`${name}.png`);
    }
  }
  if (missing.length > 0 || stale.length > 0) {
    console.error(
      `[axis-ide screenshots] incomplete: missing=[${missing.join(', ')}] suspicious=[${stale.join(', ')}]`,
    );
    process.exit(1);
  }
  log('summary:');
  for (const shot of taken) {
    log(`  ${shot.name}.png — ${shot.bytes} bytes${shot.note ? ` — ${shot.note}` : ''}`);
  }
  log(`wrote ${taken.length} shots to media/screenshots/`);
}

void main().catch((err) => {
  console.error('Failed to capture screenshots', err);
  process.exit(1);
});
