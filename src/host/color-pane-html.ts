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
 * Colors pane markup: script chips, working-color editor, format rows,
 * and the named-constant grid. No VS Code imports. Script-derived strings
 * are escaped. Swatch colors are nonce'd stylesheet rules, never inline
 * style attributes.
 */

import {
  PINE_COLOR_LIST,
  PINE_NAMED_COLORS,
  clampByte,
  toHex6,
  transpToAlpha,
} from '../pine/colors';
import {
  colorFormats,
  formatReplacement,
  scanPineColors,
  styleFromColorKind,
  uniqueColorChips,
  type ColorFormats,
  type ColorOutStyle,
  type PineColorHit,
  type UniqueColorChip,
} from '../pine/color-scan';
import { escapeHtml, escapeHtmlAttr, nonce as sanitizeNonce } from './html';
import { colorToolsScript } from './color-pane-script';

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

export const COLORS_PANE_CSS = `
  [hidden] { display: none !important; }
  .pane-title { font-size: 13px; font-weight: 600; margin: 0 0 4px; }
  .tools {
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
    margin-block-start: 8px;
    padding-block-start: 8px;
    border-block-start: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
  }
  .tools h2 { font-size: 12px; font-weight: 600; margin: 0 0 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 4px;
    max-inline-size: 100%; min-block-size: 24px; padding: 2px 6px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.45));
    border-radius: 3px; background: transparent; color: inherit;
    font: inherit; font-size: 11px; cursor: pointer; text-align: start;
  }
  .chip[aria-selected="true"] {
    border-color: var(--vscode-focusBorder, #007acc);
    outline: 1px solid var(--vscode-focusBorder, #007acc);
  }
  .chip-swatch, .draft-swatch {
    inline-size: 14px; block-size: 14px; flex: none;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.55));
    border-radius: 2px;
  }
  .draft-swatch { inline-size: 28px; block-size: 28px; }
  .chip-label, .chip-count, .preview, .format-row code, #color-value, #color-transp-num {
    font-family: var(--vscode-editor-font-family, ui-monospace, monospace);
  }
  .chip-count { color: var(--vscode-descriptionForeground, #9aa3b2); }
  .picker-row { display: flex; align-items: flex-end; gap: 8px; }
  input[type="color"] {
    inline-size: 40px; block-size: 32px; padding: 0; cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.55));
    background: transparent;
  }
  .stack { display: flex; flex-direction: column; align-items: stretch; gap: 2px; flex: 1; min-inline-size: 0; }
  .stack > label, #color-write legend, .hint {
    font-size: 11px; color: var(--vscode-descriptionForeground, #9aa3b2);
  }
  #color-value {
    width: 100%; min-block-size: 24px; padding: 2px 6px;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.45));
    border-radius: 2px; font: inherit; font-size: 12px;
  }
  #color-value[aria-invalid="true"] {
    border-color: var(--vscode-inputValidation-errorBorder, #f14c4c);
  }
  .field-error {
    min-block-size: 1.2em; margin: 0; font-size: 11px;
    color: var(--vscode-errorForeground, #f14c4c);
  }
  .transp-row { display: flex; align-items: center; gap: 8px; }
  input[type="range"] {
    flex: 1; margin: 0;
    accent-color: var(--vscode-focusBorder, #007acc);
  }
  #color-transp-num {
    inline-size: 4.5rem; min-block-size: 24px; padding: 2px 4px; text-align: center;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.45));
    border-radius: 2px; font: inherit; font-size: 12px;
  }
  #color-write { border: 0; margin: 8px 0 0; padding: 0; }
  .write-as { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .choice { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; }
  .actions { display: flex; flex-wrap: wrap; gap: 4px; margin-block-start: 6px; }
  .btn-primary {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #ffffff);
    border-color: transparent;
  }
  .preview {
    margin: 6px 0 0; font-size: 11px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .format-row {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px;
    width: 100%; min-block-size: 24px; margin: 0 0 4px; padding: 3px 6px;
    text-align: start; cursor: pointer;
    background: transparent; color: inherit; font: inherit; font-size: 11px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
    border-radius: 3px;
  }
  .format-row .format-name { color: var(--vscode-descriptionForeground, #9aa3b2); }
  .format-row code { font-size: 11px; }
  .named-colors { margin-block-start: 12px; }
  .named-colors summary { cursor: pointer; }
  .swatch-chip, .chip-swatch, .draft-swatch { forced-color-adjust: none; }
`;

const FORMAT_ROWS: { id: string; label: string; pick: (f: ColorFormats) => string | null }[] = [
  { id: 'hex6', label: 'Hex', pick: (f) => f.hex6 },
  { id: 'hex8', label: 'Hex + α', pick: (f) => f.hex8 },
  { id: 'css', label: 'CSS', pick: (f) => f.cssRgba },
  { id: 'pineRgb', label: 'color.rgb', pick: (f) => f.pineRgb },
  { id: 'pineRgbT', label: 'color.rgb + t', pick: (f) => f.pineRgbTransp },
  { id: 'pineNew', label: 'color.new', pick: (f) => f.pineNew },
  { id: 'named', label: 'Named', pick: (f) => f.named },
];

