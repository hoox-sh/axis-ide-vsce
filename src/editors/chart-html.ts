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
      <!-- Drawing tools: one trigger, opens a popover menu of the eight drawing tools plus Measure.
           Menu pattern per modern-web-guidance guide id "menu": popover=auto + command
           invoker, focusgroup (with role fallback in JS), aria-expanded/aria-controls on
           the trigger, menuitemradio items (one tool active at a time). -->
      <button type="button" id="tool-drawing-menu" class="chart-toolbar__btn chart-drawing-menu__trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="chart-drawing-tools" title="Drawing tools" aria-label="Drawing tools" commandfor="chart-drawing-tools" command="toggle-popover">${axisIconLabel('trendline', 'Draw', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <div id="chart-drawing-tools" class="chart-drawing-menu" popover="auto">
        <div class="chart-drawing-menu__menu" role="menu" focusgroup="menu nomemory" aria-labelledby="tool-drawing-menu">
          <div role="group" aria-label="Drawing tool">
            <button type="button" id="tool-trendline" class="chart-drawing-menu__item" data-tool="trendline" role="menuitemradio" aria-checked="false" title="Trendline (two clicks)" aria-label="Trendline">${axisIconLabel('trendline', 'Trendline', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-ray" class="chart-drawing-menu__item" data-tool="ray" role="menuitemradio" aria-checked="false" title="Ray (two clicks, extends past second point)" aria-label="Ray">${axisIconLabel('ray', 'Ray', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-rect" class="chart-drawing-menu__item" data-tool="rect" role="menuitemradio" aria-checked="false" title="Rectangle (two clicks)" aria-label="Rectangle">${axisIconLabel('rect', 'Rect', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-hline" class="chart-drawing-menu__item" data-tool="hline" role="menuitemradio" aria-checked="false" title="Horizontal line (one click)" aria-label="Horizontal line">${axisIconLabel('hline', 'H-Line', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-vline" class="chart-drawing-menu__item" data-tool="vline" role="menuitemradio" aria-checked="false" title="Vertical line (one click)" aria-label="Vertical line">${axisIconLabel('vline', 'V-Line', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-arrow" class="chart-drawing-menu__item" data-tool="arrow" role="menuitemradio" aria-checked="false" title="Arrow (two clicks)" aria-label="Arrow">${axisIconLabel('arrow', 'Arrow', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-ellipse" class="chart-drawing-menu__item" data-tool="ellipse" role="menuitemradio" aria-checked="false" title="Ellipse (two clicks)" aria-label="Ellipse">${axisIconLabel('ellipse', 'Ellipse', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-text" class="chart-drawing-menu__item" data-tool="text" role="menuitemradio" aria-checked="false" title="Text label (one click)" aria-label="Text label">${axisIconLabel('text', 'Text', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-measure" class="chart-drawing-menu__item" data-tool="measure" role="menuitemradio" aria-checked="false" title="Measure (two clicks, non-persistent)" aria-label="Measure">${axisIconLabel('measure', 'Measure', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
          </div>
          <div role="group" aria-label="Drawing style" class="chart-drawing-menu__style">
            <label class="chart-drawing-menu__style-row" for="drawing-color"><span>Color</span><input type="color" id="drawing-color" value="#ce9178" aria-label="Drawing color"></label>
            <label class="chart-drawing-menu__style-row" for="drawing-width"><span>Width</span><select id="drawing-width" aria-label="Drawing width"><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option></select></label>
          </div>
          <div role="group" aria-label="Drawing actions">
            <button type="button" id="tool-delete-drawing" class="chart-drawing-menu__item" data-chrome="delete-drawing" title="Delete the last user drawing" aria-label="Delete last drawing">${axisIconLabel('stop', 'Delete last', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
            <button type="button" id="tool-clear-drawings" class="chart-drawing-menu__item" data-chrome="clear-drawings" title="Clear all user drawings" aria-label="Clear all drawings">${axisIconLabel('clear', 'Clear all', { size: 14, iconClass: 'chart-drawing-menu__icon' })}</button>
          </div>
        </div>
      </div>
      <button type="button" id="tool-layers" class="chart-toolbar__btn" data-chrome="layers" aria-pressed="false" title="Layers" aria-label="Layers">${axisIconLabel('layers', 'Layers', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-data" class="chart-toolbar__btn" data-chrome="data" aria-pressed="false" title="Data window" aria-label="Data window">${axisIconLabel('data', 'Data', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-go-to-date" class="chart-toolbar__btn" data-chrome="go-to-date" aria-pressed="false" title="Go to date (UTC)" aria-label="Go to date">${axisIconLabel('start', 'Go to', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-legend" class="chart-toolbar__btn" data-chrome="legend" aria-pressed="true" title="Legend" aria-label="Legend">${axisIconLabel('legend', 'Legend', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <button type="button" id="tool-live-safe" class="chart-toolbar__btn" data-chrome="live-safe" aria-pressed="false" hidden title="Hide plots when static lookahead grep fired (not a live-safe proof)" aria-label="Live-safe">${axisIconLabel('live-safe', 'Live-safe', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      <div id="chart-hud" class="chart-plugins">
        <span id="chart-plot-count" class="chart-plugins__chip" hidden></span>
        <span id="chart-window-chip" class="chart-plugins__chip" hidden></span>
        <span id="chart-alerts-chip" class="chart-plugins__chip" hidden></span>
        <div id="chart-plugins" class="chart-plugins" hidden></div>
      </div>
      <span id="chart-run-status" class="chart-run-status" role="status" hidden></span>
      <div id="chart-debug" class="chart-debug" role="group" aria-label="Bar step" hidden>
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
      <div id="chart-pane-chrome" class="chart-pane-chrome" role="group" aria-label="Chart panes" hidden>
        <button type="button" id="chart-toggle-volume-pane" class="chart-toolbar__btn" data-chrome="pane-volume" aria-pressed="true" title="Collapse or expand the volume pane" aria-label="Volume pane">Vol</button>
        <button type="button" id="chart-toggle-oscillator-pane" class="chart-toolbar__btn" data-chrome="pane-oscillator" aria-pressed="true" title="Collapse or expand the oscillator pane" aria-label="Oscillator pane">Osc</button>
      </div>
    </div>
    <div id="chart-legend" class="chart-legend">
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
    <div id="chart-go-to-date" class="chart-popover" hidden>
      <p class="chart-popover__title">Go to date (UTC)</p>
      <div class="chart-go-to-date__row">
        <label class="visually-hidden" for="chart-go-to-date-input">Date and time in UTC</label>
        <input id="chart-go-to-date-input" class="chart-go-to-date__input" type="datetime-local" step="60" />
        <button type="button" id="chart-go-to-date-apply" class="chart-toolbar__btn" title="Scroll to the nearest bar" aria-label="Go to date">Go</button>
      </div>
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
      <div id="chart-empty" class="chart-empty" role="status" aria-live="polite" hidden>
        <p class="chart-empty__title">No plots yet</p>
        <p class="chart-empty__hint">Run a script with Ctrl+Enter (Cmd+Enter on macOS) to paint it here.</p>
      </div>
      <div id="chart-loading" class="chart-loading" role="status" aria-live="polite" aria-label="Loading chart">
        <svg class="chart-loading__logo" viewBox="0 0 1505.3611 1330.7858" aria-hidden="true" focusable="false">
          <g transform="matrix(2.2062294,0,0,2.2117592,-1506.9584,-1032.9513)" fill="currentColor">
            <path d="m 1024.04,675.876 c 9.61,8.797 21.53,21.439 30.93,30.842 l 60.92,60.911 64.67,-64.663 119.79,-0.021 65.02,64.909 -65.07,65.008 -119.48,0.035 c -21.7,-21.207 -43.47,-43.36 -64.98,-64.832 l -91.24,91.236 c -5.86,-2.803 -80.868,-79.926 -92.266,-91.298 l -64.893,64.883 -119.277,-0.045 -65.117,-65.099 64.831,-64.765 119.814,-0.031 64.627,64.595 z"/>
            <path d="m 1232.94,467.045 92.02,10e-4 v 91.811 c -26.49,27.819 -56.93,57.065 -84.22,84.402 -24.41,1.422 -66.03,0.153 -92.08,0.169 l -0.01,-92.172 z"/>
            <path d="m 807.882,892.19 91.983,-0.005 -0.021,91.784 c -27.549,28.221 -56.511,56.651 -84.537,84.501 -29.899,0.53 -61.821,0.03 -91.855,0.03 l -0.006,-92.147 c 27.99,-28.21 56.136,-56.265 84.436,-84.163 z"/>
            <path d="m 723.569,467.027 91.556,0.002 c 28.133,26.948 57.059,56.938 84.669,84.614 l 0.052,91.703 -92.108,0.075 -84.298,-84.317 z"/>
            <path d="m 1148.68,892.158 91.71,-0.025 84.61,84.679 -0.01,91.668 c -30.37,0.36 -61.52,0.06 -91.94,0.09 l -84.38,-84.377 z"/>
          </g>
        </svg>
        <span id="chart-loading-label" class="chart-loading__label">Loading chart</span>
      </div>
    </div>
    <dialog id="chart-inputs" class="chart-modal chart-inputs" aria-labelledby="chart-inputs-title" hidden>
      <header class="chart-modal__head">
        <h2 id="chart-inputs-title" class="chart-modal__title">Inputs</h2>
        <button type="button" id="chart-inputs-close" class="chart-modal__close" title="Close inputs" aria-label="Close inputs"><span aria-hidden="true">×</span></button>
      </header>
      <div class="chart-inputs__toolbar" role="toolbar" aria-label="Inputs view options">
        <button type="button" id="chart-inputs-details" class="chart-inputs__viewbtn" aria-pressed="false" title="Show input details: type, default, range, options, group">Info</button>
        <button type="button" id="chart-inputs-groups" class="chart-inputs__viewbtn" aria-pressed="false" title="Show the group gutter overlay">Groups</button>
      </div>
      <div id="chart-inputs-fields" class="chart-inputs__fields"></div>
      <p id="chart-inputs-errors" class="chart-inputs__announcer" aria-live="polite"></p>
      <footer class="chart-modal__foot">
        <button type="button" id="chart-inputs-reset" class="chart-toolbar__btn chart-modal__btn chart-modal__btn--ghost" title="Reset every input to its declared default" aria-label="Reset inputs to defaults">Reset</button>
        <button type="button" id="chart-inputs-dismiss" class="chart-toolbar__btn chart-modal__btn chart-modal__btn--ghost" title="Cancel and close">Cancel</button>
        <button type="button" id="chart-inputs-apply" class="chart-toolbar__btn chart-modal__btn chart-modal__btn--primary" title="Apply these values and run" aria-label="Apply these values and run">${axisIconLabel('apply', 'Apply', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
        <button type="button" id="chart-inputs-confirm-cancel" class="chart-toolbar__btn chart-modal__btn chart-modal__btn--ghost" title="Back to inputs" aria-label="Back to inputs" hidden>Back</button>
        <button type="button" id="chart-inputs-confirm-run" class="chart-toolbar__btn chart-modal__btn chart-modal__btn--primary" title="Confirm these values and run" aria-label="Confirm these values and run" hidden>${axisIconLabel('apply', 'Apply and run', { size: 14, iconClass: 'chart-toolbar__icon' })}</button>
      </footer>
    </dialog>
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
