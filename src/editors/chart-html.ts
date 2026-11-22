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

import { axisIconLabel } from '../host/icons';
import { escapeHtmlAttr } from '../host/html';
import { PYODIDE_CDN_INDEX, PYODIDE_CDN_ORIGIN } from '../host/pyodide-profile';

export { escapeHtmlAttr };

/** Inputs for the chart webview HTML shell (URIs already passed through asWebviewUri). */
export interface ChartHtmlOptions {
  /** `webview.cspSource` — never hard-code `vscode-resource:` / `https:` here. */
  cspSource: string;
  scriptUri: string;
  styleUri: string;
  /** VS Code theme body class (`vscode-dark` / `vscode-light` / high-contrast variants). */
  bodyClass: string;
  /**
   * When true, widen chart CSP for optional Pyodide (`axis.engine.allowPyodide`).
   * Default false — paint-only matrix unchanged. See `docs/csp-matrix.md`.
   */
  allowPyodide?: boolean;
  /**
   * Index URL handed to the chart worker. Host passes the bundled
   * `vendor/pyodide/<version>/` webview URI; defaults to the jsDelivr index.
   */
  pyodideIndex?: string;
}

/**
 * Chart CSP directives (KD-6). Default paint-only; optional Pyodide widen adds
 * `'wasm-unsafe-eval'` + `worker-src blob: ${cspSource}` when `allowPyodide`.
 * `connect-src` also allows `${cspSource}` so a bundled worker can read the
 * Wasm/stdlib from the extension (jsDelivr stays for the no-bundle fallback).
 */
export function buildChartCspDirectives(cspSource: string, allowPyodide = false): string[] {
  const src = String(cspSource ?? '');
  const scriptSrc = allowPyodide
    ? `script-src ${src} 'wasm-unsafe-eval' ${PYODIDE_CDN_ORIGIN}`
    : `script-src ${src}`;
  const connectSrc = allowPyodide
    ? `connect-src ${src} ${PYODIDE_CDN_ORIGIN}`
    : "connect-src 'none'";
  const directives = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    scriptSrc,
    // Chart runtime sets element styles (tables, debug cursor, Lightweight Charts).
    `style-src ${src} 'unsafe-inline'`,
    // blob: reserved for canvas/LWC exports (design CSP matrix).
    `img-src ${src} data: blob:`,
    connectSrc,
  ];
  if (allowPyodide) {
    directives.push(`worker-src blob: ${src}`);
  }
  return directives;
}

/**
 * Build CSP + HTML for the chart custom editor webview.
 * No inline scripts (KD-6 / design CSP matrix). style-src keeps 'unsafe-inline'
 * because the chart runtime sets element styles (not theme CSS variables).
 */
