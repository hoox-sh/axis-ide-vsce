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
 * Host-rendered HTML for the standalone AXIS panes (glyphs, colors, logs,
 * strategy report). Pure string builders — no VS Code imports, no DOM — so
 * they unit-test like any other host module. The VS Code glue lives in
 * `src/views/run-panes.ts`.
 *
 * CSP: logs/strategy are script-free (`script-src 'none'`, `enableScripts:
 * false`); glyphs/colors carry one nonce'd inline script for click-to-copy
 * and the glyph filter. All styles live in the single nonce'd <style> block;
 * no inline style attributes anywhere (the color swatches use generated
 * `.sw-N` rules so `style-src 'nonce-…'` holds without 'unsafe-inline').
 */

import { buildHtmlDoc, escapeHtml, escapeHtmlAttr, nonce as sanitizeNonce } from './html';
import { PINE_COLOR_LIST } from '../pine/colors';
import { PINE_SYMBOL_CATEGORIES, PINE_SYMBOLS } from '../pine/glyphs';
import type { RunLogLine } from '../run/run-logs';
import type { StrategyView } from '../shared/strategy-view';
import {
  buildStrategyReport,
  formatPercent,
  formatPlain,
  formatProfitFactor,
  formatResult,
  formatSigned,
  type StrategyReport,
} from '../shared/strategy-metrics';

/** CSP for the panes. `scripts` toggles `script-src 'nonce-…'` vs `'none'`. */
export function paneCsp(nonce: string, scripts: boolean): string {
  const safe = sanitizeNonce(nonce);
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    scripts ? `script-src 'nonce-${safe}'` : "script-src 'none'",
    `style-src 'nonce-${safe}'`,
    "img-src 'none'",
    "connect-src 'none'",
  ].join('; ');
}

