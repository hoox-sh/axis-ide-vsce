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

import { describe, expect, test } from 'bun:test';
import {
  GLYPH_INSERT_TYPE,
  MAX_GLYPH_LABEL,
  MAX_GLYPH_TEXT,
  parseGlyphInsertMessage,
} from './glyph-pane-message';

describe('parseGlyphInsertMessage', () => {
  test('accepts a glyph and keeps its exact text (including fixed-width spaces)', () => {
    expect(
      parseGlyphInsertMessage({
        type: GLYPH_INSERT_TYPE,
        text: '\u202f',
        label: 'narrow no-break space',
      }),
    ).toEqual({ text: '\u202f', label: 'narrow no-break space' });
  });

  test('accepts a plotshape token', () => {
    expect(
      parseGlyphInsertMessage({
        type: GLYPH_INSERT_TYPE,
        text: 'shape.triangleup',
        label: 'shape.triangleup Triangle up',
      }),
    ).toEqual({ text: 'shape.triangleup', label: 'shape.triangleup Triangle up' });
  });

  test('falls back to the text when the label is empty or missing', () => {
    expect(parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: '▲' })).toEqual({
      text: '▲',
      label: '▲',
    });
    expect(
      parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: '▲', label: '   ' }),
    ).toEqual({ text: '▲', label: '▲' });
  });

  test('trims the label and caps it', () => {
    const label = `  ${'x'.repeat(MAX_GLYPH_LABEL + 20)}  `;
    const parsed = parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: '▲', label });
    expect(parsed?.label).toHaveLength(MAX_GLYPH_LABEL);
    expect(parsed?.label.startsWith('x')).toBe(true);
  });

  test('rejects wrong type, missing/empty text, newlines, and oversized text', () => {
    expect(parseGlyphInsertMessage({ type: 'other', text: '▲' })).toBeUndefined();
    expect(parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE })).toBeUndefined();
    expect(parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: '' })).toBeUndefined();
    expect(parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: 'a\nb' })).toBeUndefined();
    expect(parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: 'a\rb' })).toBeUndefined();
    expect(
      parseGlyphInsertMessage({ type: GLYPH_INSERT_TYPE, text: 'x'.repeat(MAX_GLYPH_TEXT + 1) }),
    ).toBeUndefined();
  });

  test('rejects non-objects and arrays', () => {
    expect(parseGlyphInsertMessage(null)).toBeUndefined();
    expect(parseGlyphInsertMessage('glyph.insert')).toBeUndefined();
    expect(parseGlyphInsertMessage([])).toBeUndefined();
  });
});
