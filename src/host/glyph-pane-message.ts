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
 * Glyphs pane → host click message. The webview sends the cell's `data-copy`
 * value; the host inserts it at the active editor cursor, or copies it when no
 * writable editor is active.
 */

import { isPlainObject } from '../shared/guards';

export const GLYPH_INSERT_TYPE = 'glyph.insert';
export const MAX_GLYPH_TEXT = 64;
export const MAX_GLYPH_LABEL = 200;

export interface GlyphInsertRequest {
  /** Exact text to insert/copy. Never trimmed (fixed-width spaces are glyphs). */
  text: string;
  /** Human label for the pane status line. */
  label: string;
}

/** Validate one untrusted webview message. Never throws. */
export function parseGlyphInsertMessage(raw: unknown): GlyphInsertRequest | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (raw.type !== GLYPH_INSERT_TYPE) return undefined;
  const text = typeof raw.text === 'string' ? raw.text : '';
  if (!text || text.length > MAX_GLYPH_TEXT) return undefined;
  // One-line insertion only: a newline would invalidate the post-insert cursor.
  if (text.includes('\n') || text.includes('\r')) return undefined;
  const rawLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
  return { text, label: (rawLabel || text).slice(0, MAX_GLYPH_LABEL) };
}
