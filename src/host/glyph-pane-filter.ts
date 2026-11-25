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
 * Glyph filter. Toggles `hidden` on the cells built with the page.
 * Does not rebuild the grid. Skips a write when the flag is already correct
 * so a keystroke does not restyle every cell.
 */
export function glyphPaneFilterJs(): string {
  return `(function () {
  var q = document.getElementById('glyph-q');
  var catSelect = document.getElementById('glyph-cat');
  var grid = document.getElementById('glyph-grid');
  var empty = document.getElementById('glyph-empty');
  if (!q || !grid) return;
  var cells = Array.prototype.slice.call(grid.querySelectorAll('.cell'));
  var blocks = Array.prototype.slice.call(grid.querySelectorAll('.glyph-block')).map(function (block) {
    return { block: block, cells: Array.prototype.slice.call(block.querySelectorAll('.cell')) };
  });
  function apply() {
    var needle = (q.value || '').trim().toLowerCase();
    var cat = (catSelect && catSelect.value) || 'all';
    var shown = 0;
    for (var i = 0; i < cells.length; i++) {
      var el = cells[i];
      var hay = el.getAttribute('data-search') || '';
      var okCat = cat === 'all' || el.getAttribute('data-cell-cat') === cat;
      var ok = okCat && (!needle || hay.indexOf(needle) !== -1);
      var hide = !ok;
      if (el.hidden !== hide) el.hidden = !ok;
      if (ok) shown += 1;
    }
    for (var b = 0; b < blocks.length; b++) {
      var any = false;
      var kids = blocks[b].cells;
      for (var k = 0; k < kids.length; k++) {
        if (!kids[k].hidden) { any = true; break; }
      }
      blocks[b].block.hidden = !any;
    }
    if (empty) empty.hidden = shown !== 0;
  }
  if (catSelect) catSelect.addEventListener('change', apply);
  q.addEventListener('input', apply);
})();`;
}
