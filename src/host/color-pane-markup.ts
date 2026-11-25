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
 * Colors pane markup helpers. No VS Code imports. Script-derived strings
 * are escaped here. Swatch colors are not inline styles.
 */

import { escapeHtml, escapeHtmlAttr } from './html';
import type { ColorFormats, ColorOutStyle, UniqueColorChip } from '../pine/color-scan';

const FORMAT_ROWS: { id: string; label: string; pick: (f: ColorFormats) => string | null }[] = [
  { id: 'hex6', label: 'Hex', pick: (f) => f.hex6 },
  { id: 'hex8', label: 'Hex + α', pick: (f) => f.hex8 },
  { id: 'css', label: 'CSS', pick: (f) => f.cssRgba },
  { id: 'pineRgb', label: 'color.rgb', pick: (f) => f.pineRgb },
  { id: 'pineRgbT', label: 'color.rgb + t', pick: (f) => f.pineRgbTransp },
  { id: 'pineNew', label: 'color.new', pick: (f) => f.pineNew },
  { id: 'named', label: 'Named', pick: (f) => f.named },
];

/** One script chip. Exported so tests can prove script text is escaped. */
export function renderColorChipButton(chip: UniqueColorChip, index: number, selected: boolean): string {
  const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
  const count = Number.isFinite(chip.count) ? Math.max(0, Math.trunc(chip.count)) : 0;
  const line = Number.isFinite(chip.first?.line) ? Math.trunc(chip.first.line) : 0;
  const title = `${chip.label} ×${count} · L${line} — double-click to jump`;
  const countHtml = count > 1 ? `<span class="chip-count">×${count}</span>` : '';
  return `<button type="button" class="chip" role="option" data-action="select" data-key="${escapeHtmlAttr(chip.key)}" data-chip-index="${safeIndex}" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" title="${escapeHtmlAttr(title)}"><span class="chip-swatch csw-${safeIndex}" aria-hidden="true"></span><span class="chip-label">${escapeHtml(chip.shortLabel)}</span>${countHtml}<span class="chip-mark" aria-hidden="true"></span></button>`;
}

export function renderFormatButtons(formats: ColorFormats): string {
  return FORMAT_ROWS.map((row) => formatButton(row.id, row.label, row.pick(formats))).join('');
}

function formatButton(id: string, label: string, value: string | null): string {
  const hidden = value ? '' : ' hidden';
  const copy = value
    ? ` data-copy="${escapeHtmlAttr(value)}" data-label="${escapeHtmlAttr(label)}"`
    : '';
  return `<button type="button" class="format-row" data-format="${escapeHtmlAttr(id)}" data-label-name="${escapeHtmlAttr(label)}"${copy}${hidden}><span class="format-name">${escapeHtml(label)}</span><code>${value ? escapeHtml(value) : ''}</code></button>`;
}

export function renderWriteRadio(id: string, value: ColorOutStyle, label: string, checked: boolean, disabled: boolean): string {
  const dis = disabled ? ' disabled' : '';
  const on = checked ? ' checked' : '';
  const title = disabled ? ' title="No exact Pine named color for this RGB"' : '';
  return `<span class="choice"><input type="radio" id="${id}" name="write-as" value="${value}"${on}${dis}${title}><label for="${id}">${escapeHtml(label)}</label></span>`;
}

export function renderNamedColorButton(name: string, index: number): string {
  const safeName = escapeHtmlAttr(name);
  const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
  return `<button type="button" class="swatch" data-copy="color.${safeName}" data-label="color.${safeName}" aria-label="Copy color.${safeName}" title="Copy color.${safeName}"><span class="swatch-chip sw-${safeIndex}" aria-hidden="true"></span><span class="swatch-name">color.${escapeHtml(name)}</span></button>`;
}

