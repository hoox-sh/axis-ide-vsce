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
 * Glyphs pane markup. Cells are buttons. The insert value for a character is
 * the character; for a plot shape it is the Pine token. Clicking inserts at the
 * active editor cursor, or copies when no writable editor is active.
 */

import {
  PINE_PLOT_SHAPE_FILTER,
  PINE_SYMBOL_CATEGORIES,
  type PinePlotShape,
  type PineSymbol,
} from '../pine/glyphs';
import { escapeHtml, escapeHtmlAttr } from './html';

function searchAttr(parts: readonly string[]): string {
  return escapeHtmlAttr(parts.join(' ').toLowerCase());
}

/** One character cell. Visible name and hex are the accessible name. */
export function renderGlyphCell(sym: PineSymbol): string {
  const label = sym.hex ? `${sym.name} (${sym.hex})` : sym.name;
  const search = searchAttr([sym.name, sym.id, sym.hex ?? '', sym.char, sym.notes ?? '']);
  return `<button type="button" class="cell" data-cell-cat="${escapeHtmlAttr(sym.category)}" data-search="${search}" data-copy="${escapeHtmlAttr(sym.char)}" data-label="${escapeHtmlAttr(`${sym.char} ${label}`)}" title="Insert ${escapeHtmlAttr(label)} at the cursor"><span class="cell-char">${escapeHtml(sym.char)}</span><span class="cell-name">${escapeHtml(sym.name)}</span><span class="cell-hex">${escapeHtml(sym.hex ?? '')}</span></button>`;
}

/** One plotshape style. No lookalike character; the token is the copy value. */
export function renderPlotShapeCell(shape: PinePlotShape): string {
  const search = searchAttr([shape.label, shape.id, shape.token, shape.source]);
  return `<button type="button" class="cell cell-shape" data-cell-cat="${PINE_PLOT_SHAPE_FILTER}" data-search="${search}" data-copy="${escapeHtmlAttr(shape.token)}" data-label="${escapeHtmlAttr(`${shape.token} ${shape.label}`)}" title="Insert ${escapeHtmlAttr(shape.token)} at the cursor"><span class="cell-name">${escapeHtml(shape.label)}</span><span class="cell-hex">${escapeHtml(shape.token)}</span></button>`;
}

/** Category `<option>` list: All, plot shapes, then character categories. */
export function renderGlyphCategoryOptions(): string {
  const characterOptions = PINE_SYMBOL_CATEGORIES.map((c) => {
    const title = c.hint ? ` title="${escapeHtmlAttr(c.hint)}"` : '';
    return `<option value="${escapeHtmlAttr(c.id)}"${title}>${escapeHtml(c.label)}</option>`;
  });
  return [
    `<option value="all">All</option>`,
    `<option value="${PINE_PLOT_SHAPE_FILTER}" title="plotshape() styles">Plot shapes</option>`,
    ...characterOptions,
  ].join('');
}

export function renderGlyphsPaneMain(model: {
  options: string;
  shapesHtml: string;
  charsHtml: string;
  scriptHtml: string;
}): string {
  return `<main class="glyphs-pane">
<search class="glyph-find">
<label class="field-label" for="glyph-q">Search glyphs</label>
<input type="search" id="glyph-q" class="search" name="q" placeholder="Search glyphs (name, hex, char)" autocomplete="off" spellcheck="false">
<label class="field-label" for="glyph-cat">Glyph category</label>
<select id="glyph-cat" class="cat-select" name="category">${model.options}</select>
</search>
<div class="working" id="glyph-grid">
<section class="glyph-block" data-block="plotshape">
<h2 class="group-label" id="glyph-shapes-label">Plot shapes</h2>
<div class="grid" role="group" aria-labelledby="glyph-shapes-label">${model.shapesHtml}</div>
</section>
<section class="glyph-block" data-block="chars">
<h2 class="group-label" id="glyph-chars-label">Characters</h2>
<div class="grid" role="group" aria-labelledby="glyph-chars-label">${model.charsHtml}</div>
</section>
</div>
<p class="empty" id="glyph-empty" hidden>No glyphs match. Try a different search or category.</p>
<p class="status" id="pane-status" role="status"></p>
${model.scriptHtml}
</main>`;
}
