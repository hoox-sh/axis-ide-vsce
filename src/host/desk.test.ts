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

import { describe, expect, test } from 'bun:test';
import { DESK_SELECT_COMMAND, deskSelectHref } from './desk-select';
import {
  DESK_ACTIONS,
  DESK_CONTAINER_ID,
  DESK_FOCUS_COMMAND,
  DESK_VIEW_ID,
  DeskSession,
  deskCommandIds,
  deskCsp,
  deskWebviewOptions,
  deskBarsNodes,
  deskCurrentBars,
  deskDataLabel,
  deskEngineNodes,
  deskFromChartDoc,
  deskHeadline,
  deskRunLabel,
  deskStatusText,
  deskStatusTooltip,
  deskWiringLabel,
  emptyDesk,
  engineDeskLabel,
  fileBaseName,
  renderDeskHtml,
  type DeskSnapshot,
} from './desk';

describe('desk session', () => {
  test('ids stay aligned with package.json', () => {
    expect(DESK_VIEW_ID).toBe('axis.desk');
    expect(DESK_FOCUS_COMMAND).toBe('axis.desk.focus');
    expect(DESK_CONTAINER_ID).toBe('axis');
  });

  test('empty desk is an idle AXIS with no chart', () => {
    const snap = emptyDesk();
    expect(snap.chartOpen).toBe(false);
    expect(snap.run).toBe('idle');
    expect(deskHeadline(snap)).toBe('No chart');
    expect(deskStatusText(snap)).toBe('AXIS');
    expect(deskStatusTooltip(snap)).toBe(
      'AXIS chart. No chart open. Engine Server. Click to open the AXIS side panel.',
    );
  });

  test('deskFromChartDoc trims fields and drops non-strings', () => {
    const chart = deskFromChartDoc(
      { symbol: ' BTC/USDT ', interval: 1, exchange: ' binance ', barsPath: '  ' },
      { useMockBars: true, chartOpen: true, scriptName: ' sma.pine ', engineLabel: '' },
    );
    expect(chart).toEqual({
      symbol: 'BTC/USDT',
      interval: '',
      exchange: 'binance',
      barsPath: '',
      useMockBars: true,
      datafeedSource: '',
      datafeedExchange: '',
      chartOpen: true,
      scriptName: 'sma.pine',
      engineLabel: 'Server',
      resolvedEngine: 'server',
      modeAuto: false,
      localProvisioned: false,
      allowPyodide: true,
      proKeyPresent: false,
      edgeCurrent: false,
    });
    expect(
      deskFromChartDoc(
        {},
        { useMockBars: false, chartOpen: false, scriptName: '', engineLabel: 'Local' },
      ).chartOpen,
    ).toBe(false);
  });

  test('setChart keeps the run; setRun ignores duplicates and unknown states', () => {
    const session = new DeskSession();
    const seen: string[] = [];
    const stop = session.subscribe((snap) => {
      seen.push(snap.run);
    });
    session.setRun('running');
    session.setChart({
      ...emptyDesk(),
      symbol: 'ETH/USDT',
      interval: '1h',
      chartOpen: true,
      engineLabel: 'Local',
    });
    session.setChart({
      ...emptyDesk(),
      symbol: 'ETH/USDT',
      interval: '1h',
      chartOpen: true,
      engineLabel: 'Local',
    });
    expect(session.get().run).toBe('running');
    expect(session.get().symbol).toBe('ETH/USDT');
    session.setRun('running');
    session.setRun('nope');
    session.setRun('ok');
    stop();
    session.setRun('idle');
    expect(seen).toEqual(['running', 'running', 'ok']);
    expect(session.get().run).toBe('idle');
  });

  test('a throwing listener does not block the next one', () => {
    const session = new DeskSession();
    session.subscribe(() => {
      throw new Error('desk listener');
    });
    let got = '';
    session.subscribe((snap) => {
      got = snap.symbol;
    });
    session.setChart({ ...emptyDesk(), symbol: 'SOL/USDT' });
    expect(got).toBe('SOL/USDT');
  });
});