function swatchBackground(r: number, g: number, b: number, transp: number): string {
  const alpha = Math.round((transpToAlpha(transp) / 255) * 1000) / 1000;
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${alpha})`;
}

/** One script chip. Exported so tests can prove script text is escaped. */
export function renderColorChipButton(chip: UniqueColorChip, index: number, selected: boolean): string {
  const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
  const count = Number.isFinite(chip.count) ? Math.max(0, Math.trunc(chip.count)) : 0;
  const line = Number.isFinite(chip.first?.line) ? Math.trunc(chip.first.line) : 0;
  const title = `${chip.label} ×${count} · L${line} — double-click to jump`;
  const countHtml = count > 1 ? `<span class="chip-count">×${count}</span>` : '';
  return `<button type="button" class="chip" role="option" data-action="select" data-key="${escapeHtmlAttr(chip.key)}" data-chip-index="${safeIndex}" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" title="${escapeHtmlAttr(title)}"><span class="chip-swatch csw-${safeIndex}" aria-hidden="true"></span><span class="chip-label">${escapeHtml(chip.shortLabel)}</span>${countHtml}</button>`;
}

function formatButton(id: string, label: string, value: string | null): string {
  const hidden = value ? '' : ' hidden';
  const copy = value
    ? ` data-copy="${escapeHtmlAttr(value)}" data-label="${escapeHtmlAttr(label)}"`
    : '';
  return `<button type="button" class="format-row" data-format="${escapeHtmlAttr(id)}" data-label-name="${escapeHtmlAttr(label)}"${copy}${hidden}><span class="format-name">${escapeHtml(label)}</span><code>${value ? escapeHtml(value) : ''}</code></button>`;
}

function radio(id: string, value: ColorOutStyle, label: string, checked: boolean, disabled: boolean): string {
  const dis = disabled ? ' disabled' : '';
  const on = checked ? ' checked' : '';
  const title = disabled ? ' title="No exact Pine named color for this RGB"' : '';
  return `<span class="choice"><input type="radio" id="${id}" name="write-as" value="${value}"${on}${dis}${title}><label for="${id}">${escapeHtml(label)}</label></span>`;
}

type Seed = {
  r: number;
  g: number;
  b: number;
  transp: number;
  text: string;
  style: ColorOutStyle;
  hit: PineColorHit | null;
  count: number;
};

function seedFor(chips: readonly UniqueColorChip[]): Seed {
  const chip = chips[0];
  if (!chip) {
    return { r: 0, g: 0, b: 0, transp: 0, text: '', style: 'hex', hit: null, count: 0 };
  }
  let style = styleFromColorKind(chip.first.kind);
  const formats = colorFormats({
    r: chip.r,
    g: chip.g,
    b: chip.b,
    a: transpToAlpha(chip.transp),
  });
  if (style === 'named' && !formats.named) style = 'hex';
  return {
    r: chip.r,
    g: chip.g,
    b: chip.b,
    transp: chip.transp,
    text: toHex6({ r: chip.r, g: chip.g, b: chip.b }),
    style,
    hit: chip.first,
    count: chip.count,
  };
}

