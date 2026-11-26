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
  PINE_PLOT_SHAPE_FILTER,
  PINE_PLOT_SHAPE_SOURCE,
  PINE_PLOT_SHAPES,
  PINE_SYMBOL_CATEGORIES,
  PINE_SYMBOLS,
  filterPineSymbols,
  plotcharSnippet,
  quotePineString,
} from './glyphs';

/**
 * `shape.*` headings and the `plotshape()` style argument on
 * https://www.tradingview.com/pine-script-reference/v6/ (fetched 2026-11-23).
 * Order is the reference's "Possible values are" list.
 */
const FETCHED_PLOTSHAPE_STYLES = [
  'shape.xcross',
  'shape.cross',
  'shape.triangleup',
  'shape.triangledown',
  'shape.flag',
  'shape.circle',
  'shape.arrowup',
  'shape.arrowdown',
  'shape.labelup',
  'shape.labeldown',
  'shape.square',
  'shape.diamond',
] as const;

describe('PINE_SYMBOLS catalog integrity', () => {
  test('ids are unique', () => {
    const ids = PINE_SYMBOLS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('chars are unique and the catalog is the expected size', () => {
    // 124 pre-existing + 155 from the 2026-11 expansion (arrows, box, shapes,
    // checks, stars, finance, text, math, greek, scripts, emoji, misc symbols).
    expect(PINE_SYMBOLS.length).toBe(279);
    const chars = PINE_SYMBOLS.map((s) => s.char);
    expect(new Set(chars).size).toBe(chars.length);
  });

  test('hex matches the glyph code point', () => {
    for (const sym of PINE_SYMBOLS) {
      expect(sym.hex, `${sym.id} is missing hex`).toBeDefined();
      const cp = sym.char.codePointAt(0);
      expect(cp).toBeDefined();
      const expected = `U+${(cp as number).toString(16).toUpperCase().padStart(4, '0')}`;
      expect(sym.hex).toBe(expected);
    }
  });

  test('every entry has a known category, name and non-empty char', () => {
    const cats = new Set(PINE_SYMBOL_CATEGORIES.map((c) => c.id));
    for (const sym of PINE_SYMBOLS) {
      expect(cats.has(sym.category)).toBe(true);
      expect(sym.name.length).toBeGreaterThan(0);
      expect(sym.char.length).toBeGreaterThan(0);
      expect(['editor', 'chart', 'both']).toContain(sym.use);
    }
  });

  test('every category is populated', () => {
    for (const cat of PINE_SYMBOL_CATEGORIES) {
      expect(
        PINE_SYMBOLS.some((s) => s.category === cat.id),
        `category ${cat.id} is empty`,
      ).toBe(true);
    }
  });
});

describe('filterPineSymbols', () => {
  test('empty query returns the full catalog', () => {
    expect(filterPineSymbols('')).toHaveLength(PINE_SYMBOLS.length);
    expect(filterPineSymbols('   ')).toHaveLength(PINE_SYMBOLS.length);
  });

  test('matches name, id, hex and notes case-insensitively', () => {
    expect(filterPineSymbols('arrow up').some((s) => s.id === 'arr-u')).toBe(true);
    expect(filterPineSymbols('U+2191').some((s) => s.id === 'arr-u')).toBe(true);
    expect(filterPineSymbols('TRIANGLE').length).toBeGreaterThan(0);
  });

  test('matches on the glyph itself', () => {
    const out = filterPineSymbols('▲');
    expect(out.map((s) => s.id)).toContain('tri-u');
  });

  test('category filter composes with the query', () => {
    const arrows = filterPineSymbols('', { category: 'arrows' });
    expect(arrows.length).toBeGreaterThan(0);
    expect(arrows.every((s) => s.category === 'arrows')).toBe(true);
    const none = filterPineSymbols('zzzznope', { category: 'math' });
    expect(none).toEqual([]);
  });

  test('monoOnly drops non-monospace glyphs', () => {
    const mono = filterPineSymbols('', { monoOnly: true });
    expect(mono.length).toBeLessThan(PINE_SYMBOLS.length);
    expect(mono.every((s) => s.monoSafe)).toBe(true);
  });

  test("'all' category behaves like no category filter", () => {
    expect(filterPineSymbols('', { category: 'all' })).toHaveLength(PINE_SYMBOLS.length);
  });
});

describe('PINE_PLOT_SHAPES', () => {
  test('tokens match the fetched v6 reference and nothing else', () => {
    expect(PINE_PLOT_SHAPES.map((shape) => shape.token)).toEqual([...FETCHED_PLOTSHAPE_STYLES]);
    const allowed = new Set<string>(FETCHED_PLOTSHAPE_STYLES);
    for (const shape of PINE_PLOT_SHAPES) {
      expect(allowed.has(shape.token), shape.token).toBe(true);
      expect(shape.source).toBe(PINE_PLOT_SHAPE_SOURCE);
      expect(shape.source).toContain('https://www.tradingview.com/pine-script-reference/v6/');
      expect(shape.label.length).toBeGreaterThan(0);
      expect(shape.id.startsWith('ps-')).toBe(true);
    }
    expect(new Set(PINE_PLOT_SHAPES.map((shape) => shape.id)).size).toBe(PINE_PLOT_SHAPES.length);
    const symbolIds = new Set(PINE_SYMBOLS.map((sym) => sym.id));
    for (const shape of PINE_PLOT_SHAPES) {
      expect(symbolIds.has(shape.id)).toBe(false);
    }
    expect(PINE_PLOT_SHAPE_FILTER).toBe('plotshape');
    expect(PINE_SYMBOL_CATEGORIES.some((cat) => cat.id === PINE_PLOT_SHAPE_FILTER)).toBe(false);
  });
});

describe('plotchar character sources', () => {
  test('a note that cites a new character names Trebuchet or a TradingView doc', () => {
    const cited = /Trebuchet MS|https:\/\/www\.tradingview\.com\/pine-script/;
    const additions = PINE_SYMBOLS.filter((sym) => (sym.notes ?? '').startsWith('Source:'));
    for (const sym of additions) {
      expect(sym.notes, sym.id).toMatch(cited);
    }
    // No Trebuchet MS file on this machine, and the official pages only
    // reprint characters already in the catalog, so this pass adds none.
    expect(additions).toEqual([]);
  });
});

describe('quotePineString / plotcharSnippet', () => {
  test('wraps and escapes quotes+backslashes', () => {
    expect(quotePineString('▲')).toBe('"▲"');
    expect(quotePineString('a"b')).toBe('"a\\"b"');
    expect(quotePineString('a\\b')).toBe('"a\\\\b"');
  });

  test('plotcharSnippet embeds the quoted glyph', () => {
    expect(plotcharSnippet('▲')).toBe('plotchar(cond, "mark", "▲", location.belowbar)');
  });
});