describe('desk labels', () => {
  test('status text follows the run', () => {
    const base = {
      ...emptyDesk(),
      symbol: 'BTC/USDT',
      interval: '1m',
      chartOpen: true,
    };
    expect(deskStatusText({ ...base, run: 'idle' })).toBe('BTC/USDT · 1m');
    expect(deskStatusText({ ...base, interval: '', run: 'idle' })).toBe('BTC/USDT');
    expect(deskStatusText({ ...base, run: 'running' })).toBe('$(sync~spin) BTC/USDT · 1m');
    expect(deskStatusText({ ...base, run: 'error' })).toBe('$(error) BTC/USDT · 1m');
    expect(deskStatusText({ ...base, run: 'stopped' })).toBe('$(debug-stop) BTC/USDT · 1m');
    expect(deskStatusText({ ...base, run: 'ok' })).toBe('$(check) BTC/USDT · 1m');
    expect(deskStatusText({ ...base, symbol: '   ', run: 'running' })).toBe('$(sync~spin) AXIS');
  });

  test('tooltip names the script and the data kind', () => {
    const snap = {
      ...emptyDesk(),
      symbol: 'BTC/USDT',
      interval: '',
      barsPath: 'fixtures/sample-bars.csv',
      chartOpen: true,
      scriptName: 'orb.pine',
      engineLabel: 'Pyodide',
    };
    expect(deskStatusTooltip(snap)).toBe(
      'AXIS chart. BTC/USDT · — · CSV. Script orb.pine. Engine Pyodide. Click to open the AXIS side panel.',
    );
    expect(deskStatusTooltip({ ...snap, engineLabel: '  ', scriptName: '' })).toContain(
      'Engine Server.',
    );
    expect(deskStatusTooltip({ ...snap, symbol: '', chartOpen: true })).toBe(
      'AXIS chart. Chart open · — · CSV. Script orb.pine. Engine Pyodide. Click to open the AXIS side panel.',
    );
    expect(deskStatusTooltip({ ...snap, symbol: '  ', chartOpen: false })).toContain(
      'No chart open',
    );
  });

  test('data, engine, headline, and run labels', () => {
    expect(
      deskDataLabel({
        barsPath: ' bars.csv ',
        useMockBars: true,
        datafeedSource: '',
        datafeedExchange: 'bybit',
      }),
    ).toBe('CSV');
    expect(
      deskDataLabel({
        barsPath: '',
        useMockBars: true,
        datafeedSource: '',
        datafeedExchange: 'bybit',
      }),
    ).toBe('Sample');
    expect(
      deskDataLabel({
        barsPath: '',
        useMockBars: false,
        datafeedSource: 'sidecar',
        datafeedExchange: 'bybit',
      }),
    ).toBe('Sample');
    expect(
      deskDataLabel({
        barsPath: '',
        useMockBars: false,
        datafeedSource: '',
        datafeedExchange: 'coinbase',
      }),
    ).toBe('Coinbase');
    expect(
      deskDataLabel({
        barsPath: '',
        useMockBars: false,
        datafeedSource: '',
        datafeedExchange: 'bybit',
      }),
    ).toBe('Bybit');
    expect(engineDeskLabel('local')).toBe('Local');
    expect(engineDeskLabel('pyodide')).toBe('Pyodide');
    expect(engineDeskLabel('server')).toBe('Server');
    expect(engineDeskLabel('auto')).toBe('Server');
    expect(deskHeadline({ ...emptyDesk(), chartOpen: true })).toBe('Chart open');
    expect(deskHeadline({ ...emptyDesk(), symbol: 'X' })).toBe('X');
    expect(deskRunLabel('running')).toBe('Running');
    expect(deskRunLabel('error')).toBe('Run failed');
    expect(deskRunLabel('stopped')).toBe('Stopped');
    expect(deskRunLabel('ok')).toBe('Run ok');
    expect(deskRunLabel('idle')).toBe('Idle');
    expect(fileBaseName('')).toBe('');
    expect(fileBaseName('sma.pine')).toBe('sma.pine');
    expect(fileBaseName('/work/examples/sma.pine')).toBe('sma.pine');
    expect(fileBaseName('C:\\work\\sma.pine')).toBe('sma.pine');
  });

  test('action labels and node titles fit the narrow panel', () => {
    for (const group of DESK_ACTIONS) {
      for (const action of group.actions) {
        expect(action.label.length).toBeLessThanOrEqual(22);
      }
    }
    for (const node of [...deskBarsNodes(emptyDesk()), ...deskEngineNodes(emptyDesk())]) {
      expect(node.title.length).toBeLessThanOrEqual(10);
    }
    const labels = DESK_ACTIONS.flatMap((group) => group.actions.map((action) => action.label));
    expect(labels).toContain('Inspect Trade');
    expect(labels).toContain('Install Local');
    expect(labels).toContain('Profiler');
  });

  test('post group exposes Create Post (Preview); Worker Key desk action is gone', () => {
    const post = DESK_ACTIONS.find((group) => group.id === 'post');
    expect(post).toBeDefined();
    expect(post?.title).toBe('Post');
    expect(post?.actions).toEqual([
      { label: 'Create Post (Preview)', command: 'axis.post.create' },
    ]);
    const commands = DESK_ACTIONS.flatMap((group) => group.actions.map((action) => action.command));
    expect(commands).toContain('axis.post.create');
    expect(commands).not.toContain('axis.secrets.setWorkerKey');
    expect(deskCommandIds()).toContain('axis.post.create');
    expect(deskCommandIds()).not.toContain('axis.secrets.setWorkerKey');
  });
});

