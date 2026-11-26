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
 * Glyphs pane click script. A cell posts `{ type: 'glyph.insert', text, label }`
 * to the host; the host inserts at the editor cursor or falls back to the
 * clipboard, then posts back `{ type: 'glyph.result', inserted, copied, label }`.
 * No DOM text from the host is interpreted as markup (status uses textContent).
 */
export function glyphPaneInsertJs(): string {
  return `(function () {
  var vscode = acquireVsCodeApi();
  var status = document.getElementById('pane-status');
  function flash(text) { if (status) status.textContent = text; }
  document.addEventListener('click', function (event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-copy]') : null;
    if (!btn) return;
    var value = btn.getAttribute('data-copy') || '';
    var label = btn.getAttribute('data-label') || value;
    try {
      vscode.postMessage({ type: 'glyph.insert', text: value, label: label });
    } catch (e) {
      flash('Insert failed');
    }
  });
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.type !== 'glyph.result') return;
    var label = typeof msg.label === 'string' && msg.label ? msg.label : 'glyph';
    if (msg.inserted) flash('Inserted at cursor: ' + label);
    else if (msg.copied) flash('Copied: ' + label);
    else flash('Insert failed');
  });
})();`;
}