/** Head CSS plus body for the Colors pane. `source` empty means no script scan. */
export function buildColorsPane(nonce: string, source = '', uri = ''): { css: string; body: string } {
  const safeNonce = sanitizeNonce(nonce);
  const hits = source ? scanPineColors(source) : [];
  const chips = uniqueColorChips(hits);
  const seed = seedFor(chips);
  const formats = colorFormats({
    r: seed.r,
    g: seed.g,
    b: seed.b,
    a: transpToAlpha(seed.transp),
  });
  const replacement = formatReplacement(seed.r, seed.g, seed.b, seed.transp, seed.style);
  const pickerValue = toHex6({ r: seed.r, g: seed.g, b: seed.b }).toLowerCase();

  const namedSwatchCss = PINE_COLOR_LIST.map((entry, i) => {
    const hex = /^#[0-9a-fA-F]{6}$/.test(entry.hex) ? entry.hex : '#000000';
    return `.sw-${i} { background: ${hex}; }`;
  }).join('\n');
  const chipRules = chips
    .map((chip, i) => `.csw-${i}{background:${swatchBackground(chip.r, chip.g, chip.b, chip.transp)}}`)
    .join('\n');
  const draftRule = `.draft-swatch{background:${swatchBackground(seed.r, seed.g, seed.b, seed.transp)}}`;

  const chipHtml = chips.map((chip, i) => renderColorChipButton(chip, i, i === 0)).join('');
  const hitCount = hits.length;
  const summary = `${chips.length} unique · ${hitCount} hit${hitCount === 1 ? '' : 's'}`;
  const formatsHtml = FORMAT_ROWS.map((row) => formatButton(row.id, row.label, row.pick(formats))).join('');
  const namedCells = PINE_COLOR_LIST.map(
    (entry, i) =>
      `<button type="button" class="swatch" data-copy="color.${escapeHtmlAttr(entry.name)}" data-label="color.${escapeHtmlAttr(entry.name)}" aria-label="Copy color.${escapeHtmlAttr(entry.name)}" title="Copy color.${escapeHtmlAttr(entry.name)}"><span class="swatch-chip sw-${i}" aria-hidden="true"></span><span class="swatch-name">color.${escapeHtml(entry.name)}</span></button>`,
  ).join('');

  const replaceLabel = seed.hit ? `Replace L${seed.hit.line}` : 'Replace';
  const replaceDisabled = seed.hit ? '' : ' disabled';
  const allHidden = seed.count > 1 ? '' : ' hidden';
  const jumpHidden = seed.hit ? '' : ' hidden';
  const jumpLabel = seed.hit ? `Jump L${seed.hit.line}` : 'Jump';
  const chipsHidden = chips.length ? '' : ' hidden';
  const emptyHidden = chips.length ? ' hidden' : '';
  const namedRadioOff = !formats.named;

  const script = colorToolsScript(PINE_NAMED_COLORS, { uri, hits, chips });
  const body = `<main>
<h1 class="pane-title">Colors in script</h1>
<p class="summary" id="color-summary">${escapeHtml(summary)}</p>
<p class="empty" id="color-empty"${emptyHidden}>No colors found — use <code>#RRGGBB</code>, <code>color.red</code>, <code>color.rgb(...)</code>, or <code>color.new(...)</code>.</p>
<div id="color-chips" class="chips" role="listbox" aria-label="Colors in document"${chipsHidden}>${chipHtml}</div>
<div id="color-tools" class="tools">
<section>
<h2>Working color</h2>
<div class="picker-row">
<span class="draft-swatch" aria-hidden="true"></span>
<input type="color" id="color-picker" aria-label="Pick color" value="${pickerValue}">
<div class="stack">
<label for="color-value">Any form</label>
<input type="text" id="color-value" value="${escapeHtmlAttr(seed.text)}" spellcheck="false" autocorrect="off" autocapitalize="none" autocomplete="off" placeholder="#9141AC · color.new(#f00, 50)" aria-describedby="color-value-error">
<p id="color-value-error" class="field-error"></p>
</div>
</div>
<div class="stack">
<label for="color-transp">Transparency <span id="color-transp-readout">t=${seed.transp} · 0 opaque</span></label>
<div class="transp-row">
<input type="range" id="color-transp" min="0" max="100" step="1" value="${seed.transp}" aria-valuetext="t=${seed.transp}, 0 is opaque">
<label for="color-transp-num" class="visually-hidden">Transparency 0–100</label>
<input type="number" id="color-transp-num" min="0" max="100" step="1" inputmode="numeric" value="${seed.transp}">
</div>
</div>
<fieldset id="color-write">
<legend>Write as</legend>
<div class="write-as">
${radio('write-hex', 'hex', 'Hex', seed.style === 'hex', false)}
${radio('write-rgb', 'rgb', 'color.rgb', seed.style === 'rgb', false)}
${radio('write-new', 'new', 'color.new', seed.style === 'new', false)}
${radio('write-named', 'named', 'Named', seed.style === 'named', namedRadioOff)}
</div>
</fieldset>
<p class="preview" id="color-preview" title="${escapeHtmlAttr(replacement)}">${escapeHtml(replacement)}</p>
<div class="actions">
<button type="button" class="btn btn-primary" id="color-replace" data-action="replace"${replaceDisabled}>${escapeHtml(replaceLabel)}</button>
<button type="button" class="btn" id="color-replace-all" data-action="replaceAll"${allHidden}>Replace all ${seed.count}</button>
<button type="button" class="btn" id="color-copy" data-copy="${escapeHtmlAttr(replacement)}" data-label="Pine">Copy</button>
<button type="button" class="btn" id="color-jump" data-action="jump"${jumpHidden}>${escapeHtml(jumpLabel)}</button>
</div>
</section>
<section>
<h2>Formats</h2>
<p class="hint">Click a row to copy. Same color as the editor.</p>
<div id="color-formats">${formatsHtml}</div>
</section>
</div>
<details class="named-colors">
<summary>Named color constants</summary>
<p class="summary">Activate a color to copy the constant.</p>
<div class="colors" role="group" aria-label="Pine named colors">${namedCells}</div>
</details>
<p class="status" id="pane-status" role="status"></p>
<style nonce="${safeNonce}" id="color-chip-css">
${chipRules}
${draftRule}
</style>
<script nonce="${safeNonce}">${script}\n${COPY_SCRIPT}</script>
</main>`;

  return { css: `${COLORS_PANE_CSS}\n${namedSwatchCss}\n`, body };
}