export function buildChartWebviewHtml(opts: ChartHtmlOptions): string {
  const cspSource = String(opts.cspSource ?? '');
  const scriptUri = String(opts.scriptUri ?? '');
  const styleUri = String(opts.styleUri ?? '');
  const bodyClass = String(opts.bodyClass ?? 'vscode-dark');
  const allowPyodide = opts.allowPyodide === true;

  const csp = buildChartCspDirectives(cspSource, allowPyodide).join('; ');

  const safeCsp = escapeHtmlAttr(csp);
  const safeScript = escapeHtmlAttr(scriptUri);
  const safeStyle = escapeHtmlAttr(styleUri);
  const safeClass = bodyClass.replace(/[^a-zA-Z0-9_-]/g, '');
  const pyodideIndex = String(opts.pyodideIndex ?? '').trim() || PYODIDE_CDN_INDEX;
  const pyodideAttr = allowPyodide
    ? ` data-axis-pyodide-index="${escapeHtmlAttr(pyodideIndex)}"`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${safeCsp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AXIS Chart</title>
  <link rel="stylesheet" href="${safeStyle}" />
</head>
<body class="${safeClass}"${pyodideAttr}>
  <div id="chart-shell" class="chart-shell" data-axis-chart-shell="1">
    <div id="chart-toolbar" class="chart-toolbar" role="toolbar" aria-label="Chart tools">
      <svg id="chart-mark" class="chart-toolbar__mark" width="12" height="12" viewBox="0 0 1505.3611 1330.7858" aria-hidden="true" focusable="false">
        <g transform="matrix(2.2062294,0,0,2.2117592,-1506.9584,-1032.9513)" fill="currentColor">
          <path d="m 1024.04,675.876 c 9.61,8.797 21.53,21.439 30.93,30.842 l 60.92,60.911 64.67,-64.663 119.79,-0.021 65.02,64.909 -65.07,65.008 -119.48,0.035 c -21.7,-21.207 -43.47,-43.36 -64.98,-64.832 l -91.24,91.236 c -5.86,-2.803 -80.868,-79.926 -92.266,-91.298 l -64.893,64.883 -119.277,-0.045 -65.117,-65.099 64.831,-64.765 119.814,-0.031 64.627,64.595 z"/>
          <path d="m 1232.94,467.045 92.02,10e-4 v 91.811 c -26.49,27.819 -56.93,57.065 -84.22,84.402 -24.41,1.422 -66.03,0.153 -92.08,0.169 l -0.01,-92.172 z"/>
          <path d="m 807.882,892.19 91.983,-0.005 -0.021,91.784 c -27.549,28.221 -56.511,56.651 -84.537,84.501 -29.899,0.53 -61.821,0.03 -91.855,0.03 l -0.006,-92.147 c 27.99,-28.21 56.136,-56.265 84.436,-84.163 z"/>
          <path d="m 723.569,467.027 91.556,0.002 c 28.133,26.948 57.059,56.938 84.669,84.614 l 0.052,91.703 -92.108,0.075 -84.298,-84.317 z"/>
          <path d="m 1148.68,892.158 91.71,-0.025 84.61,84.679 -0.01,91.668 c -30.37,0.36 -61.52,0.06 -91.94,0.09 l -84.38,-84.377 z"/>
        </g>
      </svg>
      <!-- Drawing tools: one trigger, opens a popover menu of the eight tools.
           Menu pattern per modern-web-guidance guide id "menu": popover=auto + command
           invoker, focusgroup (with role fallback in JS), aria-expanded/aria-controls on
           the trigger, menuitemradio items (one tool active at a time). -->
      <button type="button" id="tool-drawing-menu" class="chart-toolbar__btn chart-drawing-menu__trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="chart-drawing-tools" title="Drawing tools" aria-label="Drawing tools" commandfor="chart-drawing-tools" command="toggle-popover">${axisIconLabel('trendline', 'Draw', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <div id="chart-drawing-tools" class="chart-drawing-menu" popover="auto">
        <div class="chart-drawing-menu__menu" focusgroup="menu nomemory" aria-labelledby="tool-drawing-menu">
          <div role="group" aria-label="Drawing tool">
            <button type="button" id="tool-trendline" class="chart-drawing-menu__item" data-tool="trendline" role="menuitemradio" aria-checked="false" title="Trendline (two clicks)" aria-label="Trendline">${axisIconLabel('trendline', 'Trendline', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-ray" class="chart-drawing-menu__item" data-tool="ray" role="menuitemradio" aria-checked="false" title="Ray (two clicks, extends past second point)" aria-label="Ray">${axisIconLabel('ray', 'Ray', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-rect" class="chart-drawing-menu__item" data-tool="rect" role="menuitemradio" aria-checked="false" title="Rectangle (two clicks)" aria-label="Rectangle">${axisIconLabel('rect', 'Rect', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-hline" class="chart-drawing-menu__item" data-tool="hline" role="menuitemradio" aria-checked="false" title="Horizontal line (one click)" aria-label="Horizontal line">${axisIconLabel('hline', 'H-Line', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-vline" class="chart-drawing-menu__item" data-tool="vline" role="menuitemradio" aria-checked="false" title="Vertical line (one click)" aria-label="Vertical line">${axisIconLabel('vline', 'V-Line', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-arrow" class="chart-drawing-menu__item" data-tool="arrow" role="menuitemradio" aria-checked="false" title="Arrow (two clicks)" aria-label="Arrow">${axisIconLabel('arrow', 'Arrow', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-ellipse" class="chart-drawing-menu__item" data-tool="ellipse" role="menuitemradio" aria-checked="false" title="Ellipse (two clicks)" aria-label="Ellipse">${axisIconLabel('ellipse', 'Ellipse', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-text" class="chart-drawing-menu__item" data-tool="text" role="menuitemradio" aria-checked="false" title="Text label (one click)" aria-label="Text label">${axisIconLabel('text', 'Text', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
          </div>
        </div>
      </div>
      <button type="button" id="tool-layers" class="chart-toolbar__btn" data-chrome="layers" aria-pressed="false" title="Layers" aria-label="Layers">${axisIconLabel('layers', 'Layers', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-data" class="chart-toolbar__btn" data-chrome="data" aria-pressed="false" title="Data window" aria-label="Data window">${axisIconLabel('data', 'Data', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-legend" class="chart-toolbar__btn" data-chrome="legend" aria-pressed="true" title="Legend" aria-label="Legend">${axisIconLabel('legend', 'Legend', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-fullscreen" class="chart-toolbar__btn" data-chrome="fullscreen" aria-pressed="false" title="Fullscreen" aria-label="Fullscreen">${axisIconLabel('fullscreen', 'Full', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-open-source" class="chart-toolbar__btn" data-chrome="open-source" title="Open source" aria-label="Open source">${axisIconLabel('source', 'Source', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-live-safe" class="chart-toolbar__btn" data-chrome="live-safe" aria-pressed="false" hidden title="Hide plots when static lookahead grep fired (not a live-safe proof)" aria-label="Live-safe">${axisIconLabel('live-safe', 'Live-safe', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <div id="chart-hud" class="chart-plugins" aria-label="Chart HUD">
        <span id="chart-plot-count" class="chart-plugins__chip" hidden></span>
        <span id="chart-window-chip" class="chart-plugins__chip" hidden></span>
        <span id="chart-alerts-chip" class="chart-plugins__chip" hidden></span>
        <div id="chart-plugins" class="chart-plugins" hidden aria-label="Active plugins"></div>
      </div>
      <span id="chart-run-status" class="chart-run-status" role="status" hidden></span>
      <div id="chart-debug" class="chart-debug" role="group" aria-label="Bar step">
        <button type="button" id="chart-debug-start" class="chart-toolbar__btn" data-chrome="debug-start" title="Jump to first bar" aria-label="Jump to first bar">${axisIconLabel('debug-start', 'First', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-jump-back" class="chart-toolbar__btn" data-chrome="debug-jump-back" title="Back 10 bars" aria-label="Back 10 bars">${axisIconLabel('jump-back', '-10', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-back" class="chart-toolbar__btn" data-chrome="debug-back" title="Back one bar" aria-label="Back one bar">${axisIconLabel('debug-back', '-1', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-step" class="chart-toolbar__btn" data-chrome="debug-step" title="Forward one bar" aria-label="Forward one bar">${axisIconLabel('debug-step', '+1', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-jump-fwd" class="chart-toolbar__btn" data-chrome="debug-jump-fwd" title="Forward 10 bars" aria-label="Forward 10 bars">${axisIconLabel('jump-fwd', '+10', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-last" class="chart-toolbar__btn" data-chrome="debug-last" title="Jump to last bar" aria-label="Jump to last bar">${axisIconLabel('debug-last', 'Last', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <span class="chart-debug__sep" aria-hidden="true"></span>
        <button type="button" id="chart-debug-prev-trade" class="chart-toolbar__btn" data-chrome="debug-prev-trade" title="Previous trade" aria-label="Previous trade">${axisIconLabel('trade-prev', 'Prev', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-debug-next-trade" class="chart-toolbar__btn" data-chrome="debug-next-trade" title="Next trade" aria-label="Next trade">${axisIconLabel('trade-next', 'Next', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <span id="chart-debug-readout" class="chart-debug__readout" hidden></span>
      </div>
      <button type="button" id="chart-toggle-inputs" class="chart-toolbar__btn" data-chrome="inputs" aria-pressed="false" hidden title="Inputs" aria-label="Inputs">${axisIconLabel('inputs', 'Inputs', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="chart-toggle-strategy" class="chart-toolbar__btn" data-chrome="strategy" aria-pressed="false" title="Bottom panel: strategy, logs, glyphs" aria-label="Toggle bottom panel">${axisIconLabel('strategy', 'Strategy', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <div id="chart-pane-chrome" class="chart-pane-chrome" role="group" aria-label="Chart panes" hidden>
        <button type="button" id="chart-toggle-volume-pane" class="chart-toolbar__btn" data-chrome="pane-volume" aria-pressed="true" title="Collapse or expand the volume pane" aria-label="Volume pane">Vol</button>
        <button type="button" id="chart-toggle-oscillator-pane" class="chart-toolbar__btn" data-chrome="pane-oscillator" aria-pressed="true" title="Collapse or expand the oscillator pane" aria-label="Oscillator pane">Osc</button>
      </div>
    </div>
    <div id="chart-legend" class="chart-legend" aria-label="Legend">
      <span id="chart-legend-title" class="chart-legend__title">AXIS</span>
      <ul id="chart-legend-plots" class="chart-legend__plots"></ul>
    </div>
    <div id="chart-layers" class="chart-popover" hidden>
      <p class="chart-popover__title">Layers</p>
      <ul id="chart-layers-list" class="chart-layers__list"></ul>
    </div>
    <div id="chart-data-window" class="chart-data-window" hidden>
      <p class="chart-popover__title">Data window</p>
      <table id="chart-data-table" class="chart-data-window__table"></table>
    </div>
    <div id="chart-stage" class="chart-stage">
      <div id="chart-host" class="chart-host" data-axis-chart-host="1" role="presentation">
        <p class="chart-host__placeholder">AXIS chart host</p>
      </div>
      <svg id="drawing-overlay" class="drawing-overlay" aria-hidden="true"></svg>
      <div id="chart-debug-cursor" class="chart-debug-cursor" hidden aria-hidden="true">
        <span id="chart-debug-cursor-label" class="chart-debug-cursor__label"></span>
      </div>
      <div id="chart-engine-tables" class="chart-engine-tables" hidden></div>
    </div>
    <dialog id="chart-inputs" class="chart-modal chart-inputs" aria-labelledby="chart-inputs-title" hidden>
      <header class="chart-modal__head">
        <h2 id="chart-inputs-title" class="chart-modal__title">Inputs</h2>
        <button type="button" id="chart-inputs-close" class="chart-modal__close" title="Close inputs" aria-label="Close inputs"><span aria-hidden="true">×</span></button>
      </header>
      <div id="chart-inputs-fields" class="chart-inputs__fields"></div>
      <footer class="chart-modal__foot">
        <button type="button" id="chart-inputs-dismiss" class="chart-toolbar__btn" title="Dismiss inputs" aria-label="Dismiss inputs">Close</button>
        <button type="button" id="chart-inputs-apply" class="chart-toolbar__btn" title="Apply these values and run" aria-label="Apply these values and run">${axisIconLabel('apply', 'Apply', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-inputs-confirm-cancel" class="chart-toolbar__btn" title="Back to inputs" aria-label="Back to inputs" hidden>Back</button>
        <button type="button" id="chart-inputs-confirm-run" class="chart-toolbar__btn" title="Confirm these values and run" aria-label="Confirm these values and run" hidden>${axisIconLabel('apply', 'Apply and run', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      </footer>
    </dialog>
    <div id="chart-strategy" class="chart-panel chart-bottom" hidden>
      <div id="chart-bottom-tablist" class="chart-bottom__tablist" role="tablist" aria-label="Chart details">
        <button type="button" id="chart-tab-strategy" class="chart-bottom__tab" role="tab" aria-selected="true" tabindex="0">Strategy</button>
        <button type="button" id="chart-tab-logs" class="chart-bottom__tab" role="tab" aria-selected="false" tabindex="-1">Logs<span id="chart-logs-badge" class="chart-bottom__badge" aria-hidden="true" hidden>0</span></button>
        <button type="button" id="chart-tab-glyphs" class="chart-bottom__tab" role="tab" aria-selected="false" tabindex="-1">Glyphs</button>
      </div>
      <section id="chart-panel-strategy" class="chart-bottom__panel chart-bottom__panel--strategy" role="tabpanel" aria-labelledby="chart-tab-strategy">
        <header class="chart-strategy__head">
          <p class="chart-strategy__name">Strategy</p>
          <p id="chart-strategy-stats" class="chart-panel__stats chart-strategy__net" aria-live="polite">—</p>
          <button type="button" id="chart-strategy-csv" class="chart-toolbar__btn" title="Export CSV" aria-label="Export CSV">${axisIconLabel('csv', 'CSV', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        </header>
        <p id="chart-strategy-hint" class="chart-strategy__hint">Click a trade to inspect that bar (chart cursor + Variables)</p>
        <div id="chart-strategy-equity" class="chart-strategy__equity" hidden></div>
        <div id="chart-strategy-metrics" class="chart-strategy__metrics"></div>
        <div id="chart-strategy-trips" class="chart-strategy__trips" hidden></div>
        <div class="chart-strategy__filters" role="group" aria-label="Trade filter">
          <button type="button" class="chart-strategy__chip is-active" data-strategy-filter="all" aria-pressed="true">All</button>
          <button type="button" class="chart-strategy__chip" data-strategy-filter="entries" aria-pressed="false">Entries</button>
          <button type="button" class="chart-strategy__chip" data-strategy-filter="exits" aria-pressed="false">Exits</button>
        </div>
        <div id="chart-strategy-table" class="chart-panel__table chart-strategy__table"></div>
      </section>
      <section id="chart-panel-logs" class="chart-bottom__panel chart-bottom__panel--logs" role="tabpanel" aria-labelledby="chart-tab-logs" hidden>
        <div class="chart-logs__bar">
          <p id="chart-logs-summary" class="chart-logs__summary" aria-live="polite">No log lines</p>
          <button type="button" id="chart-logs-clear" class="chart-toolbar__btn chart-logs__clear" title="Clear log lines" aria-label="Clear log lines" disabled>Clear</button>
        </div>
        <ol id="chart-logs-list" class="chart-logs__list" aria-label="Run log lines"></ol>
        <p id="chart-logs-empty" class="chart-logs__empty">No log output yet — run a script that calls log.info / log.warning / log.error.</p>
      </section>
      <section id="chart-panel-glyphs" class="chart-bottom__panel chart-bottom__panel--glyphs" role="tabpanel" aria-labelledby="chart-tab-glyphs" hidden>
        <div class="chart-glyphs__controls">
          <input type="search" id="chart-glyphs-search" class="chart-glyphs__search" placeholder="Search glyphs (name, hex, char)" aria-label="Search glyphs" autocomplete="off" spellcheck="false" />
          <div id="chart-glyphs-cats" class="chart-glyphs__cats" role="group" aria-label="Glyph category"></div>
        </div>
        <div id="chart-glyphs-grid" class="chart-glyphs__grid" aria-label="Glyph reference, activate to copy"></div>
        <p id="chart-glyphs-empty" class="chart-glyphs__empty" hidden>No glyphs match. Try a different search or category.</p>
        <div class="chart-glyphs__colors">
          <p class="chart-glyphs__colors-title">Pine colors <span class="chart-glyphs__colors-hint">click a swatch to copy the constant</span></p>
          <div id="chart-colors-grid" class="chart-colors__grid" aria-label="Pine named colors"></div>
        </div>
        <p id="chart-glyphs-status" class="chart-glyphs__status" role="status" aria-live="polite"></p>
      </section>
    </div>
  </div>
  <script src="${safeScript}"></script>
</body>
</html>
`;
}

/**
 * True when HTML carries an inline script vector: a `<script>` tag without
 * `src=`, an event-handler attribute (`on*=`), or a `javascript:` URL.
 * `src=`-only script tags are allowed.
 */
export function htmlHasInlineScript(html: string): boolean {
  const re = /<script\b([^>]*)>/gi;
  let match: RegExpExecArray | null = re.exec(html);
  while (match) {
    const attrs = match[1] ?? '';
    if (!/\bsrc\s*=/i.test(attrs)) return true;
    match = re.exec(html);
  }
  // Event-handler attributes and javascript: URLs — CSP already blocks these
  // (`script-src` has no `'unsafe-inline'`), but flag them as a backstop.
  if (/\son\w+\s*=/i.test(html)) return true;
  if (/javascript:/i.test(html)) return true;
  return false;
}
