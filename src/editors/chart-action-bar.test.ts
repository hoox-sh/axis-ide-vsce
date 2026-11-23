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

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { buildChartWebviewHtml } from './chart-html';
import { handleChartWebviewMessage } from './chart-messages';
import { buildChartInitStub } from './chart-messages';
import {
  HOST_TO_VIEW,
  VIEW_TO_HOST,
  encode,
} from '../protocol';

const CSP_SOURCE = 'https://csp.example.vscode-webview.test';
const CHART_MAIN_TS = readFileSync(
  join(import.meta.dir, '../../webview/chart/src/main.ts'),
  'utf8',
);
const CHART_STYLE_CSS = readFileSync(
  join(import.meta.dir, '../../webview/chart/src/style.css'),
  'utf8',
);

function buildHtml(): string {
  return buildChartWebviewHtml({
    cspSource: CSP_SOURCE,
    scriptUri: `${CSP_SOURCE}/main.js`,
    styleUri: `${CSP_SOURCE}/main.css`,
    bodyClass: 'vscode-dark',
  });
}

/** Every action-bar button id that must have a click path (local toggle or postMessage). */
const ACTION_BAR_BUTTON_IDS = [
  'tool-trendline',
  'tool-ray',
  'tool-rect',
  'tool-hline',
  'tool-vline',
  'tool-arrow',
  'tool-ellipse',
  'tool-text',
  'tool-layers',
  'tool-data',
  'tool-legend',
  'tool-fullscreen',
  'tool-open-source',
  'tool-live-safe',
  'chart-debug-start',
  'chart-debug-jump-back',
  'chart-debug-back',
  'chart-debug-step',
  'chart-debug-jump-fwd',
  'chart-debug-last',
  'chart-debug-prev-trade',
  'chart-debug-next-trade',
  'chart-toggle-inputs',
  'chart-toggle-volume-pane',
  'chart-toggle-oscillator-pane',
  'chart-inputs-close',
  'chart-inputs-dismiss',
  'chart-inputs-apply',
] as const;

/** Every data-chrome attribute value present in the toolbar markup — each must be handled in main.ts. */
const CHROME_ATTRIBUTES = [
  'layers',
  'data',
  'legend',
  'fullscreen',
  'open-source',
  'live-safe',
  'debug-start',
  'debug-jump-back',
  'debug-back',
  'debug-step',
  'debug-jump-fwd',
  'debug-last',
  'debug-prev-trade',
  'debug-next-trade',
  'inputs',
  'pane-volume',
  'pane-oscillator',
] as const;

/** Every data-tool attribute value present in the toolbar markup — each must be handled in main.ts. */
const TOOL_ATTRIBUTES = ['trendline', 'ray', 'arrow', 'rect', 'ellipse', 'hline', 'vline', 'text'] as const;

/** View→host envelope types used by the action bar — each must map to a handled ChartMessageHandle kind. */
const ACTION_BAR_VIEW_TO_HOST_TYPES = [
  VIEW_TO_HOST.DrawingSetTool,
  VIEW_TO_HOST.DrawingCommit,
  VIEW_TO_HOST.ChartRequestReload,
  VIEW_TO_HOST.ChartApplyInputs,
  VIEW_TO_HOST.ChartViewport,
  VIEW_TO_HOST.ChartBarBreakpoint,
  VIEW_TO_HOST.ChartSelectTrade,
  VIEW_TO_HOST.ChartFullscreen,
] as const;

/** Extract all attribute values for a given attribute name from HTML (regex, no DOMParser). */
function attrValues(html: string, attr: string): string[] {
  const re = new RegExp(`\\b${attr}="([^"]*)"`, 'g');
  const out: string[] = [];
  for (const m of html.matchAll(re)) {
    out.push(m[1]);
  }
  return out;
}