export interface ColorsPaneModel {
  summary: string;
  chipsHidden: boolean;
  emptyHidden: boolean;
  chipHtml: string;
  pickerValue: string;
  seedText: string;
  transp: number;
  writeHtml: string;
  replacement: string;
  replaceLabel: string;
  replaceDisabled: boolean;
  replaceAllHidden: boolean;
  replaceAllCount: number;
  jumpHidden: boolean;
  jumpLabel: string;
  formatsHtml: string;
  namedHtml: string;
  bootHtml: string;
}

function hiddenAttr(hidden: boolean): string {
  return hidden ? ' hidden' : '';
}

/** Document body. `chipHtml`, `formatsHtml`, `namedHtml`, and `bootHtml` are prebuilt markup. */
export function renderColorsPaneMain(model: ColorsPaneModel): string {
  const replaceDis = model.replaceDisabled ? ' disabled' : '';
  return `<main class="colors-pane">
<header class="pane-head">
<h1 class="pane-title">Colors in script</h1>
<p class="summary" id="color-summary">${escapeHtml(model.summary)}</p>
</header>
<p class="empty" id="color-empty"${hiddenAttr(model.emptyHidden)}>No colors found — use <code>#RRGGBB</code>, <code>color.red</code>, <code>color.rgb(...)</code>, or <code>color.new(...)</code>.</p>
<div id="color-chips" class="chips" role="listbox" aria-label="Colors in document"${hiddenAttr(model.chipsHidden)}>${model.chipHtml}</div>
<div id="color-tools" class="tools">
<section class="working">
<h2>Working color</h2>
<div class="picker-row">
<span class="draft-swatch" aria-hidden="true"></span>
<input type="color" id="color-picker" aria-label="Pick color" value="${escapeHtmlAttr(model.pickerValue)}">
<div class="stack">
<label for="color-value">Any form</label>
<input type="text" id="color-value" value="${escapeHtmlAttr(model.seedText)}" spellcheck="false" autocorrect="off" autocapitalize="none" autocomplete="off" placeholder="#9141AC · color.new(#f00, 50)" aria-describedby="color-value-error">
<p id="color-value-error" class="field-error"></p>
</div>
</div>
<div class="stack">
<label for="color-transp">Transparency <span id="color-transp-readout">t=${model.transp} · 0 opaque</span></label>
<div class="transp-row">
<input type="range" id="color-transp" min="0" max="100" step="1" value="${model.transp}" aria-valuetext="t=${model.transp}, 0 is opaque">
<label for="color-transp-num" class="visually-hidden">Transparency 0–100</label>
<input type="number" id="color-transp-num" min="0" max="100" step="1" inputmode="numeric" value="${model.transp}">
</div>
</div>
<fieldset id="color-write">
<legend>Write as</legend>
<div class="write-as">
${model.writeHtml}
</div>
</fieldset>
<p class="preview" id="color-preview" title="${escapeHtmlAttr(model.replacement)}">${escapeHtml(model.replacement)}</p>
<div class="actions">
<button type="button" class="btn btn-primary" id="color-replace" data-action="replace"${replaceDis}>${escapeHtml(model.replaceLabel)}</button>
<button type="button" class="btn" id="color-replace-all" data-action="replaceAll"${hiddenAttr(model.replaceAllHidden)}>Replace all ${model.replaceAllCount}</button>
<button type="button" class="btn" id="color-copy" data-copy="${escapeHtmlAttr(model.replacement)}" data-label="Pine">Copy</button>
<button type="button" class="btn" id="color-jump" data-action="jump"${hiddenAttr(model.jumpHidden)}>${escapeHtml(model.jumpLabel)}</button>
</div>
</section>
<section class="formats">
<h2>Formats</h2>
<p class="hint">Click a row to copy. Same color as the editor.</p>
<div id="color-formats">${model.formatsHtml}</div>
</section>
</div>
<details class="named-colors">
<summary>Named color constants</summary>
<p class="summary">Activate a color to copy the constant.</p>
<div class="colors" role="group" aria-label="Pine named colors">${model.namedHtml}</div>
</details>
<p class="status" id="pane-status" role="status"></p>
${model.bootHtml}
</main>`;
}
