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
 * Glyphs pane composer. CSS, cell markup, and the filter script live next
 * to this file. `renderGlyphsPaneHtml` in `run-panes.ts` is the public
 * document renderer.
 */

import { PINE_PLOT_SHAPES, PINE_SYMBOLS } from '../pine/glyphs';
import { colorPaneCopyListenerJs } from './color-pane-copy';
import { GLYPHS_PANE_CSS } from './glyph-pane-css';
import { glyphPaneFilterJs } from './glyph-pane-filter';
import {
  renderGlyphCategoryOptions,
  renderGlyphCell,
  renderGlyphsPaneMain,
  renderPlotShapeCell,
} from './glyph-pane-markup';
import { nonce as sanitizeNonce } from './html';

export { GLYPHS_PANE_CSS } from './glyph-pane-css';

/** Head CSS plus body for the Glyphs pane, including one nonce'd script. */
export function buildGlyphsPane(nonce: string): { css: string; body: string } {
  const safeNonce = sanitizeNonce(nonce);
  const script = `<script nonce="${safeNonce}">${glyphPaneFilterJs()}\n${colorPaneCopyListenerJs()}</script>`;
  const body = renderGlyphsPaneMain({
    options: renderGlyphCategoryOptions(),
    shapesHtml: PINE_PLOT_SHAPES.map(renderPlotShapeCell).join(''),
    charsHtml: PINE_SYMBOLS.map(renderGlyphCell).join(''),
    scriptHtml: script,
  });
  return { css: GLYPHS_PANE_CSS, body };
}