describe('chart action bar — no orphaned attributes', () => {
  test('every action-bar button id is present in the built HTML', () => {
    const html = buildHtml();
    for (const id of ACTION_BAR_BUTTON_IDS) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  test('every data-chrome attribute has a corresponding handler in main.ts', () => {
    const html = buildHtml();
    const seen = new Set(attrValues(html, 'data-chrome'));
    for (const action of CHROME_ATTRIBUTES) {
      expect(seen.has(action), `missing data-chrome="${action}"`).toBe(true);
    }
    // No unexpected data-chrome values (everything declared must be handled).
    for (const action of seen) {
      expect(
        CHROME_ATTRIBUTES.includes(action as (typeof CHROME_ATTRIBUTES)[number]),
        `unhandled data-chrome="${action}"`,
      ).toBe(true);
    }
    for (const action of CHROME_ATTRIBUTES) {
      expect(
        CHART_MAIN_TS.includes(`action === '${action}'`),
        `main.ts missing action === '${action}'`,
      ).toBe(true);
    }
    expect(CHART_MAIN_TS).toContain("getAttribute('data-tool')");
    expect(CHART_MAIN_TS).toContain('chart-inputs-apply');
  });

  test('renderInputs reveals the toggle without auto-opening the dialog', () => {
    const match = CHART_MAIN_TS.match(/function renderInputs\(\)[\s\S]*?\n}\n/);
    const body = match?.[0] ?? '';
    expect(body, 'renderInputs not found in main.ts').not.toBe('');
    expect(body).toContain('toggle.hidden = false');
    expect(body).toContain('dialog.hidden = false');
    expect(body).toContain('dialog.hidden = true');
    expect(body).toContain('if (dialog.open) dialog.close()');
    // Regression: the Inputs dialog must NOT auto-open on run; the user opens it
    // via the data-chrome="inputs" toolbar button.
    expect(body).not.toContain('showModal');
  });

  test('the Inputs toggle opens and closes the native dialog', () => {
    const match = CHART_MAIN_TS.match(/if \(action === 'inputs'\)[\s\S]*?\n\s{4}\}\n/);
    const body = match?.[0] ?? '';
    expect(body, 'inputs action not found in main.ts').not.toBe('');
    expect(body).toContain('showModal()');
    expect(body).toContain('dialog.close()');
    expect(body).toContain('syncInputsToggle()');
    expect(body).toContain('[data-input-title]');
  });

  test('Apply posts chart.applyInputs and closes the dialog', () => {
    const match = CHART_MAIN_TS.match(
      /document\.getElementById\('chart-inputs-apply'\)\?\.addEventListener\('click',[\s\S]*?\n\s{2}\}\);\n/,
    );
    const body = match?.[0] ?? '';
    expect(body, 'apply listener not found in main.ts').not.toBe('');
    expect(body).toContain('postApplyInputs()');
    expect(body).toContain('closeInputsDialog()');
  });

  test('the close event and both close buttons sync the toolbar', () => {
    expect(CHART_MAIN_TS).toContain(
      "document.getElementById('chart-inputs')?.addEventListener('close'",
    );
    expect(CHART_MAIN_TS).toContain('syncInputsToggle()');
    expect(CHART_MAIN_TS).toContain(
      "document.getElementById('chart-inputs-close')?.addEventListener('click'",
    );
    expect(CHART_MAIN_TS).toContain(
      "document.getElementById('chart-inputs-dismiss')?.addEventListener('click'",
    );
  });

  test('every data-tool attribute has a corresponding handler in main.ts', () => {
    const html = buildHtml();
    const seen = new Set(attrValues(html, 'data-tool'));
    for (const tool of TOOL_ATTRIBUTES) {
      expect(seen.has(tool), `missing data-tool="${tool}"`).toBe(true);
    }
    for (const tool of seen) {
      expect(
        TOOL_ATTRIBUTES.includes(tool as (typeof TOOL_ATTRIBUTES)[number]),
        `unhandled data-tool="${tool}"`,
      ).toBe(true);
    }
  });

  test('HUD chips hide via CSS when [hidden] (plot-count blank oval regression)', () => {
    const html = buildHtml();
    expect(html).toContain('id="chart-plot-count"');
    expect(html).toContain('id="chart-window-chip"');
    expect(html).toContain('id="chart-alerts-chip"');
    expect(html).toMatch(/id="chart-plot-count"[^>]*class="chart-plugins__chip"[^>]*hidden/);
    expect(CHART_STYLE_CSS).toContain('.chart-plugins__chip[hidden]');
    expect(CHART_STYLE_CSS).toMatch(/\.chart-plugins__chip\[hidden\]\s*\{\s*display:\s*none/);
    expect(CHART_MAIN_TS).toContain('data-plot-count');
    expect(CHART_MAIN_TS).toContain("el.textContent = String(n)");
  });
});

