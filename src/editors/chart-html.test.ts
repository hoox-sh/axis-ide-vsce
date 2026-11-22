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
import {
  buildChartCspDirectives,
  buildChartWebviewHtml,
  escapeHtmlAttr,
  htmlHasInlineScript,
} from './chart-html';

const CSP_SOURCE = 'https://csp.example.vscode-webview.test';

describe('chart CSP HTML builder', () => {
  test('embeds cspSource in CSP directives and has no inline script', () => {
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: `${CSP_SOURCE}/main.js`,
      styleUri: `${CSP_SOURCE}/main.css`,
      bodyClass: 'vscode-dark',
    });

    expect(html).toContain(`script-src ${CSP_SOURCE}`);
    expect(html).not.toContain("script-src 'unsafe-inline'");
    expect(html).not.toContain('script-src *');
    expect(html).not.toContain("'wasm-unsafe-eval'");
    expect(html).not.toContain('worker-src');
    expect(
      html,
      "chart CSP keeps 'unsafe-inline' for element styles from the chart runtime",
    ).toContain(`style-src ${CSP_SOURCE} 'unsafe-inline'`);
    expect(html).toContain(`img-src ${CSP_SOURCE} data: blob:`);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).toContain("connect-src 'none'");
    expect(html).not.toContain('data-axis-pyodide-index');
    expect(html).toContain(`src="${CSP_SOURCE}/main.js"`);
    expect(html).toContain(`href="${CSP_SOURCE}/main.css"`);
    expect(html).toContain('id="chart-host"');
    expect(html).toContain('id="chart-toolbar"');
    expect(html).toContain('aria-label="Chart tools"');
    expect(html).toContain('id="tool-trendline"');
    expect(html).toContain('title="Trendline (two clicks)"');
    expect(html).toContain('id="tool-ray"');
    expect(html).toContain('id="tool-rect"');
    expect(html).toContain('id="tool-hline"');
    expect(html).toContain('id="tool-vline"');
    expect(html).toContain('id="tool-arrow"');
    expect(html).toContain('id="tool-ellipse"');
    expect(html).toContain('id="tool-text"');
    expect(html).toContain('id="chart-debug-back"');
    expect(html).toContain('id="chart-debug-jump-back"');
    expect(html).toContain('id="chart-debug-jump-fwd"');
    expect(html).toContain('id="chart-debug-last"');
    expect(html).toContain('id="chart-debug-prev-trade"');
    expect(html).toContain('id="chart-debug-next-trade"');
    expect(html).toContain('id="tool-layers"');
    expect(html).toContain('id="tool-data"');
    expect(html).toContain('id="tool-legend"');
    expect(html).toContain('id="tool-fullscreen"');
    expect(html).toContain('id="tool-open-source"');
    expect(html).toContain('id="tool-live-safe"');
    expect(html).toContain('id="chart-legend"');
    expect(html).toContain('id="chart-layers"');
    expect(html).toContain('id="chart-data-window"');
    expect(html).toContain('id="chart-mark"');
    expect(html).toContain('id="chart-hud"');
    expect(html).toContain('id="chart-plot-count"');
    expect(html).toContain('id="chart-plugins"');
    expect(html).toContain('class="chart-plugins"');
    expect(html).toContain('aria-hidden="true"');
    expect(html.toLowerCase()).not.toContain('tradingview');
    expect(html).toContain('id="drawing-overlay"');
    expect(html).toContain('id="chart-toggle-inputs"');
    expect(html).toContain('id="chart-toggle-strategy"');
    expect(html).toContain('id="chart-pane-chrome"');
    expect(html).toContain('id="chart-toggle-volume-pane"');
    expect(html).toContain('id="chart-toggle-oscillator-pane"');
    expect(html).toContain('data-chrome="pane-volume"');
    expect(html).toContain('data-chrome="pane-oscillator"');
    expect(html).toContain('id="chart-inputs"');
    expect(html).toContain('id="chart-inputs-apply"');
    expect(html).toMatch(
      /<dialog id="chart-inputs" class="chart-modal chart-inputs" aria-labelledby="chart-inputs-title" hidden>/,
    );
    expect(html).toContain('<h2 id="chart-inputs-title" class="chart-modal__title">Inputs</h2>');
    expect(html).toContain('id="chart-inputs-close"');
    expect(html).toContain('aria-label="Close inputs"');
    expect(html).toContain('id="chart-inputs-dismiss"');
    expect(html).toContain('>Close</button>');
    expect(html).toMatch(/<button[^>]*id="chart-inputs-confirm-cancel"[^>]*hidden[^>]*>/);
    expect(html).toMatch(/<button[^>]*id="chart-inputs-confirm-run"[^>]*hidden[^>]*>/);
    expect(html).toContain('aria-label="Back to inputs"');
    expect(html).toContain('aria-label="Confirm these values and run"');
    expect(html).toContain('id="chart-inputs-fields"');
    expect(html).not.toContain('chart-panel chart-inputs');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('aria-modal');
    const shellAt = html.indexOf('<div id="chart-shell"');
    const dialogAt = html.indexOf('<dialog id="chart-inputs"');
    const scriptAt = html.indexOf('<script src=');
    expect(shellAt).toBeGreaterThan(-1);
    expect(dialogAt).toBeGreaterThan(shellAt);
    expect(dialogAt).toBeLessThan(scriptAt);
    expect(html).toMatch(
      /<div id="chart-shell"[\s\S]*<dialog id="chart-inputs"[\s\S]*<\/dialog>[\s\S]*<\/div>\s*<script src=/,
    );
    expect(html).toContain('id="tool-drawing-menu"');
    expect(html).toContain('class="axis-icon__label">Apply</span>');
    expect(html).toContain('class="chart-toolbar__icon"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('aria-label="Trendline"');
    expect(html).toContain('aria-label="Export CSV"');
    expect(html).not.toContain('Apply &amp; Run');
    expect(html).toContain('id="chart-run-status"');
    expect(html).toContain('id="chart-debug-start"');
    expect(html).toContain('id="chart-debug-step"');
    expect(html).toContain('id="chart-debug-cursor"');
    expect(html).toContain('aria-label="Bar step"');
    expect(html).toContain('id="chart-strategy"');
    expect(html).toContain('id="chart-strategy-csv"');
    expect(html).toContain('id="chart-strategy-stats"');
    expect(html).toContain('id="chart-strategy-table"');
    expect(html).toContain('id="chart-strategy-metrics"');
    expect(html).toContain('id="chart-strategy-equity"');
    expect(html).toContain('id="chart-strategy-trips"');
    expect(html).toContain('class="chart-strategy__name">Strategy</p>');
    expect(html).toContain('id="chart-strategy-hint"');
    expect(html).toContain('Click a trade to inspect that bar');
    expect(html).toContain('data-strategy-filter="all"');
    expect(html).toContain('data-strategy-filter="entries"');
    expect(html).toContain('data-strategy-filter="exits"');
    expect(html).toContain('>All</button>');
    expect(html).toContain('>Entries</button>');
    expect(html).toContain('>Exits</button>');
    expect(html).toContain('id="chart-engine-tables"');
    expect(html).toContain('id="chart-window-chip"');
    expect(html).toContain('id="chart-alerts-chip"');
    expect(html).toContain('data-chrome="inputs"');
    expect(html).toContain('data-chrome="strategy"');
    expect(html).toContain('class="vscode-dark"');
    expect(htmlHasInlineScript(html)).toBe(false);
    expect(html.includes('<script>')).toBe(false);
  });

  test('drawing tools render as one flyout popover menu trigger', () => {
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: `${CSP_SOURCE}/main.js`,
      styleUri: `${CSP_SOURCE}/main.css`,
      bodyClass: 'vscode-dark',
    });
    // One trigger, no inline tool buttons.
    expect(html).toContain('id="tool-drawing-menu"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="chart-drawing-tools"');
    expect(html).toContain('commandfor="chart-drawing-tools"');
    expect(html).toContain('command="toggle-popover"');
    // Popover immediately after trigger (menu pattern), named by the trigger.
    expect(html).toMatch(
      /id="tool-drawing-menu"[\s\S]*?<div id="chart-drawing-tools" class="chart-drawing-menu" popover="auto">/,
    );
    expect(html).toContain('focusgroup="menu nomemory"');
    expect(html).toContain('aria-labelledby="tool-drawing-menu"');
    // All eight tools inside the flyout as menuitemradio with stable ids/data-tool.
    for (const tool of ['trendline', 'ray', 'rect', 'hline', 'vline', 'arrow', 'ellipse', 'text']) {
      expect(html).toContain(`data-tool="${tool}"`);
      expect(html).toContain(`id="tool-${tool}"`);
    }
    expect(html.match(/role="menuitemradio"/g)?.length).toBe(8);
    expect(html.match(/aria-checked="false"/g)?.length).toBeGreaterThanOrEqual(8);
    // The eight loose toolbar buttons are gone (kept only inside the popover).
    expect(html).not.toContain('class="chart-toolbar__btn" data-tool=');
  });

  test('default CSP directives omit Pyodide widen', () => {
    const csp = buildChartCspDirectives(CSP_SOURCE).join('; ');
    expect(csp).toBe(
      [
        "default-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        `script-src ${CSP_SOURCE}`,
        `style-src ${CSP_SOURCE} 'unsafe-inline'`,
        `img-src ${CSP_SOURCE} data: blob:`,
        "connect-src 'none'",
      ].join('; '),
    );
    expect(csp).not.toContain('wasm-unsafe-eval');
    expect(csp).not.toContain('worker-src');
    expect(
      csp,
      "chart CSP keeps 'unsafe-inline' for element styles from the chart runtime",
    ).toContain("'unsafe-inline'");
  });

  test('allowPyodide widens script-src, connect-src (webview + CDN), and worker-src blob:', () => {
    const directives = buildChartCspDirectives(CSP_SOURCE, true);
    const csp = directives.join('; ');
    expect(csp).toContain(`script-src ${CSP_SOURCE} 'wasm-unsafe-eval' https://cdn.jsdelivr.net`);
    expect(csp).toContain(`worker-src blob: ${CSP_SOURCE}`);
    expect(csp).toContain(`connect-src ${CSP_SOURCE} https://cdn.jsdelivr.net`);
    expect(csp).not.toContain("connect-src 'none'");
    expect(
      csp,
      "chart CSP keeps 'unsafe-inline' for element styles from the chart runtime",
    ).toContain(`style-src ${CSP_SOURCE} 'unsafe-inline'`);

    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: `${CSP_SOURCE}/main.js`,
      styleUri: `${CSP_SOURCE}/main.css`,
      bodyClass: 'vscode-dark',
      allowPyodide: true,
    });
    expect(html).toContain(`script-src ${CSP_SOURCE} 'wasm-unsafe-eval' https://cdn.jsdelivr.net`);
    expect(html).toContain(`worker-src blob: ${CSP_SOURCE}`);
    expect(html).toContain('data-axis-pyodide-index="https://cdn.jsdelivr.net/pyodide/v0.29.5/full/"');
    expect(htmlHasInlineScript(html)).toBe(false);
  });

  test('allowPyodide uses the bundled webview index when provided', () => {
    const bundled = `${CSP_SOURCE}/vendor/pyodide/0.29.5/`;
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: `${CSP_SOURCE}/main.js`,
      styleUri: `${CSP_SOURCE}/main.css`,
      bodyClass: 'vscode-dark',
      allowPyodide: true,
      pyodideIndex: bundled,
    });
    expect(html).toContain(`data-axis-pyodide-index="${bundled}"`);
    expect(html).not.toContain('data-axis-pyodide-index="https://cdn.jsdelivr.net');
    // Bundled boot still needs connect-src for the extension origin (Wasm fetch).
    expect(html).toContain(`connect-src ${CSP_SOURCE}`);
  });

  test('escapes URI attribute characters', () => {
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: 'https://x.test/a"onclick=alert(1)',
      styleUri: 'https://x.test/b<script>',
      bodyClass: 'vscode-dark',
    });
    const escapedScript = escapeHtmlAttr('https://x.test/a"onclick=alert(1)');
    expect(html).toContain(`src="${escapedScript}"`);
    // Quote is escaped so the URI cannot break out of the attribute.
    expect(escapedScript).toContain('&quot;');
    expect(html).not.toContain('src="https://x.test/a"onclick');
    expect(html).toContain('&lt;script&gt;');
  });

  test('strips unsafe body class characters', () => {
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: 'a.js',
      styleUri: 'a.css',
      bodyClass: 'vscode-dark"><script>alert(1)</script>',
    });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('class="vscode-darkscriptalert1script"');
  });

  test('bottom pane renders Strategy/Logs/Glyphs tabs with panels', () => {
    const html = buildChartWebviewHtml({
      cspSource: CSP_SOURCE,
      scriptUri: `${CSP_SOURCE}/main.js`,
      styleUri: `${CSP_SOURCE}/main.css`,
      bodyClass: 'vscode-dark',
    });
    // Tablist + three tabs, Strategy selected by default.
    expect(html).toContain('id="chart-bottom-tablist"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('id="chart-tab-strategy"');
    expect(html).toContain('id="chart-tab-logs"');
    expect(html).toContain('id="chart-tab-glyphs"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-labelledby="chart-tab-strategy"');
    expect(html).toContain('aria-labelledby="chart-tab-logs"');
    expect(html).toContain('aria-labelledby="chart-tab-glyphs"');
    // Panels: only strategy visible by default; others hidden.
    expect(html).toContain('id="chart-panel-strategy"');
    expect(html).toContain('id="chart-panel-logs"');
    expect(html).toContain('id="chart-panel-glyphs"');
    expect(html).toMatch(/id="chart-panel-logs"[^>]*hidden/);
    expect(html).toMatch(/id="chart-panel-glyphs"[^>]*hidden/);
    expect(html).not.toMatch(/id="chart-panel-strategy"[^>]*hidden/);
    // Logs tab chrome.
    expect(html).toContain('id="chart-logs-list"');
    expect(html).toContain('id="chart-logs-clear"');
    expect(html).toContain('id="chart-logs-badge"');
    expect(html).toContain('id="chart-logs-empty"');
    expect(html).toContain('id="chart-logs-summary"');
    // Glyphs tab chrome.
    expect(html).toContain('id="chart-glyphs-search"');
    expect(html).toContain('id="chart-glyphs-cats"');
    expect(html).toContain('id="chart-glyphs-grid"');
    expect(html).toContain('id="chart-colors-grid"');
    expect(html).toContain('id="chart-glyphs-status"');
    // Strategy toolbar toggle stays available (not hidden by default).
    expect(html).toContain('id="chart-toggle-strategy"');
    expect(html).not.toMatch(/id="chart-toggle-strategy"[^>]*hidden/);
  });

  test('htmlHasInlineScript detects body-bearing tags but allows src scripts', () => {
    expect(htmlHasInlineScript('<script>alert(1)</script>')).toBe(true);
    expect(htmlHasInlineScript('<script type="text/javascript">x()</script>')).toBe(true);
    expect(htmlHasInlineScript('<script src="x.js"></script>')).toBe(false);
    expect(htmlHasInlineScript('<script type="module" src="x.js"></script>')).toBe(false);
  });
});