const PANE_CSS = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 8px;
    font-family: var(--vscode-font-family, system-ui, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground, #cccccc);
    background: var(--vscode-sideBar-background, transparent);
    overflow-wrap: break-word;
  }
  .visually-hidden {
    position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
    border: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
  :is(a, button, input):focus-visible {
    outline: 2px solid var(--vscode-focusBorder, #007acc);
    outline-offset: 2px;
  }
  .btn {
    display: inline-flex; align-items: center; gap: 4px;
    min-height: 24px; padding: 2px 10px;
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 2px;
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.18));
    color: var(--vscode-button-secondaryForeground, inherit);
    font: inherit; font-size: 11px; text-decoration: none; cursor: pointer;
  }
  .btn:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,0.32)); }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .summary { margin: 0; font-size: 11px; color: var(--vscode-descriptionForeground, #9aa3b2); }
  .empty { margin: 12px 4px; color: var(--vscode-descriptionForeground, #9aa3b2); font-size: 12px; }
  .status { min-height: 1.2em; margin: 6px 2px 0; font-size: 11px; color: var(--vscode-descriptionForeground, #9aa3b2); }
  /* strategy */
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .title { font-size: 12px; font-weight: 600; margin: 0; }
  .net { font-family: var(--vscode-editor-font-family, monospace); font-size: 13px; margin: 2px 0 0; }
  .net.is-up { color: var(--vscode-charts-green, #89d185); }
  .net.is-down { color: var(--vscode-charts-red, #f48771); }
  .hint { margin: 2px 0 8px; font-size: 10px; color: var(--vscode-descriptionForeground, #9aa3b2); }
  .equity { display: block; width: 100%; height: 36px; margin: 2px 0 6px; color: var(--vscode-charts-blue, #4ea6ff); }
  .metrics { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; margin-bottom: 8px; }
  .metric { border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.3)); border-radius: 3px; padding: 4px 6px; min-width: 0; }
  .metric-label { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--vscode-descriptionForeground, #9aa3b2); }
  .metric-value { display: block; font-family: var(--vscode-editor-font-family, monospace); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .metric-value.is-up { color: var(--vscode-charts-green, #89d185); }
  .metric-value.is-down { color: var(--vscode-charts-red, #f48771); }
  .trips { margin: 0 0 6px; font-size: 11px; color: var(--vscode-descriptionForeground, #9aa3b2); }
  table.trades { width: 100%; border-collapse: collapse; font-size: 11px; }
  .trades caption { text-align: left; font-size: 10px; color: var(--vscode-descriptionForeground, #9aa3b2); padding-bottom: 2px; }
  .trades th, .trades td { text-align: left; padding: 2px 6px 2px 0; border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.18)); }
  .trades th { color: var(--vscode-descriptionForeground, #9aa3b2); font-weight: 500; }
  .trades .num { text-align: right; font-family: var(--vscode-editor-font-family, monospace); }
  .trades a { color: var(--vscode-textLink-foreground, #3794ff); }
  /* logs */
  ol.lines { list-style: none; margin: 0; padding: 0; }
  .line { display: flex; gap: 6px; align-items: baseline; padding: 2px 4px; border-radius: 2px; font-size: 11px; }
  .line:nth-child(odd) { background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.08)); }
  .level { flex: 0 0 auto; font-family: var(--vscode-editor-font-family, monospace); font-size: 9px; text-transform: uppercase; padding: 1px 4px; border-radius: 2px; border: 1px solid currentColor; }
  .line--error .level { color: var(--vscode-errorForeground, #f48771); }
  .line--warn .level { color: var(--vscode-editorWarning-foreground, #cca700); }
  .line--info .level { color: var(--vscode-descriptionForeground, #9aa3b2); }
  .msg { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
  .meta { flex: 0 0 auto; color: var(--vscode-descriptionForeground, #9aa3b2); font-size: 10px; font-family: var(--vscode-editor-font-family, monospace); }
  /* glyphs + colors */
  .search {
    width: 100%; min-height: 26px; margin: 0 0 6px; padding: 2px 8px;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4));
    border-radius: 2px; font: inherit;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .chip {
    min-height: 24px; padding: 1px 10px; border-radius: 999px; cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
    background: transparent; color: inherit; font: inherit; font-size: 11px;
  }
  .chip.is-active {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #fff);
    border-color: transparent;
  }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 4px; }
  .cell {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-height: 48px; padding: 4px 2px; cursor: pointer;
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.12));
    color: inherit; border: 1px solid transparent; border-radius: 3px; font: inherit;
  }
  .cell:hover { border-color: var(--vscode-focusBorder, #007acc); }
  .cell-char { font-size: 16px; line-height: 1.2; }
  .cell-hex { font-size: 8px; color: var(--vscode-descriptionForeground, #9aa3b2); font-family: var(--vscode-editor-font-family, monospace); }
  .colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); gap: 4px; }
  .swatch {
    display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 6px; cursor: pointer;
    background: transparent; border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.3));
    border-radius: 3px; color: inherit; font: inherit; font-size: 11px; text-align: left;
  }
  .swatch:hover { border-color: var(--vscode-focusBorder, #007acc); }
  .swatch-chip { flex: 0 0 auto; width: 18px; height: 18px; border-radius: 3px; border: 1px solid rgba(128,128,128,0.4); }
  @media (forced-colors: active) {
    /* The swatch IS the information; let it keep its authored color. */
    .swatch-chip { forced-color-adjust: none; }
  }
  .swatch-name { font-family: var(--vscode-editor-font-family, monospace); overflow: hidden; text-overflow: ellipsis; }
`;

function toneClass(value: number | null, kind: 'signed' | 'drawdown'): string {
  if (value === null || !Number.isFinite(value)) return '';
  if (kind === 'drawdown') return value > 0 ? 'is-down' : '';
  if (value > 0) return 'is-up';
  if (value < 0) return 'is-down';
  return '';
}

function formatNet(report: StrategyReport): string {
  if (report.netProfit === null) return '—';
  if (report.netProfitSource === 'trades') {
    return formatResult(report.netProfit, report.resultUnit, true);
  }
  return formatSigned(report.netProfit);
}

function netTitle(source: StrategyReport['netProfitSource']): string {
  if (source === 'stats') return 'Reported net profit';
  if (source === 'trades') return 'Sum of closed trades';
  if (source === 'equity') return 'Last equity minus first';
  return 'No net profit in the run';
}

function metricCard(label: string, value: string, tone: string, title: string): string {
  const toneClassName = tone ? ` metric-value ${tone}` : ' metric-value';
  return `<div class="metric"><span class="metric-label" title="${escapeHtmlAttr(label)}">${escapeHtml(label)}</span><span class="${toneClassName.trim()}" title="${escapeHtmlAttr(title)}">${escapeHtml(value)}</span></div>`;
}

function metricCardsHtml(report: StrategyReport): string {
  const unitNote = report.resultUnit === 'points' ? ' Price points, no quantity.' : '';
  const cards: string[] = [
    metricCard('Net profit', formatNet(report), toneClass(report.netProfit, 'signed'), netTitle(report.netProfitSource)),
    metricCard(
      'Closed trades',
      report.closedTrades === null ? '—' : formatPlain(report.closedTrades),
      '',
      report.closedTrades === null ? 'Round trips not paired' : 'Closed round trips',
    ),
    metricCard('Win rate', formatPercent(report.winRate), '', report.winRate === null ? 'Needs priced round trips' : 'Winning closes / closed trades'),
    metricCard(
      'Profit factor',
      formatProfitFactor(report.profitFactor),
      '',
      report.profitFactor === null ? 'Needs wins and losses' : !Number.isFinite(report.profitFactor) ? 'No losing trades' : 'Gross profit / gross loss',
    ),
    metricCard(
      'Average trade',
      formatResult(report.averageTrade, report.resultUnit, true),
      toneClass(report.averageTrade, 'signed'),
      report.averageTrade === null ? 'Needs same-unit round trips' : `Mean closed result.${unitNote}`,
    ),
    metricCard(
      'Max drawdown',
      report.maxDrawdown === null ? '—' : formatPlain(report.maxDrawdown),
      toneClass(report.maxDrawdown, 'drawdown'),
      report.maxDrawdown === null
        ? 'Needs an equity curve or priced round trips'
        : report.maxDrawdownSource === 'realized'
          ? 'Peak to trough of realized round-trip P&L (engine emits no equity curve)'
          : 'Peak to trough on equity',
    ),
    metricCard(
      'Gross profit',
      formatResult(report.grossProfit, report.resultUnit, true),
      toneClass(report.grossProfit, 'signed'),
      report.grossProfit === null ? 'Needs same-unit round trips' : `Sum of winning closes.${unitNote}`,
    ),
    metricCard(
      'Gross loss',
      formatResult(report.grossLoss, report.resultUnit, true),
      toneClass(report.grossLoss, 'signed'),
      report.grossLoss === null ? 'Needs same-unit round trips' : `Sum of losing closes.${unitNote}`,
    ),
  ];
  return cards.join('');
}

function formatPaneTime(time: number | undefined): string {
  if (typeof time !== 'number' || !Number.isFinite(time)) return '—';
  const ms = time > 1e11 ? time : time * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Inline sparkline for the equity curve. Pure decoration — labelled via role="img". */
function equitySvg(spark: readonly (number | null)[]): string | null {
  const pts = spark.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (pts.length < 2) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const W = 120;
  const H = 32;
  const step = W / (pts.length - 1);
  const coords = pts
    .map((v, i) => `${(i * step).toFixed(1)},${(H - ((v - min) / span) * (H - 2) - 1).toFixed(1)}`)
    .join(' ');
  const trend = pts[pts.length - 1]! > pts[0]! ? 'up' : pts[pts.length - 1]! < pts[0]! ? 'down' : 'flat';
  return `<svg class="equity" viewBox="0 0 ${W} ${H}" role="img" aria-label="Equity curve, trending ${trend}" preserveAspectRatio="none"><polyline points="${coords}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

const TRADE_COLUMNS: ReadonlyArray<{ label: string; className?: string }> = [
  { label: 'Id' },
  { label: 'Kind' },
  { label: 'Side' },
  { label: 'Qty', className: 'num' },
  { label: 'Price', className: 'num' },
  { label: 'Time', className: 'num' },
  { label: 'Comment' },
];

function sideMark(direction: string | undefined): string {
  const d = (direction ?? '').toLowerCase();
  if (d === 'long' || d === 'buy') return '<span title="Long">▲</span>';
  if (d === 'short' || d === 'sell') return '<span title="Short">▼</span>';
  return `<span title="${escapeHtmlAttr(direction ?? 'flat')}">·</span>`;
}

function tradeRow(trade: StrategyView['trades'][number]): string {
  const barIndex =
    typeof trade.barIndex === 'number' && Number.isFinite(trade.barIndex)
      ? Math.trunc(trade.barIndex)
      : undefined;
  const id = escapeHtml(trade.id);
  const idCell =
    barIndex !== undefined
      ? `<a href="command:axis.inspectTrade?[${barIndex}]" title="Inspect bar ${barIndex} in the chart">${id}</a>`
      : id;
  const qty = typeof trade.qty === 'number' && Number.isFinite(trade.qty) ? escapeHtml(formatPlain(trade.qty)) : '—';
  const price =
    typeof trade.price === 'number' && Number.isFinite(trade.price) ? escapeHtml(formatPlain(trade.price)) : '—';
  const comment = trade.comment ? escapeHtml(trade.comment) : '';
  return `<tr><td>${idCell}</td><td>${escapeHtml(trade.kind)}</td><td>${sideMark(trade.direction)}</td><td class="num">${qty}</td><td class="num">${price}</td><td class="num">${escapeHtml(formatPaneTime(trade.time))}</td><td>${comment}</td></tr>`;
}

function tradesTable(strategy: StrategyView): string {
  if (strategy.trades.length === 0) {
    return '<p class="empty">No trades in the last run.</p>';
  }
  const head = TRADE_COLUMNS.map((c) => `<th scope="col"${c.className ? ` class="${c.className}"` : ''}>${c.label}</th>`).join('');
  const rows = strategy.trades.map(tradeRow).join('');
  return `<table class="trades"><caption>Trades — activate a trade id to inspect that bar in the chart</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** Strategy report pane. `undefined` strategy renders the empty state. */
export function renderStrategyPaneHtml(strategy: StrategyView | undefined, nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  let body: string;
  if (!strategy) {
    body =
      '<main><h1 class="title">Strategy</h1>' +
      '<p class="empty">No strategy in the last run. Run a script that calls <code>strategy.entry</code> / <code>strategy.exit</code> and the report appears here.</p>' +
      '</main>';
  } else {
    const report = buildStrategyReport({
      trades: strategy.trades,
      equity: strategy.equity,
      stats: strategy.stats,
    });
    const netTone = toneClass(report.netProfit, 'signed');
    const equity = report.spark ? equitySvg(report.spark) : null;
    const trips =
      report.ambiguous
        ? '<p class="trips">Round trips could not be paired (ambiguous exits).</p>'
        : `<p class="trips">${report.closedTrades ?? 0} closed round trip${(report.closedTrades ?? 0) === 1 ? '' : 's'}</p>`;
    body = `<main>
<div class="head"><h1 class="title">Strategy</h1><a class="btn" href="command:axis.strategy.copyCsv" title="Copy all trades as CSV">Copy CSV</a></div>
<p class="net${netTone ? ` ${netTone}` : ''}" title="${escapeHtmlAttr(netTitle(report.netProfitSource))}">${escapeHtml(formatNet(report))}</p>
<p class="hint">Activate a trade id to inspect that bar in the chart (Variables).</p>
${equity ?? ''}
<div class="metrics">${metricCardsHtml(report)}</div>
${trips}
${tradesTable(strategy)}
</main>`;
  }
  return buildHtmlDoc({
    title: 'AXIS Strategy',
    csp: paneCsp(safeNonce, false),
    nonce: safeNonce,
    css: PANE_CSS,
    body,
  });
}

function formatLogTime(time: number | undefined): string {
  if (typeof time !== 'number' || !Number.isFinite(time)) return '';
  const ms = time > 1e11 ? time : time * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Logs pane. Script-free; the Clear button is a command link when lines exist. */
export function renderLogsPaneHtml(logs: readonly RunLogLine[], nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  const count = logs.length;
  const summary = count === 0 ? 'No log lines' : `${count} log line${count === 1 ? '' : 's'}`;
  const clear =
    count > 0 ? '<a class="btn" href="command:axis.logs.clear" title="Clear the log panel">Clear</a>' : '';
  let list: string;
  if (count === 0) {
    list = '<p class="empty">No log output yet — run a script that calls log.info / log.warning / log.error.</p>';
  } else {
    const rows = logs
      .map((line) => {
        const level = line.level === 'error' ? 'error' : line.level === 'warn' ? 'warn' : 'info';
        const meta: string[] = [];
        if (typeof line.bar === 'number' && Number.isFinite(line.bar)) meta.push(`bar ${Math.trunc(line.bar)}`);
        const t = formatLogTime(line.time);
        if (t) meta.push(t);
        const metaHtml = meta.length > 0 ? `<span class="meta">${escapeHtml(meta.join(' · '))}</span>` : '';
        return `<li class="line line--${level}"><span class="level">${level}</span><span class="msg">${escapeHtml(line.message)}</span>${metaHtml}</li>`;
      })
      .join('');
    list = `<ol class="lines" aria-label="Run log lines">${rows}</ol>`;
  }
  const body = `<main><div class="bar"><p class="summary" role="status">${escapeHtml(summary)}</p>${clear}</div>${list}</main>`;
  return buildHtmlDoc({
    title: 'AXIS Logs',
    csp: paneCsp(safeNonce, false),
    nonce: safeNonce,
    css: PANE_CSS,
    body,
  });
}

const COPY_SCRIPT = `(function () {
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return Promise.resolve(ok);
  }
  var status = document.getElementById('pane-status');
  function flash(text) { if (status) status.textContent = text; }
  document.addEventListener('click', function (event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-copy]') : null;
    if (!btn) return;
    var value = btn.getAttribute('data-copy') || '';
    var label = btn.getAttribute('data-label') || value;
    copy(value).then(function (ok) { flash(ok ? 'Copied ' + label : 'Copy failed'); });
  });
})();`;

const GLYPH_FILTER_SCRIPT = `(function () {
  var q = document.getElementById('glyph-q');
  var grid = document.getElementById('glyph-grid');
  var empty = document.getElementById('glyph-empty');
  if (!q || !grid) return;
  var cats = Array.prototype.slice.call(document.querySelectorAll('[data-cat]'));
  var cells = Array.prototype.slice.call(grid.querySelectorAll('.cell'));
  var cat = 'all';
  function apply() {
    var needle = (q.value || '').trim().toLowerCase();
    var shown = 0;
    for (var i = 0; i < cells.length; i++) {
      var el = cells[i];
      var hay = el.getAttribute('data-search') || '';
      var okCat = cat === 'all' || el.getAttribute('data-cell-cat') === cat;
      var ok = okCat && (!needle || hay.indexOf(needle) !== -1);
      el.hidden = !ok;
      if (ok) shown += 1;
    }
    if (empty) empty.hidden = shown !== 0;
  }
  for (var i = 0; i < cats.length; i++) {
    cats[i].addEventListener('click', function () {
      cat = this.getAttribute('data-cat') || 'all';
      for (var j = 0; j < cats.length; j++) {
        var on = cats[j] === this;
        cats[j].classList.toggle('is-active', on);
        cats[j].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      apply();
    });
  }
  q.addEventListener('input', apply);
})();`;

/** Glyphs reference pane. One nonce'd script: search filter + click-to-copy. */
export function renderGlyphsPaneHtml(nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  const chips = [
    `<button type="button" class="chip is-active" data-cat="all" aria-pressed="true">All</button>`,
    ...PINE_SYMBOL_CATEGORIES.map(
      (c) =>
        `<button type="button" class="chip" data-cat="${escapeHtmlAttr(c.id)}" aria-pressed="false" title="${escapeHtmlAttr(c.hint)}">${escapeHtml(c.label)}</button>`,
    ),
  ].join('');
  const cells = PINE_SYMBOLS.map((sym) => {
    const label = sym.hex ? `${sym.name} (${sym.hex})` : sym.name;
    const search = [sym.name, sym.id, sym.hex ?? '', sym.char, sym.notes ?? '']
      .join(' ')
      .toLowerCase();
    return `<button type="button" class="cell" data-cell-cat="${escapeHtmlAttr(sym.category)}" data-search="${escapeHtmlAttr(search)}" data-copy="${escapeHtmlAttr(sym.char)}" data-label="${escapeHtmlAttr(`${sym.char} ${label}`)}" aria-label="Copy ${escapeHtmlAttr(label)}" title="Copy ${escapeHtmlAttr(label)}"><span class="cell-char">${escapeHtml(sym.char)}</span><span class="cell-hex">${escapeHtml(sym.hex ?? '')}</span></button>`;
  }).join('');
  const body = `<main>
<label class="visually-hidden" for="glyph-q">Search glyphs</label>
<input type="search" id="glyph-q" class="search" placeholder="Search glyphs (name, hex, char)" autocomplete="off" spellcheck="false">
<div class="chips" role="group" aria-label="Glyph category">${chips}</div>
<div class="grid" id="glyph-grid" role="group" aria-label="Pine glyph reference — activate to copy">${cells}</div>
<p class="empty" id="glyph-empty" hidden>No glyphs match. Try a different search or category.</p>
<p class="status" id="pane-status" role="status"></p>
<script nonce="${safeNonce}">${GLYPH_FILTER_SCRIPT}\n${COPY_SCRIPT}</script>
</main>`;
  return buildHtmlDoc({
    title: 'AXIS Glyphs',
    csp: paneCsp(safeNonce, true),
    nonce: safeNonce,
    css: PANE_CSS,
    body,
  });
}

/** Colors reference pane. One nonce'd script for click-to-copy. */
export function renderColorsPaneHtml(nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  const swatchCss = PINE_COLOR_LIST.map((entry, i) => {
    const hex = /^#[0-9a-fA-F]{6}$/.test(entry.hex) ? entry.hex : '#000000';
    return `.sw-${i} { background: ${hex}; }`;
  }).join('\n');
  const cells = PINE_COLOR_LIST.map(
    (entry, i) =>
      `<button type="button" class="swatch" data-copy="color.${escapeHtmlAttr(entry.name)}" data-label="color.${escapeHtmlAttr(entry.name)}" aria-label="Copy color.${escapeHtmlAttr(entry.name)}" title="Copy color.${escapeHtmlAttr(entry.name)}"><span class="swatch-chip sw-${i}" aria-hidden="true"></span><span class="swatch-name">color.${escapeHtml(entry.name)}</span></button>`,
  ).join('');
  const body = `<main>
<p class="summary">Pine named colors — activate to copy the constant.</p>
<div class="colors" role="group" aria-label="Pine named colors">${cells}</div>
<p class="status" id="pane-status" role="status"></p>
<script nonce="${safeNonce}">${COPY_SCRIPT}</script>
</main>`;
  return buildHtmlDoc({
    title: 'AXIS Colors',
    csp: paneCsp(safeNonce, true),
    nonce: safeNonce,
    css: `${PANE_CSS}\n${swatchCss}\n`,
    body,
  });
}