describe('chart action bar — view→host plumbing', () => {
  const session = {
    init: buildChartInitStub({
      theme: 'void',
      seriesKey: 'binance|spot|BTC/USDT|1m',
      panes: [{ id: 'price', kind: 'price' }],
      cssVars: { '--axis-bg': '#050505' },
    }),
    full: { bars: [], seq: 1 },
  };

  const payloads: Record<string, unknown> = {
    [VIEW_TO_HOST.DrawingSetTool]: { tool: 'trendline' },
    [VIEW_TO_HOST.DrawingCommit]: {
      id: 'd1',
      tool: 'trendline',
      points: [{ time: 0, price: 1 }, { time: 10, price: 2 }],
    },
    [VIEW_TO_HOST.ChartRequestReload]: {},
    [VIEW_TO_HOST.ChartApplyInputs]: { inputs: [{ id: 'input-0-length', value: 14 }] },
    [VIEW_TO_HOST.ChartViewport]: { from: 0, to: 100 },
    [VIEW_TO_HOST.ChartBarBreakpoint]: { barIndex: 3 },
    [VIEW_TO_HOST.ChartSelectTrade]: { barIndex: 3 },
    [VIEW_TO_HOST.ChartFullscreen]: {},
  };

  const expectedKinds: Record<string, string> = {
    [VIEW_TO_HOST.DrawingSetTool]: 'setTool',
    [VIEW_TO_HOST.DrawingCommit]: 'commit',
    [VIEW_TO_HOST.ChartRequestReload]: 'requestReload',
    [VIEW_TO_HOST.ChartApplyInputs]: 'applyInputs',
    [VIEW_TO_HOST.ChartViewport]: 'viewport',
    [VIEW_TO_HOST.ChartBarBreakpoint]: 'barBreakpoint',
    [VIEW_TO_HOST.ChartSelectTrade]: 'selectTrade',
    [VIEW_TO_HOST.ChartFullscreen]: 'fullscreen',
  };

  test('every action-bar view→host envelope type maps to a handled ChartMessageHandle kind', () => {
    const handledKinds = new Set<string>();
    for (const type of ACTION_BAR_VIEW_TO_HOST_TYPES) {
      const env = encode(type, payloads[type] as never, { id: 'x', ts: 1 });
      const result = handleChartWebviewMessage(env, session);
      expect(result.kind).not.toBe('reject');
      expect(result.kind).not.toBe('ignore');
      expect(result.kind).toBe(expectedKinds[type]);
      handledKinds.add(result.kind);
    }
    // Each type must produce a distinct, handled kind.
    expect(handledKinds.size).toBe(ACTION_BAR_VIEW_TO_HOST_TYPES.length);
  });

  test('drawing.setTool trendline is accepted as setTool kind (host decides open-source only)', () => {
    const env = encode(VIEW_TO_HOST.DrawingSetTool, { tool: 'trendline' });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('setTool');
    if (result.kind === 'setTool') expect(result.tool).toBe('trendline');
  });

  test('drawing.setTool cursor is accepted as setTool kind (local-only, host no-op)', () => {
    const env = encode(VIEW_TO_HOST.DrawingSetTool, { tool: 'cursor' });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('setTool');
    if (result.kind === 'setTool') expect(result.tool).toBe('cursor');
  });

  test('chart.requestReload maps to requestReload kind', () => {
    const env = encode(VIEW_TO_HOST.ChartRequestReload, {});
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('requestReload');
  });

  test('chart.applyInputs maps to applyInputs kind', () => {
    const env = encode(VIEW_TO_HOST.ChartApplyInputs, {
      inputs: [{ id: 'input-0-length', value: 14 }],
    });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('applyInputs');
    if (result.kind === 'applyInputs') {
      expect(result.inputs).toEqual([{ id: 'input-0-length', value: 14 }]);
    }
  });

  test('chart.viewport maps to viewport kind', () => {
    const env = encode(VIEW_TO_HOST.ChartViewport, { from: 0, to: 100 });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('viewport');
    if (result.kind === 'viewport') {
      expect(result.from).toBe(0);
      expect(result.to).toBe(100);
    }
  });

  test('chart.barBreakpoint maps to barBreakpoint kind', () => {
    const env = encode(VIEW_TO_HOST.ChartBarBreakpoint, { barIndex: 3 });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('barBreakpoint');
    if (result.kind === 'barBreakpoint') expect(result.barIndex).toBe(3);
  });

  test('chart.selectTrade maps to selectTrade kind', () => {
    const env = encode(VIEW_TO_HOST.ChartSelectTrade, { barIndex: 3 });
    const result = handleChartWebviewMessage(env, session);
    expect(result.kind).toBe('selectTrade');
    if (result.kind === 'selectTrade') expect(result.barIndex).toBe(3);
  });

  test('fullscreen stays a labeled toggle and posts chart.fullscreen, not DOM fullscreen', () => {
    const html = buildHtml();
    expect(html).toContain('id="tool-fullscreen"');
    expect(html).toContain('data-chrome="fullscreen"');
    expect(html).toContain('title="Fullscreen"');
    expect(html).toContain('aria-label="Fullscreen"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('>Full</span>');
    const match = CHART_MAIN_TS.match(/function toggleFullscreen\([\s\S]*?\n}\n/);
    const body = match?.[0] ?? '';
    expect(body, 'toggleFullscreen not found in main.ts').not.toBe('');
    expect(body).toContain("type: 'chart.fullscreen'");
    expect(body).toContain("setAttribute('aria-pressed'");
    expect(body).toContain("classList.toggle('is-active'");
    expect(body).not.toContain('requestFullscreen');
    expect(body).not.toContain('fullscreenchange');
    expect(CHART_MAIN_TS).not.toContain('requestFullscreen');
    expect(CHART_MAIN_TS).not.toContain('fullscreenchange');
    expect(CHART_STYLE_CSS).toContain(".chart-toolbar__btn[aria-pressed='true']");
  });

  test('host→view types are rejected when sent from the webview (wrong direction)', () => {
    const spoof = encode(HOST_TO_VIEW.ChartInit, session.init);
    const result = handleChartWebviewMessage(spoof, session);
    expect(result.kind).toBe('reject');
    if (result.kind === 'reject') {
      expect(result.error.code).toBe('BAD_TYPE');
    }
  });
});