describe('desk webview options', () => {
  test('command links are limited to the action allowlist', () => {
    const ids = deskCommandIds();
    expect(deskWebviewOptions()).toEqual({
      enableScripts: false,
      enableCommandUris: ids,
    });
    expect(ids).toEqual([
      ...DESK_ACTIONS.flatMap((group) => group.actions.map((action) => action.command)),
      DESK_SELECT_COMMAND,
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('workbench.action.reloadWindow');
  });
});

describe('desk html', () => {
  test('paints the session and only allowlisted command links', () => {
    const html = renderDeskHtml({
      ...emptyDesk(),
      symbol: 'BTC<script>&USDT',
      interval: '1h',
      exchange: 'binance',
      chartOpen: true,
      scriptName: 'sma.pine',
      engineLabel: 'Local',
      run: 'running',
      useMockBars: false,
      datafeedSource: 'sidecar',
      datafeedExchange: 'bybit',
    }, 'desk');
    expect(html).toContain('BTC&lt;script&gt;&amp;USDT');
    expect(html).not.toContain('<script');
    expect(html).toContain(`content="${deskCsp('desk')}"`);
    expect(html).toContain("script-src 'none'");
    expect(html).toContain("style-src 'nonce-desk'");
    expect(html).toContain('nonce="desk"');
    expect(html).not.toContain('unsafe-inline');
    expect(deskCsp('a/b')).toContain("style-src 'nonce-ab'");
    expect(deskCsp('')).toContain("style-src 'nonce-axis'");
    expect(html).toContain('data-run="running"');
    expect(html).toContain('Script · sma.pine');
    expect(html).toContain('Engine · Local');
    expect(html).toContain('1h · Sample');
    expect(html).not.toContain('binance');
    expect(html).toContain('class="btn__icon"');
    expect(html).toContain('class="pill__icon"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('href="command:axis.stopRun"');
    expect(html).toContain('class="btn__label">Stop</span>');
    expect(html).not.toContain('class="btn__label">Run Script</span>');
    expect(html).toContain('class="grid grid--primary"');
    expect(html).toContain('outline: 2px solid var(--desk-focus)');
    expect(html).toContain('repeat(2, minmax(0, 1fr))');
    expect(html).toContain('@media (prefers-reduced-motion: reduce)');
    expect(html).toContain('<header class="session">');
    expect(html).not.toContain('class="session session--empty"');
    const hrefs = [...html.matchAll(/href="command:([^"]+)"/g)].map((match) => match[1]);
    const painted = DESK_ACTIONS.flatMap((group) => {
      const actions = group.actions
        .filter((action) => action.command !== 'axis.runScript')
        .map((action) =>
          action.command === 'axis.stopRun' ? { ...action, primary: true } : action,
        );
      return [
        ...actions.filter((action) => action.primary).map((action) => action.command),
        ...actions.filter((action) => !action.primary).map((action) => action.command),
      ];
    });
    const buttons = [...html.matchAll(/<a class="btn(?: primary)?" href="command:([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(buttons).toEqual(painted);
    expect(new Set(buttons).size).toBe(buttons.length);
    for (const href of hrefs) {
      expect(deskCommandIds()).toContain((href ?? '').split('?')[0]);
    }
  });

  test('HOOX mark is inline, carries data-run, and only flickers under no-preference', () => {
    const running = renderDeskHtml({ ...emptyDesk(), run: 'running' }, 'desk');
    expect(running).toContain('<svg class="hoox" data-run="running"');
    expect(running).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(running).toContain('@keyframes hoox-flicker');
    expect(running).toContain('.hoox[data-run="running"] g path { animation: hoox-flicker 1.5s infinite; }');
    expect(running).toContain('@media (forced-colors: active)');
    expect(running).toContain('.hoox { color: CanvasText; }');
    // Idle desk renders the static mark with data-run="idle" and no animation hook.
    const idle = renderDeskHtml(emptyDesk(), 'desk');
    expect(idle).not.toContain('command:axis.stopRun');
    expect(idle).toContain('<svg class="hoox" data-run="idle"');
    expect(idle).not.toContain('<svg class="hoox" data-run="running"');
  });

  test('closed chart explains the next step and escapes the engine label', () => {
    const html = renderDeskHtml({
      ...emptyDesk(),
      engineLabel: '<Local>',
    }, 'desk');
    expect(html).toContain('No chart');
    expect(html).toContain('Open a Pine script, then Run Script. Bars: Bybit.');
    expect(html).toContain('Engine · &lt;Local&gt;');
    expect(html).toContain('class="session session--empty"');
    expect(html).toContain('class="meta meta--empty"');
    expect(html).not.toContain('<p class="script">');
  });

  test('a script that is already open gets its own empty-state sentence', () => {
    const html = renderDeskHtml({ ...emptyDesk(), scriptName: 'sma.pine' }, 'desk');
    expect(html).toContain('Run the script for this chart. Bars: Bybit.');
    expect(html).not.toContain('Open a Pine script');
    expect(html).toContain('Script · sma.pine');
    expect(html).toContain('class="meta meta--empty"');
  });

  test('auto mode is stated on the engine line', () => {
    const auto = renderDeskHtml(
      {
        ...emptyDesk(),
        chartOpen: true,
        symbol: 'BTC/USDT',
        engineLabel: 'Local',
        modeAuto: true,
      },
      'desk',
    );
    expect(auto).toContain('Engine · Local (auto)');
    const manual = renderDeskHtml(
      {
        ...emptyDesk(),
        chartOpen: true,
        symbol: 'BTC/USDT',
        engineLabel: 'Local',
        modeAuto: false,
      },
      'desk',
    );
    expect(manual).toContain('Engine · Local');
    expect(manual).not.toContain('(auto)');
  });

  test('a symbol with a quote still shows the data line and a blank engine falls back', () => {
    const html = renderDeskHtml({
      ...emptyDesk(),
      chartOpen: true,
      useMockBars: true,
      engineLabel: '   ',
      symbol: 'A"B',
      run: 'ok',
    }, 'desk');
    expect(html).toContain('<h1>A&quot;B</h1>');
    expect(html).toContain('Sample');
    expect(html).toContain('Engine · Server');
    expect(html).toContain('data-run="ok"');
    expect(html).toContain('>Run ok<');
  });
});

const FLOW_ENGINES = ['server', 'local', 'pro', 'pyodide', 'edge'] as const;

function flowWiring(html: string, id: (typeof FLOW_ENGINES)[number]): string {
  const match = html.match(new RegExp(`data-engine="${id}" data-wiring="([^"]+)"`));
  if (!match) throw new Error(`missing engine node ${id}`);
  return match[1] ?? '';
}

function expectOneCurrent(html: string, id: (typeof FLOW_ENGINES)[number]): void {
  expect(html.match(/data-engine="[^"]+" data-wiring="current"/g)).toHaveLength(1);
  expect(html.match(/data-source="[^"]+" data-wiring="current"/g)).toHaveLength(1);
  expect(html.match(/aria-current="true"/g)).toHaveLength(2);
  expect(html).toContain(`data-engine="${id}" data-wiring="current" aria-current="true"`);
  expect(html).not.toContain('aria-current="false"');
}

describe('desk engine flowchart', () => {
  test('sits above the session and lists every engine once', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    expect(html.indexOf('class="flow"')).toBeGreaterThan(-1);
    expect(html.indexOf('<section class="flow"')).toBeLessThan(html.indexOf('<header class="session'));
    expect(html).not.toContain('overflow-x: hidden');
    expect(html).toContain('aria-labelledby="desk-flow-title"');
    expect(html).toContain('aria-hidden="true"');
    let previous = -1;
    for (const id of FLOW_ENGINES) {
      const at = html.indexOf(`data-engine="${id}"`);
      expect(at).toBeGreaterThan(previous);
      previous = at;
      expect(html).toContain(
        id === 'server'
          ? 'hosted PYNE, sends script'
          : id === 'local'
            ? 'script stays on this machine'
            : id === 'pro'
              ? 'hosted PYNE, key, sends script'
              : id === 'pyodide'
                ? 'in the editor, subset'
                : 'worker host, not wired',
      );
    }
    expect(flowWiring(html, 'server')).toBe('current');
    expect(flowWiring(html, 'local')).toBe('needs-setup');
    expect(flowWiring(html, 'pro')).toBe('needs-setup');
    expect(flowWiring(html, 'pyodide')).toBe('available');
    expect(flowWiring(html, 'edge')).toBe('unwired');
    expect(html).toContain('>Not wired<');
    const edgeLi = html.match(/<li class="flow__node" data-engine="edge"[\s\S]*?<\/li>/);
    expect(edgeLi?.[0] ?? '').not.toContain('<a');
    expectOneCurrent(html, 'server');
    expect(html).toContain('>Current<');
    expect(html).toContain('>Ready<');
    expect(html).toContain('>Needs setup<');
    expect(html).not.toContain('class="flow__auto"');
    expect(deskWiringLabel(emptyDesk())).toBe('Server');
  });

  test('local and pyodide each take the single current marker', () => {
    const local = renderDeskHtml(
      { ...emptyDesk(), resolvedEngine: 'local', localProvisioned: true, engineLabel: 'Local' },
      'desk',
    );
    expect(flowWiring(local, 'local')).toBe('current');
    expect(flowWiring(local, 'server')).toBe('available');
    expectOneCurrent(local, 'local');
    expect(deskWiringLabel({ ...emptyDesk(), resolvedEngine: 'local' })).toBe('Local');

    const pyodide = renderDeskHtml(
      { ...emptyDesk(), resolvedEngine: 'pyodide', engineLabel: 'Pyodide' },
      'desk',
    );
    expect(flowWiring(pyodide, 'pyodide')).toBe('current');
    expect(flowWiring(pyodide, 'server')).toBe('available');
    expectOneCurrent(pyodide, 'pyodide');
  });

  test('pro is current only when the server path has a key', () => {
    const withKey = renderDeskHtml(
      { ...emptyDesk(), resolvedEngine: 'server', proKeyPresent: true },
      'desk',
    );
    expect(flowWiring(withKey, 'pro')).toBe('current');
    expect(flowWiring(withKey, 'server')).toBe('available');
    expectOneCurrent(withKey, 'pro');
    expect(withKey).not.toContain('pyn_');
    expect(withKey).not.toContain('Bearer');
    expect(deskWiringLabel({ ...emptyDesk(), proKeyPresent: true })).toBe('Pro');

    const noKey = renderDeskHtml(
      { ...emptyDesk(), resolvedEngine: 'server', proKeyPresent: false },
      'desk',
    );
    expect(flowWiring(noKey, 'pro')).toBe('needs-setup');
    expect(flowWiring(noKey, 'server')).toBe('current');
    expectOneCurrent(noKey, 'server');

    const keyElsewhere = renderDeskHtml(
      { ...emptyDesk(), resolvedEngine: 'local', localProvisioned: true, proKeyPresent: true },
      'desk',
    );
    expect(flowWiring(keyElsewhere, 'pro')).toBe('available');
    expect(flowWiring(keyElsewhere, 'local')).toBe('current');
    expectOneCurrent(keyElsewhere, 'local');
  });

  test('auto marks the resolved engine only, and edge is current only from the boolean', () => {
    const auto = renderDeskHtml(
      {
        ...emptyDesk(),
        modeAuto: true,
        resolvedEngine: 'local',
        localProvisioned: true,
      },
      'desk',
    );
    expect(auto).toContain('<p class="flow__auto">Auto mode</p>');
    expect(flowWiring(auto, 'local')).toBe('current');
    expect(flowWiring(auto, 'server')).toBe('available');
    expectOneCurrent(auto, 'local');

    const edge: DeskSnapshot = {
      ...emptyDesk(),
      resolvedEngine: 'server',
      proKeyPresent: true,
      edgeCurrent: true,
    };
    const html = renderDeskHtml(edge, 'desk');
    expect(flowWiring(html, 'edge')).toBe('current');
    expect(flowWiring(html, 'server')).toBe('available');
    expect(flowWiring(html, 'pro')).toBe('available');
    expectOneCurrent(html, 'edge');
    expect(deskWiringLabel(edge)).toBe('Edge');
    expect(html).not.toContain('workers.dev');
  });

  test('pyodide needs setup when the flag is off and it is not selected', () => {
    const html = renderDeskHtml({ ...emptyDesk(), allowPyodide: false }, 'desk');
    expect(flowWiring(html, 'pyodide')).toBe('needs-setup');
    expect(flowWiring(html, 'server')).toBe('current');
    expectOneCurrent(html, 'server');
  });

  test('setChart republishes when only the pro-key boolean changes', () => {
    const session = new DeskSession();
    let paints = 0;
    session.subscribe(() => {
      paints += 1;
    });
    session.setChart({ ...emptyDesk(), symbol: 'BTC/USDT' });
    session.setChart({ ...emptyDesk(), symbol: 'BTC/USDT', proKeyPresent: true });
    expect(paints).toBe(2);
    expect(session.get().proKeyPresent).toBe(true);
    expect(session.get().run).toBe('idle');
  });

  test('setChart republishes when only the exchange setting changes', () => {
    const session = new DeskSession();
    let paints = 0;
    session.subscribe(() => {
      paints += 1;
    });
    session.setChart({ ...emptyDesk(), symbol: 'BTC/USDT' });
    session.setChart({ ...emptyDesk(), symbol: 'BTC/USDT', datafeedExchange: 'coinbase' });
    expect(paints).toBe(2);
    expect(session.get().datafeedExchange).toBe('coinbase');
    expect(session.get().run).toBe('idle');
  });
});

const FLOW_BARS = ['csv', 'mock', 'coinbase', 'bybit'] as const;

function dataWiring(html: string, id: (typeof FLOW_BARS)[number]): string {
  const match = html.match(new RegExp(`data-source="${id}" data-wiring="([^"]+)"`));
  if (!match) throw new Error(`missing data node ${id}`);
  return match[1] ?? '';
}

function expectFedBy(html: string, id: (typeof FLOW_BARS)[number]): void {
  expect(html.match(/data-source="[^"]+" data-wiring="current"/g)).toHaveLength(1);
  expect(html).toContain(`data-source="${id}" data-wiring="current" aria-current="true"`);
  expect(html).toContain(`data-flow="shared" data-fed-by="${id}"`);
  expect(html.indexOf('<section class="flow"')).toBeLessThan(html.indexOf('<header class="session'));
  expect(html.indexOf('data-source="csv"')).toBeLessThan(html.indexOf('data-flow="shared"'));
  expect(html.indexOf('data-flow="shared"')).toBeLessThan(html.indexOf('data-engine="server"'));
  expect(html).not.toContain('overflow-x: hidden');
  for (const engine of FLOW_ENGINES) {
    const fed = html.match(
      new RegExp(
        `data-engine="${engine}" data-wiring="[^"]+"(?: aria-current="true")? data-fed-by="([^"]+)"`,
      ),
    );
    expect(fed?.[1]).toBe(id);
  }
}

describe('desk bars dataflow', () => {
  test('lists every bars variant above the engines on one shared rail', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    let previous = -1;
    for (const id of FLOW_BARS) {
      const at = html.indexOf(`data-source="${id}"`);
      expect(at).toBeGreaterThan(previous);
      previous = at;
      expect(html).not.toContain(`data-source="${id}" data-wiring="needs-setup"`);
    }
    expect(html).toContain('bars from a file');
    expect(html).toContain('built-in, no network');
    expect(html).toContain('public candles');
    expect(html).not.toMatch(/pair form|klines/);
    expect(html).not.toMatch(/sidecar|ccxt|venue-sample-fallback|Local feed|Fallback/);
    expect(html).toContain('>Ready<');
    expect(html).toContain('role="list"');
    expect(dataWiring(html, 'bybit')).toBe('current');
    expectFedBy(html, 'bybit');
    expect(html).toContain('Bybit feeds every engine');
    expectOneCurrent(html, 'server');
    expect(
      deskCurrentBars({
        barsPath: '   ',
        useMockBars: false,
        datafeedSource: 'sidecar',
        datafeedExchange: 'bybit',
      }),
    ).toBe('mock');
  });

  test('a set barsPath is CSV for every engine, even when Sample is on', () => {
    const html = renderDeskHtml(
      {
        ...emptyDesk(),
        barsPath: ' fixtures/sample-bars.csv ',
        useMockBars: true,
        datafeedSource: '',
        datafeedExchange: 'coinbase',
      },
      'desk',
    );
    expect(dataWiring(html, 'csv')).toBe('current');
    expect(dataWiring(html, 'mock')).toBe('available');
    expect(dataWiring(html, 'coinbase')).toBe('available');
    expect(dataWiring(html, 'bybit')).toBe('available');
    expectFedBy(html, 'csv');
    expect(html).toContain('CSV feeds every engine');
    expect(
      deskDataLabel({
        barsPath: ' fixtures/sample-bars.csv ',
        useMockBars: true,
        datafeedSource: '',
        datafeedExchange: 'coinbase',
      }),
    ).toBe('CSV');
    expectOneCurrent(html, 'server');
  });

  test('Sample is current when no path is set and useMockBars is on', () => {
    const html = renderDeskHtml(
      { ...emptyDesk(), useMockBars: true, datafeedExchange: 'coinbase' },
      'desk',
    );
    expect(dataWiring(html, 'mock')).toBe('current');
    expect(dataWiring(html, 'csv')).toBe('available');
    expect(dataWiring(html, 'coinbase')).toBe('available');
    expect(dataWiring(html, 'bybit')).toBe('available');
    expectFedBy(html, 'mock');
    expect(html).toContain('Sample feeds every engine');
    expectOneCurrent(html, 'server');
  });

  test('Coinbase current feeds every engine; removed settings stay on Sample', () => {
    const coinbase = renderDeskHtml(
      { ...emptyDesk(), useMockBars: false, datafeedExchange: 'coinbase', datafeedSource: '' },
      'desk',
    );
    expect(dataWiring(coinbase, 'coinbase')).toBe('current');
    expect(dataWiring(coinbase, 'bybit')).toBe('available');
    expect(dataWiring(coinbase, 'mock')).toBe('available');
    expectFedBy(coinbase, 'coinbase');
    expect(coinbase).toContain('Coinbase feeds every engine');
    expect(coinbase).not.toMatch(/sidecar|ccxt|venue-sample-fallback/);
    const engines = coinbase.match(/data-fed-by="coinbase"/g) ?? [];
    expect(engines.length).toBeGreaterThanOrEqual(5);
    expectOneCurrent(coinbase, 'server');

    const removed = renderDeskHtml(
      { ...emptyDesk(), useMockBars: false, datafeedSource: 'sidecar', datafeedExchange: 'binance' },
      'desk',
    );
    expect(dataWiring(removed, 'mock')).toBe('current');
    expect(dataWiring(removed, 'coinbase')).toBe('available');
    expectFedBy(removed, 'mock');
    expectOneCurrent(removed, 'server');
  });
});

function nodeHtml(html: string, attr: 'data-source' | 'data-engine', id: string): string {
  const token = `${attr}="${id}"`;
  const at = html.indexOf(token);
  if (at < 0) throw new Error(`missing ${token}`);
  const end = html.indexOf('</li>', at);
  return html.slice(at, end < 0 ? html.length : end);
}

describe('desk flowchart choices', () => {
  test('Sample, Coinbase, Bybit, Server, and a provisioned Local are select links', () => {
    const html = renderDeskHtml(
      { ...emptyDesk(), useMockBars: true, symbol: 'not-a-node' },
      'desk',
    );
    expect(html.match(/<style/g)).toHaveLength(1);
    expect(html).toContain("script-src 'none'");
    expect(html).not.toContain('<script');
    expect(html).not.toContain('overflow-x');
    expect(html).toContain('min-block-size: 24px');
    expect(html).toContain('min-width: 0');
    expect(html).toContain('.flow__hit:focus-visible');
    expect(html).toContain('background-color: var(--desk-btn-sec-hover)');
    expect(html).toContain('background-color: var(--desk-btn-sec-bg)');
    expect(html).not.toContain(encodeURIComponent(JSON.stringify(['mock'])));
    expect(html).not.toContain(encodeURIComponent(JSON.stringify(['edge'])));
    expect(html).not.toContain(encodeURIComponent(JSON.stringify(['csv'])));
    expect(html).not.toContain('not-a-node%');

    const sample = nodeHtml(html, 'data-source', 'mock');
    expect(sample).toContain(`class="flow__hit" href="${deskSelectHref('sample')}"`);
    expect(sample).toContain('aria-labelledby="desk-data-mock-title desk-data-mock-state"');
    expect(sample).toContain('id="desk-data-mock-title">Sample<');
    expect(sample).toContain('id="desk-data-mock-state">Current<');
    expect(sample).not.toContain('tabindex');

    const coinbase = nodeHtml(html, 'data-source', 'coinbase');
    expect(coinbase).toContain(`href="${deskSelectHref('coinbase')}"`);
    expect(coinbase).toContain('>Coinbase<');
    expect(coinbase).toContain('>Ready<');

    const bybit = nodeHtml(html, 'data-source', 'bybit');
    expect(bybit).toContain(`href="${deskSelectHref('bybit')}"`);
    expect(bybit).toContain('>Bybit<');

    expect(nodeHtml(html, 'data-source', 'csv')).toContain('href="command:axis.pickData"');
    expect(nodeHtml(html, 'data-source', 'csv')).not.toContain(DESK_SELECT_COMMAND);

    const server = nodeHtml(html, 'data-engine', 'server');
    expect(server).toContain(`href="${deskSelectHref('server')}"`);
    expect(server).toContain('aria-labelledby="desk-engine-server-title desk-engine-server-state"');
    expect(server).toContain('>Server<');
    expect(server).toContain('>Current<');

    const local = nodeHtml(html, 'data-engine', 'local');
    expect(local).toContain('href="command:axis.engine.setup"');
    expect(local).toContain('>Needs setup<');
    expect(local).not.toContain(DESK_SELECT_COMMAND);

    expect(nodeHtml(html, 'data-engine', 'pro')).toContain(`href="${deskSelectHref('pro')}"`);
    expect(nodeHtml(html, 'data-engine', 'pyodide')).toContain(`href="${deskSelectHref('pyodide')}"`);

    const edge = nodeHtml(html, 'data-engine', 'edge');
    expect(edge).toContain('class="flow__plain"');
    expect(edge).not.toContain('href=');
    expect(edge).not.toContain('flow__hit');

    const provisioned = renderDeskHtml(
      { ...emptyDesk(), useMockBars: true, localProvisioned: true },
      'desk',
    );
    expect(nodeHtml(provisioned, 'data-engine', 'local')).toContain(
      `href="${deskSelectHref('local')}"`,
    );
  });

  test('Pyodide has no href when allowPyodide is false and a select link when it is true', () => {
    const gated = renderDeskHtml({ ...emptyDesk(), allowPyodide: false }, 'desk');
    const off = nodeHtml(gated, 'data-engine', 'pyodide');
    expect(off).toContain('class="flow__plain"');
    expect(off).not.toContain('href=');
    expect(gated).toContain("script-src 'none'");

    const allowed = renderDeskHtml({ ...emptyDesk(), allowPyodide: true }, 'desk');
    expect(nodeHtml(allowed, 'data-engine', 'pyodide')).toContain(
      `href="${deskSelectHref('pyodide')}"`,
    );
    expect(nodeHtml(allowed, 'data-engine', 'edge')).not.toContain('href=');
  });
});

describe('desk flow disclosures', () => {
  test('Data and Engines are collapsed details whose summaries carry the live pick', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    expect(html).toContain('<details class="flow__disclose" data-disclose="data">');
    expect(html).toContain('<details class="flow__disclose" data-disclose="engine">');
    expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    expect(html.match(/<summary class="flow__summary">/g)).toHaveLength(2);
    expect(html.match(/class="flow__twist"/g)).toHaveLength(2);
    expect(html).toContain('id="desk-data-title">Data<');
    expect(html).toContain('id="desk-engine-title">Engines<');
    expect(html).toContain('<span class="flow__summary-value">Bybit</span>');
    expect(html).toContain('<span class="flow__summary-value">Server</span>');
  });

  test('each lane keeps its nodes inside its own disclosure around the shared rail', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    const dataAt = html.indexOf('data-disclose="data"');
    const csvAt = html.indexOf('data-source="csv"');
    const dataEnd = html.indexOf('</details>', dataAt);
    const shareAt = html.indexOf('data-flow="shared"');
    const engineAt = html.indexOf('data-disclose="engine"');
    const edgeAt = html.indexOf('data-engine="edge"');
    const engineEnd = html.indexOf('</details>', engineAt);
    expect(dataAt).toBeGreaterThan(-1);
    expect(csvAt).toBeGreaterThan(dataAt);
    expect(csvAt).toBeLessThan(dataEnd);
    expect(dataEnd).toBeLessThan(shareAt);
    expect(shareAt).toBeLessThan(engineAt);
    expect(engineAt).toBeGreaterThan(-1);
    expect(edgeAt).toBeGreaterThan(engineAt);
    expect(edgeAt).toBeLessThan(engineEnd);
  });

  test('summaries follow the picked bars file and the resolved engine', () => {
    const csv = renderDeskHtml({ ...emptyDesk(), barsPath: 'fixtures/bars.csv' }, 'desk');
    expect(csv).toContain('<span class="flow__summary-value">CSV</span>');
    const sample = renderDeskHtml({ ...emptyDesk(), useMockBars: true }, 'desk');
    expect(sample).toContain('<span class="flow__summary-value">Sample</span>');
    const autoLocal = renderDeskHtml(
      { ...emptyDesk(), modeAuto: true, resolvedEngine: 'local', localProvisioned: true },
      'desk',
    );
    expect(autoLocal).toContain('<span class="flow__summary-value">Local (auto)</span>');
    const pro = renderDeskHtml({ ...emptyDesk(), proKeyPresent: true }, 'desk');
    expect(pro).toContain('<span class="flow__summary-value">Pro</span>');
    const edge = renderDeskHtml({ ...emptyDesk(), edgeCurrent: true }, 'desk');
    expect(edge).toContain('<span class="flow__summary-value">Edge</span>');
  });

  test('disclosure chrome: pointer, marker, rotation, hover/focus, motion, and hc rules', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    expect(html).toContain('cursor: pointer;');
    expect(html).toContain('.flow__summary::-webkit-details-marker { display: none; }');
    expect(html).toContain(
      '.flow__disclose[open] > .flow__summary .flow__twist { transform: rotate(90deg); }',
    );
    expect(html).toContain('.flow__summary:active { background-color: var(--desk-btn-sec-bg); }');
    expect(html).toContain('.flow__summary:hover { background-color: var(--desk-btn-sec-hover); }');
    expect(html).toContain('.flow__summary:focus-visible');
    expect(html).toContain('.flow__summary { min-block-size: 40px; }');
    expect(html).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.flow__twist \{ transition: none; \}/,
    );
    expect(html).toMatch(/@media \(forced-colors: active\)[\s\S]*?\.flow__twist \{ color: CanvasText; \}/);
  });

  test('odd-count button grids span the last button full width', () => {
    const html = renderDeskHtml(emptyDesk(), 'desk');
    expect(html).toContain('.grid > .btn:last-child:nth-child(odd)');
    expect(html).toContain('grid-column: 1 / -1;');
  });
});
