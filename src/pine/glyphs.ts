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
 * Curated Unicode / ASCII catalog for Pine scripts — the host-side mirror of
 * the AXIS PWA `editor/pine-symbols.ts` reference (plotchar / label.new /
 * table cells), extended with the fixed-width and invisible specials
 * (U+2000-class spaces, zero-width joiners, BOM).
 *
 * Pure data + pure functions — safe to import from the chart webview bundle.
 *
 * `monoSafe` ≈ one cell in a monospace editor font (box/block/geometric).
 * Emoji are usually two cells — still valid in `plotchar` / `label.new`.
 */

/** Palette section a glyph belongs to (the reference tab's filter chips). */
export type PineSymbolCategory =
  | 'insert'
  | 'arrows'
  | 'box'
  | 'blocks'
  | 'shapes'
  | 'checks'
  | 'stars'
  | 'finance'
  | 'math'
  | 'greek'
  | 'scripts'
  | 'spaces'
  | 'emoji'
  | 'invisible'
  | 'symbols';

/** Where a glyph is safe to use: editor text, chart labels, or both. */
export type PineSymbolUse = 'editor' | 'chart' | 'both';

/** One insertable glyph plus the metadata the reference UI needs. */
export interface PineSymbol {
  id: string;
  /** Glyph to insert. */
  char: string;
  name: string;
  hex?: string;
  category: PineSymbolCategory;
  /** True when the glyph is ~1em in a monospace editor. */
  monoSafe: boolean;
  use: PineSymbolUse;
  notes?: string;
}

/** Category chips (id, label, hint) in display order. */
export const PINE_SYMBOL_CATEGORIES: ReadonlyArray<{
  id: PineSymbolCategory;
  label: string;
  hint: string;
}> = [
  { id: 'insert', label: 'Text', hint: 'Bullets and punctuation' },
  { id: 'arrows', label: 'Arrows', hint: 'plotchar / labels' },
  { id: 'box', label: 'Box', hint: 'Monospace frames' },
  { id: 'blocks', label: 'Blocks', hint: 'Shade / bars' },
  { id: 'shapes', label: 'Shapes', hint: 'Markers' },
  { id: 'checks', label: 'Marks', hint: 'Pass / fail' },
  { id: 'stars', label: 'Stars', hint: 'Ratings' },
  { id: 'finance', label: 'Finance', hint: 'Price / trend' },
  { id: 'math', label: 'Math', hint: 'Compare' },
  { id: 'greek', label: 'Greek', hint: 'Formula letters' },
  { id: 'scripts', label: 'Scripts', hint: 'Super/subscripts and fractions' },
  { id: 'spaces', label: 'Spaces', hint: 'Fixed-width padding' },
  { id: 'invisible', label: 'Invisible', hint: 'Zero-width / control' },
  { id: 'emoji', label: 'Emoji', hint: 'Chart text (wide)' },
  { id: 'symbols', label: 'Misc', hint: 'Assorted symbols' },
];

function s(
  id: string,
  char: string,
  name: string,
  category: PineSymbolCategory,
  opts?: Partial<Pick<PineSymbol, 'hex' | 'monoSafe' | 'use' | 'notes'>>,
): PineSymbol {
  const cp = [...char][0]?.codePointAt(0);
  return {
    id,
    char,
    name,
    hex: opts?.hex ?? (cp != null ? `U+${cp.toString(16).toUpperCase().padStart(4, '0')}` : undefined),
    category,
    monoSafe: opts?.monoSafe ?? true,
    use: opts?.use ?? 'both',
    notes: opts?.notes,
  };
}

/**
 * Official `plotshape()` styles.
 *
 * Fetched 2026-11-23 from the Pine v6 reference headings and the
 * `plotshape()` style argument (possible values). These are Pine tokens,
 * not characters, so they stay out of {@link PINE_SYMBOLS}.
 */
export const PINE_PLOT_SHAPE_SOURCE =
  'https://www.tradingview.com/pine-script-reference/v6/#fun_plotshape';

/** Select value for the plot-shape group. Not a {@link PineSymbolCategory}. */
export const PINE_PLOT_SHAPE_FILTER = 'plotshape';

export interface PinePlotShape {
  id: string;
  /** Pine token copied into the editor (`shape.triangleup`). */
  token: string;
  label: string;
  /** Reference the token was taken from. */
  source: string;
}

export const PINE_PLOT_SHAPES: readonly PinePlotShape[] = [
  { id: 'ps-xcross', token: 'shape.xcross', label: 'X-cross', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-cross', token: 'shape.cross', label: 'Cross', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-triangleup', token: 'shape.triangleup', label: 'Triangle up', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-triangledown', token: 'shape.triangledown', label: 'Triangle down', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-flag', token: 'shape.flag', label: 'Flag', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-circle', token: 'shape.circle', label: 'Circle', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-arrowup', token: 'shape.arrowup', label: 'Arrow up', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-arrowdown', token: 'shape.arrowdown', label: 'Arrow down', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-labelup', token: 'shape.labelup', label: 'Label up', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-labeldown', token: 'shape.labeldown', label: 'Label down', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-square', token: 'shape.square', label: 'Square', source: PINE_PLOT_SHAPE_SOURCE },
  { id: 'ps-diamond', token: 'shape.diamond', label: 'Diamond', source: PINE_PLOT_SHAPE_SOURCE },
];

/** High-signal set used in Pine scripts + the chart reference tab. */
export const PINE_SYMBOLS: readonly PineSymbol[] = [
  s('bullet', '•', 'Bullet', 'insert', { hex: 'U+2022' }),
  s('middot', '·', 'Middle dot', 'insert', { hex: 'U+00B7' }),
  s('ellipsis', '…', 'Ellipsis', 'insert', { hex: 'U+2026' }),

  s('arr-u', '↑', 'Arrow up', 'arrows', { hex: 'U+2191' }),
  s('arr-d', '↓', 'Arrow down', 'arrows', { hex: 'U+2193' }),
  s('arr-l', '←', 'Arrow left', 'arrows', { hex: 'U+2190' }),
  s('arr-r', '→', 'Arrow right', 'arrows', { hex: 'U+2192' }),
  s('arr-ud', '↕', 'Arrow up-down', 'arrows', { hex: 'U+2195' }),
  s('arr-lr', '↔', 'Arrow left-right', 'arrows', { hex: 'U+2194' }),
  s('tri-u', '▲', 'Triangle up', 'arrows', {
    hex: 'U+25B2',
    notes: 'TV plotchar long example',
  }),
  s('tri-d', '▼', 'Triangle down', 'arrows', { hex: 'U+25BC' }),
  s('ptr-u', '🠅', 'Heavy arrow up', 'arrows', {
    hex: 'U+1F805',
    monoSafe: false,
    use: 'chart',
    notes: 'TV text-and-shapes plotchar (SMP, wide in editor)',
  }),
  s('ptr-d', '🠇', 'Heavy arrow down', 'arrows', {
    hex: 'U+1F807',
    monoSafe: false,
    use: 'chart',
    notes: 'TV text-and-shapes plotshape (SMP, wide in editor)',
  }),
  s('ptr-r', '►', 'Pointer right', 'arrows', { hex: 'U+25BA' }),
  s('ptr-l', '◄', 'Pointer left', 'arrows', { hex: 'U+25C4' }),
  s('arr-fat-u', '⬆', 'Black arrow up', 'arrows', { hex: 'U+2B06' }),
  s('arr-fat-d', '⬇', 'Black arrow down', 'arrows', { hex: 'U+2B07' }),
  s('arr-dbl-u', '⇑', 'Double arrow up', 'arrows', { hex: 'U+21D1' }),
  s('arr-dbl-d', '⇓', 'Double arrow down', 'arrows', { hex: 'U+21D3' }),

  s('box-h', '─', 'Box light horizontal', 'box', { hex: 'U+2500' }),
  s('box-v', '│', 'Box light vertical', 'box', { hex: 'U+2502' }),
  s('box-tl', '┌', 'Box down-right', 'box', { hex: 'U+250C' }),
  s('box-tr', '┐', 'Box down-left', 'box', { hex: 'U+2510' }),
  s('box-bl', '└', 'Box up-right', 'box', { hex: 'U+2514' }),
  s('box-br', '┘', 'Box up-left', 'box', { hex: 'U+2518' }),
  s('box-vr', '├', 'Box vertical-right', 'box', { hex: 'U+251C' }),
  s('box-vl', '┤', 'Box vertical-left', 'box', { hex: 'U+2524' }),
  s('box-hd', '┬', 'Box horizontal-down', 'box', { hex: 'U+252C' }),
  s('box-hu', '┴', 'Box horizontal-up', 'box', { hex: 'U+2534' }),
  s('box-x', '┼', 'Box cross', 'box', { hex: 'U+253C' }),
  s('box-hh', '═', 'Box double horizontal', 'box', { hex: 'U+2550' }),
  s('box-vv', '║', 'Box double vertical', 'box', { hex: 'U+2551' }),
  s('box-dtl', '╔', 'Box double down-right', 'box', { hex: 'U+2554' }),
  s('box-dtr', '╗', 'Box double down-left', 'box', { hex: 'U+2557' }),
  s('box-dbl', '╚', 'Box double up-right', 'box', { hex: 'U+255A' }),
  s('box-dbr', '╝', 'Box double up-left', 'box', { hex: 'U+255D' }),
  s('box-dash-h', '╌', 'Box dashed horizontal', 'box', { hex: 'U+254C' }),
  s('box-dash-v', '╎', 'Box dashed vertical', 'box', { hex: 'U+254E' }),

  s('blk-full', '█', 'Full block', 'blocks', { hex: 'U+2588' }),
  s('blk-up', '▀', 'Upper half', 'blocks', { hex: 'U+2580' }),
  s('blk-dn', '▄', 'Lower half', 'blocks', { hex: 'U+2584' }),
  s('blk-l', '▌', 'Left half', 'blocks', { hex: 'U+258C' }),
  s('blk-r', '▐', 'Right half', 'blocks', { hex: 'U+2590' }),
  s('blk-light', '░', 'Light shade', 'blocks', { hex: 'U+2591' }),
  s('blk-med', '▒', 'Medium shade', 'blocks', { hex: 'U+2592' }),
  s('blk-dark', '▓', 'Dark shade', 'blocks', { hex: 'U+2593' }),
  s('blk-bar', '▮', 'Vertical bar', 'blocks', { hex: 'U+25AE' }),

  s('shp-circ', '●', 'Black circle', 'shapes', { hex: 'U+25CF' }),
  s('shp-circ-o', '○', 'White circle', 'shapes', { hex: 'U+25CB' }),
  s('shp-circ-d', '◉', 'Fisheye', 'shapes', { hex: 'U+25C9' }),
  s('shp-sq', '■', 'Black square', 'shapes', { hex: 'U+25A0' }),
  s('shp-sq-o', '□', 'White square', 'shapes', { hex: 'U+25A1' }),
  s('shp-dia', '◆', 'Black diamond', 'shapes', { hex: 'U+25C6' }),
  s('shp-dia-o', '◇', 'White diamond', 'shapes', { hex: 'U+25C7' }),
  s('shp-loz', '◊', 'Lozenge', 'shapes', { hex: 'U+25CA' }),
  s('shp-dot', '▪', 'Small square', 'shapes', { hex: 'U+25AA' }),
  s('shp-tri-r', '▶', 'Black triangle right', 'shapes', { hex: 'U+25B6' }),
  s('shp-tri-l', '◀', 'Black triangle left', 'shapes', { hex: 'U+25C0' }),

  s('chk-ok', '✓', 'Check', 'checks', { hex: 'U+2713' }),
  s('chk-heavy', '✔', 'Heavy check', 'checks', { hex: 'U+2714' }),
  s('chk-x', '✕', 'Multiply x', 'checks', { hex: 'U+2715' }),
  s('chk-heavy-x', '✖', 'Heavy x', 'checks', { hex: 'U+2716' }),
  s('chk-ballot', '☑', 'Ballot checked', 'checks', { hex: 'U+2611' }),
  s('chk-empty', '☐', 'Ballot empty', 'checks', { hex: 'U+2610' }),
  s('chk-plus', '✚', 'Heavy plus', 'checks', { hex: 'U+271A' }),

  s('st-black', '★', 'Black star', 'stars', { hex: 'U+2605' }),
  s('st-white', '☆', 'White star', 'stars', { hex: 'U+2606' }),
  s('st-spark', '✦', 'Four-point star', 'stars', { hex: 'U+2726' }),
  s('st-ast', '✱', 'Heavy asterisk', 'stars', { hex: 'U+2731' }),
  s('st-snow', '❄', 'Snowflake', 'stars', {
    hex: 'U+2744',
    notes: 'Official plotchar example',
  }),
  s('st-sun', '☀', 'Sun', 'stars', { hex: 'U+2600', notes: 'Official plotchar example' }),
  s('st-flag', '⚑', 'Black flag', 'stars', {
    hex: 'U+2691',
    notes: 'Official plotchar example',
  }),
  s('st-heart', '❤', 'Heart', 'stars', {
    hex: 'U+2764',
    notes: 'Official plotchar example',
  }),

  s('fin-usd', '$', 'Dollar', 'finance', { hex: 'U+0024' }),
  s('fin-eur', '€', 'Euro', 'finance', { hex: 'U+20AC' }),
  s('fin-gbp', '£', 'Pound', 'finance', { hex: 'U+00A3' }),
  s('fin-yen', '¥', 'Yen', 'finance', { hex: 'U+00A5' }),
  s('fin-btc', '₿', 'Bitcoin', 'finance', { hex: 'U+20BF' }),
  s('fin-cent', '¢', 'Cent', 'finance', { hex: 'U+00A2' }),
  s('fin-pct', '%', 'Percent', 'finance', { hex: 'U+0025' }),

  s('m-times', '×', 'Times', 'math', { hex: 'U+00D7' }),
  s('m-div', '÷', 'Divide', 'math', { hex: 'U+00F7' }),
  s('m-pm', '±', 'Plus-minus', 'math', { hex: 'U+00B1' }),
  s('m-ne', '≠', 'Not equal', 'math', { hex: 'U+2260' }),
  s('m-le', '≤', 'Less or equal', 'math', { hex: 'U+2264' }),
  s('m-ge', '≥', 'Greater or equal', 'math', { hex: 'U+2265' }),
  s('m-approx', '≈', 'Approximately', 'math', { hex: 'U+2248' }),
  s('m-inf', '∞', 'Infinity', 'math', { hex: 'U+221E' }),
  s('m-sqrt', '√', 'Square root', 'math', { hex: 'U+221A' }),
  s('m-deg', '°', 'Degree', 'math', { hex: 'U+00B0' }),

  // Fixed-width / no-break spaces. Widths are relative to a digit/em — the
  // whole point of these codepoints is predictable advance in labels/tables.
  s('sp-nbsp', '\u00A0', 'No-break space', 'spaces', {
    hex: 'U+00A0',
    notes: 'Holds a gap in labels without wrapping',
  }),
  s('sp-en', '\u2002', 'En space', 'spaces', { hex: 'U+2002', use: 'chart' }),
  s('sp-em', '\u2003', 'Em space', 'spaces', {
    hex: 'U+2003',
    use: 'chart',
    notes: 'Common TV settings-menu pad',
  }),
  s('sp-thin', '\u2009', 'Thin space', 'spaces', { hex: 'U+2009', use: 'chart' }),
  s('sp-hair', '\u200A', 'Hair space', 'spaces', { hex: 'U+200A', use: 'chart' }),
  s('sp-fig', '\u2007', 'Figure space', 'spaces', {
    hex: 'U+2007',
    notes: 'Digit-wide; good for column align',
  }),
  s('sp-sixth', '\u2006', 'Six-per-em space', 'spaces', { hex: 'U+2006', use: 'chart' }),
  s('sp-punct', '\u2008', 'Punctuation space', 'spaces', { hex: 'U+2008', use: 'chart' }),
  s('sp-narrow-nbsp', '\u202F', 'Narrow no-break space', 'spaces', {
    hex: 'U+202F',
    notes: 'No-break narrow pad (units, thousands)',
  }),
  s('sp-math', '\u205F', 'Medium mathematical space', 'spaces', { hex: 'U+205F', use: 'chart' }),
  s('sp-ideog', '\u3000', 'Ideographic space', 'spaces', {
    hex: 'U+3000',
    use: 'chart',
    notes: 'Wide pad in proportional TV labels',
  }),

  s('inv-zwsp', '\u200B', 'Zero-width space', 'invisible', {
    hex: 'U+200B',
    use: 'chart',
    notes: 'Zero-width break opportunity; invisible in output',
  }),
  s('inv-zwnj', '\u200C', 'Zero-width non-joiner', 'invisible', {
    hex: 'U+200C',
    use: 'chart',
    notes: 'Blocks ligature joining (e.g. between mixed-script glyphs)',
  }),
  s('inv-zwj', '\u200D', 'Zero-width joiner', 'invisible', {
    hex: 'U+200D',
    use: 'chart',
    notes: 'Joins emoji ZWJ sequences',
  }),
  s('inv-wj', '\u2060', 'Word joiner', 'invisible', {
    hex: 'U+2060',
    notes: 'Zero-width no-break (replaces U+FEFF as ZWNBSP)',
  }),
  s('inv-bom', '\uFEFF', 'Byte order mark / ZWNBSP', 'invisible', {
    hex: 'U+FEFF',
    notes: 'Zero-width no-break space; prefer U+2060 in new text',
  }),
  s('inv-ls', '\u2028', 'Line separator', 'invisible', {
    hex: 'U+2028',
    use: 'chart',
    notes: 'Line break without U+000A',
  }),
  s('inv-ps', '\u2029', 'Paragraph separator', 'invisible', {
    hex: 'U+2029',
    use: 'chart',
    notes: 'Paragraph break without U+000A',
  }),

  s('em-fire', '🔥', 'Fire', 'emoji', { hex: 'U+1F525', monoSafe: false, use: 'chart' }),
  s('em-rocket', '🚀', 'Rocket', 'emoji', { hex: 'U+1F680', monoSafe: false, use: 'chart' }),
  s('em-up', '📈', 'Chart up', 'emoji', { hex: 'U+1F4C8', monoSafe: false, use: 'chart' }),
  s('em-dn', '📉', 'Chart down', 'emoji', { hex: 'U+1F4C9', monoSafe: false, use: 'chart' }),
  s('em-ok', '✅', 'Check box', 'emoji', { hex: 'U+2705', monoSafe: false, use: 'chart' }),
  s('em-no', '❌', 'Cross mark', 'emoji', { hex: 'U+274C', monoSafe: false, use: 'chart' }),
  s('em-warn', '⚠️', 'Warning', 'emoji', { hex: 'U+26A0', monoSafe: false, use: 'chart' }),
  s('em-gem', '💎', 'Gem', 'emoji', { hex: 'U+1F48E', monoSafe: false, use: 'chart' }),
  s('em-tgt', '🎯', 'Target', 'emoji', { hex: 'U+1F3AF', monoSafe: false, use: 'chart' }),
  s('em-green', '🟢', 'Green circle', 'emoji', { hex: 'U+1F7E2', monoSafe: false, use: 'chart' }),
  s('em-red', '🔴', 'Red circle', 'emoji', { hex: 'U+1F534', monoSafe: false, use: 'chart' }),
  s('em-yel', '🟡', 'Yellow circle', 'emoji', { hex: 'U+1F7E1', monoSafe: false, use: 'chart' }),
  s('em-white', '⚪', 'White circle', 'emoji', { hex: 'U+26AA', monoSafe: false, use: 'chart' }),
  s('em-black', '⚫', 'Black circle', 'emoji', { hex: 'U+26AB', monoSafe: false, use: 'chart' }),
  s('em-bell', '🔔', 'Bell', 'emoji', { hex: 'U+1F514', monoSafe: false, use: 'chart' }),
  s('em-pin', '📌', 'Pin', 'emoji', { hex: 'U+1F4CC', monoSafe: false, use: 'chart' }),
  s('em-money-bag', '💰', 'Money bag', 'emoji', { hex: 'U+1F4B0', monoSafe: false, use: 'chart' }),
  s('em-money-wings', '💸', 'Money with wings', 'emoji', { hex: 'U+1F4B8', monoSafe: false, use: 'chart' }),
  s('em-banknote', '💵', 'Dollar banknote', 'emoji', { hex: 'U+1F4B5', monoSafe: false, use: 'chart' }),
  s('em-barchart', '📊', 'Bar chart', 'emoji', { hex: 'U+1F4CA', monoSafe: false, use: 'chart' }),
  s('em-coin', '🪙', 'Coin', 'emoji', { hex: 'U+1FA99', monoSafe: false, use: 'chart' }),
  s('em-scales', '⚖', 'Scales', 'emoji', { hex: 'U+2696', monoSafe: false, use: 'chart' }),

  // --- Expansion (2026-11): arrows, diagonals, doubles, hooks, swaps --------
  s('arr-nw', '↖', 'Arrow up-left', 'arrows', { hex: 'U+2196' }),
  s('arr-ne', '↗', 'Arrow up-right', 'arrows', { hex: 'U+2197' }),
  s('arr-se', '↘', 'Arrow down-right', 'arrows', { hex: 'U+2198' }),
  s('arr-sw', '↙', 'Arrow down-left', 'arrows', { hex: 'U+2199' }),
  s('arr-dbl-l', '⇐', 'Double arrow left', 'arrows', { hex: 'U+21D0' }),
  s('arr-dbl-r', '⇒', 'Double arrow right', 'arrows', { hex: 'U+21D2' }),
  s('arr-dbl-lr', '⇔', 'Double arrow left-right', 'arrows', { hex: 'U+21D4' }),
  s('arr-hook-l', '↩', 'Hook arrow left', 'arrows', { hex: 'U+21A9' }),
  s('arr-hook-r', '↪', 'Hook arrow right', 'arrows', { hex: 'U+21AA' }),
  s('arr-swap', '⇄', 'Right-over-left arrow', 'arrows', {
    hex: 'U+21C4',
    notes: 'Buy/sell swap in labels',
  }),
  s('arr-swap-v', '⇅', 'Up-down swap arrow', 'arrows', { hex: 'U+21C5' }),
  s('arr-heavy-r', '➜', 'Heavy round-tip right arrow', 'arrows', { hex: 'U+279C' }),

  // --- Expansion: box drawing — arcs, heavy lines, diagonals -----------------
  s('box-arc-tl', '╭', 'Box arc down-right', 'box', { hex: 'U+256D' }),
  s('box-arc-tr', '╮', 'Box arc down-left', 'box', { hex: 'U+256E' }),
  s('box-arc-bl', '╰', 'Box arc up-right', 'box', { hex: 'U+2570' }),
  s('box-arc-br', '╯', 'Box arc up-left', 'box', { hex: 'U+256F' }),
  s('box-heavy-tl', '┏', 'Heavy box down-right', 'box', { hex: 'U+250F' }),
  s('box-heavy-tr', '┓', 'Heavy box down-left', 'box', { hex: 'U+2513' }),
  s('box-heavy-bl', '┗', 'Heavy box up-right', 'box', { hex: 'U+2517' }),
  s('box-heavy-br', '┛', 'Heavy box up-left', 'box', { hex: 'U+251B' }),
  s('box-heavy-h', '━', 'Box heavy horizontal', 'box', { hex: 'U+2501' }),
  s('box-heavy-v', '┃', 'Box heavy vertical', 'box', { hex: 'U+2503' }),

  // --- Expansion: shapes — white/small triangles, bullseye, half-fills ------
  s('shp-tri-wu', '△', 'White triangle up', 'shapes', { hex: 'U+25B3' }),
  s('shp-tri-wd', '▽', 'White triangle down', 'shapes', { hex: 'U+25BD' }),
  s('shp-tri-wr', '▷', 'White triangle right', 'shapes', { hex: 'U+25B7' }),
  s('shp-tri-wl', '◁', 'White triangle left', 'shapes', { hex: 'U+25C1' }),
  s('shp-tri-sr', '▸', 'Small triangle right', 'shapes', { hex: 'U+25B8' }),
  s('shp-tri-sl', '◂', 'Small triangle left', 'shapes', { hex: 'U+25C2' }),
  s('shp-bullseye', '◎', 'Bullseye', 'shapes', { hex: 'U+25CE' }),
  s('shp-half-l', '◐', 'Circle left half black', 'shapes', { hex: 'U+25D0' }),
  s('shp-half-r', '◑', 'Circle right half black', 'shapes', { hex: 'U+25D1' }),

  // --- Expansion: checks — ballot X family ----------------------------------
  s('chk-x2', '✗', 'Ballot X', 'checks', { hex: 'U+2717' }),
  s('chk-heavy-x2', '✘', 'Heavy ballot X', 'checks', { hex: 'U+2718' }),
  s('chk-ballot-x', '☒', 'Ballot box with X', 'checks', { hex: 'U+2612' }),

  // --- Expansion: stars — dingbat starbursts ---------------------------------
  s('st-6', '✶', 'Six-pointed star', 'stars', { hex: 'U+2736' }),
  s('st-heavy-8', '✸', 'Heavy eight-pointed star', 'stars', { hex: 'U+2738' }),
  s('st-12', '✹', 'Twelve-pointed star', 'stars', { hex: 'U+2739' }),
  s('st-16', '✺', 'Sixteen-pointed asterisk', 'stars', { hex: 'U+273A' }),
  s('st-teardrop', '✻', 'Teardrop-spoked asterisk', 'stars', { hex: 'U+273B' }),

  // --- Expansion: finance — world currencies ---------------------------------
  s('fin-inr', '₹', 'Rupee', 'finance', { hex: 'U+20B9' }),
  s('fin-krw', '₩', 'Won', 'finance', { hex: 'U+20A9' }),
  s('fin-rub', '₽', 'Ruble', 'finance', { hex: 'U+20BD' }),
  s('fin-try', '₺', 'Turkish lira', 'finance', { hex: 'U+20BA' }),
  s('fin-uah', '₴', 'Hryvnia', 'finance', { hex: 'U+20B4' }),
  s('fin-thb', '฿', 'Baht', 'finance', { hex: 'U+0E3F' }),
  s('fin-vnd', '₫', 'Dong', 'finance', { hex: 'U+20AB' }),
  s('fin-ils', '₪', 'New sheqel', 'finance', { hex: 'U+20AA' }),
  s('fin-ngn', '₦', 'Naira', 'finance', { hex: 'U+20A6' }),
  s('fin-php', '₱', 'Peso', 'finance', { hex: 'U+20B1' }),
  s('fin-crc', '₡', 'Colón', 'finance', { hex: 'U+20A1' }),
  s('fin-florin', 'ƒ', 'Florin', 'finance', { hex: 'U+0192' }),

  // --- Expansion: text — dashes, quotes, reference marks ----------------------
  s('txt-dash-en', '–', 'En dash', 'insert', { hex: 'U+2013' }),
  s('txt-dash-em', '—', 'Em dash', 'insert', { hex: 'U+2014' }),
  s('txt-quote-l', '‘', 'Left single quote', 'insert', { hex: 'U+2018' }),
  s('txt-quote-r', '’', 'Right single quote', 'insert', { hex: 'U+2019' }),
  s('txt-dquote-l', '“', 'Left double quote', 'insert', { hex: 'U+201C' }),
  s('txt-dquote-r', '”', 'Right double quote', 'insert', { hex: 'U+201D' }),
  s('txt-section', '§', 'Section sign', 'insert', { hex: 'U+00A7' }),
  s('txt-pilcrow', '¶', 'Pilcrow', 'insert', { hex: 'U+00B6' }),
  s('txt-dagger', '†', 'Dagger', 'insert', { hex: 'U+2020' }),
  s('txt-dagger-2', '‡', 'Double dagger', 'insert', { hex: 'U+2021' }),
  s('txt-prime', '′', 'Prime', 'insert', { hex: 'U+2032' }),
  s('txt-prime-2', '″', 'Double prime', 'insert', { hex: 'U+2033' }),
  s('txt-per-mille', '‰', 'Per mille', 'insert', { hex: 'U+2030' }),
  s('txt-tm', '™', 'Trade mark', 'insert', { hex: 'U+2122' }),

  // --- Expansion: math — logic, sets, calculus -------------------------------
  s('m-forall', '∀', 'For all', 'math', { hex: 'U+2200' }),
  s('m-exists', '∃', 'There exists', 'math', { hex: 'U+2203' }),
  s('m-not', '¬', 'Not', 'math', { hex: 'U+00AC' }),
  s('m-and', '∧', 'Logical and', 'math', { hex: 'U+2227' }),
  s('m-or', '∨', 'Logical or', 'math', { hex: 'U+2228' }),
  s('m-oplus', '⊕', 'Circled plus', 'math', { hex: 'U+2295' }),
  s('m-elem', '∈', 'Element of', 'math', { hex: 'U+2208' }),
  s('m-notin', '∉', 'Not an element of', 'math', { hex: 'U+2209' }),
  s('m-subseteq', '⊆', 'Subset or equal', 'math', { hex: 'U+2286' }),
  s('m-supseteq', '⊇', 'Superset or equal', 'math', { hex: 'U+2287' }),
  s('m-union', '∪', 'Union', 'math', { hex: 'U+222A' }),
  s('m-inter', '∩', 'Intersection', 'math', { hex: 'U+2229' }),
  s('m-emptyset', '∅', 'Empty set', 'math', { hex: 'U+2205' }),
  s('m-sum', '∑', 'Summation', 'math', { hex: 'U+2211' }),
  s('m-prod', '∏', 'Product', 'math', { hex: 'U+220F' }),
  s('m-int', '∫', 'Integral', 'math', { hex: 'U+222B' }),
  s('m-partial', '∂', 'Partial derivative', 'math', { hex: 'U+2202' }),
  s('m-nabla', '∇', 'Nabla', 'math', { hex: 'U+2207' }),
  s('m-prop', '∝', 'Proportional to', 'math', { hex: 'U+221D' }),

  // --- Expansion: Greek — lowercase + common capitals -------------------------
  s('gk-alpha', 'α', 'Alpha', 'greek', { hex: 'U+03B1' }),
  s('gk-beta', 'β', 'Beta', 'greek', { hex: 'U+03B2' }),
  s('gk-gamma', 'γ', 'Gamma', 'greek', { hex: 'U+03B3' }),
  s('gk-delta', 'δ', 'Delta', 'greek', { hex: 'U+03B4' }),
  s('gk-epsilon', 'ε', 'Epsilon', 'greek', { hex: 'U+03B5' }),
  s('gk-zeta', 'ζ', 'Zeta', 'greek', { hex: 'U+03B6' }),
  s('gk-eta', 'η', 'Eta', 'greek', { hex: 'U+03B7' }),
  s('gk-theta', 'θ', 'Theta', 'greek', { hex: 'U+03B8' }),
  s('gk-iota', 'ι', 'Iota', 'greek', { hex: 'U+03B9' }),
  s('gk-kappa', 'κ', 'Kappa', 'greek', { hex: 'U+03BA' }),
  s('gk-lambda', 'λ', 'Lambda', 'greek', { hex: 'U+03BB' }),
  s('gk-mu', 'μ', 'Mu', 'greek', { hex: 'U+03BC' }),
  s('gk-nu', 'ν', 'Nu', 'greek', { hex: 'U+03BD' }),
  s('gk-xi', 'ξ', 'Xi', 'greek', { hex: 'U+03BE' }),
  s('gk-omicron', 'ο', 'Omicron', 'greek', { hex: 'U+03BF' }),
  s('gk-pi', 'π', 'Pi', 'greek', { hex: 'U+03C0' }),
  s('gk-rho', 'ρ', 'Rho', 'greek', { hex: 'U+03C1' }),
  s('gk-sigma', 'σ', 'Sigma', 'greek', { hex: 'U+03C3' }),
  s('gk-final-sigma', 'ς', 'Final sigma', 'greek', { hex: 'U+03C2' }),
  s('gk-tau', 'τ', 'Tau', 'greek', { hex: 'U+03C4' }),
  s('gk-upsilon', 'υ', 'Upsilon', 'greek', { hex: 'U+03C5' }),
  s('gk-phi', 'φ', 'Phi', 'greek', { hex: 'U+03C6' }),
  s('gk-chi', 'χ', 'Chi', 'greek', { hex: 'U+03C7' }),
  s('gk-psi', 'ψ', 'Psi', 'greek', { hex: 'U+03C8' }),
  s('gk-omega', 'ω', 'Omega', 'greek', { hex: 'U+03C9' }),
  s('gk-gamma-uc', 'Γ', 'Gamma (capital)', 'greek', { hex: 'U+0393' }),
  s('gk-delta-uc', 'Δ', 'Delta (capital)', 'greek', { hex: 'U+0394' }),
  s('gk-theta-uc', 'Θ', 'Theta (capital)', 'greek', { hex: 'U+0398' }),
  s('gk-lambda-uc', 'Λ', 'Lambda (capital)', 'greek', { hex: 'U+039B' }),
  s('gk-pi-uc', 'Π', 'Pi (capital)', 'greek', { hex: 'U+03A0' }),
  s('gk-sigma-uc', 'Σ', 'Sigma (capital)', 'greek', { hex: 'U+03A3' }),
  s('gk-phi-uc', 'Φ', 'Phi (capital)', 'greek', { hex: 'U+03A6' }),
  s('gk-omega-uc', 'Ω', 'Omega (capital)', 'greek', { hex: 'U+03A9' }),

  // --- Expansion: Scripts — superscripts, subscripts, vulgar fractions -------
  s('sup-0', '⁰', 'Superscript zero', 'scripts', { hex: 'U+2070' }),
  s('sup-1', '¹', 'Superscript one', 'scripts', { hex: 'U+00B9' }),
  s('sup-2', '²', 'Superscript two', 'scripts', { hex: 'U+00B2' }),
  s('sup-3', '³', 'Superscript three', 'scripts', { hex: 'U+00B3' }),
  s('sup-4', '⁴', 'Superscript four', 'scripts', { hex: 'U+2074' }),
  s('sup-5', '⁵', 'Superscript five', 'scripts', { hex: 'U+2075' }),
  s('sup-6', '⁶', 'Superscript six', 'scripts', { hex: 'U+2076' }),
  s('sup-7', '⁷', 'Superscript seven', 'scripts', { hex: 'U+2077' }),
  s('sup-8', '⁸', 'Superscript eight', 'scripts', { hex: 'U+2078' }),
  s('sup-9', '⁹', 'Superscript nine', 'scripts', { hex: 'U+2079' }),
  s('sup-plus', '⁺', 'Superscript plus', 'scripts', { hex: 'U+207A' }),
  s('sup-minus', '⁻', 'Superscript minus', 'scripts', { hex: 'U+207B' }),
  s('sub-0', '₀', 'Subscript zero', 'scripts', { hex: 'U+2080' }),
  s('sub-1', '₁', 'Subscript one', 'scripts', { hex: 'U+2081' }),
  s('sub-2', '₂', 'Subscript two', 'scripts', { hex: 'U+2082' }),
  s('sub-3', '₃', 'Subscript three', 'scripts', { hex: 'U+2083' }),
  s('sub-4', '₄', 'Subscript four', 'scripts', { hex: 'U+2084' }),
  s('sub-5', '₅', 'Subscript five', 'scripts', { hex: 'U+2085' }),
  s('sub-6', '₆', 'Subscript six', 'scripts', { hex: 'U+2086' }),
  s('sub-7', '₇', 'Subscript seven', 'scripts', { hex: 'U+2087' }),
  s('sub-8', '₈', 'Subscript eight', 'scripts', { hex: 'U+2088' }),
  s('sub-9', '₉', 'Subscript nine', 'scripts', { hex: 'U+2089' }),
  s('frac-half', '½', 'One half', 'scripts', { hex: 'U+00BD' }),
  s('frac-third', '⅓', 'One third', 'scripts', { hex: 'U+2153' }),
  s('frac-two-thirds', '⅔', 'Two thirds', 'scripts', { hex: 'U+2154' }),
  s('frac-quarter', '¼', 'One quarter', 'scripts', { hex: 'U+00BC' }),
  s('frac-three-quarters', '¾', 'Three quarters', 'scripts', { hex: 'U+00BE' }),

  // --- Expansion: misc symbols ------------------------------------------------
  s('sym-zap', '⚡', 'High voltage', 'symbols', { hex: 'U+26A1', monoSafe: false }),
  s('sym-gear', '⚙', 'Gear', 'symbols', { hex: 'U+2699', monoSafe: false }),
  s('sym-note', '♪', 'Eighth note', 'symbols', { hex: 'U+266A', monoSafe: false }),
  s('sym-notes', '♫', 'Beamed eighth notes', 'symbols', { hex: 'U+266B', monoSafe: false }),
  s('sym-hourglass', '⌛', 'Hourglass', 'symbols', { hex: 'U+231B', monoSafe: false }),
];

/**
 * Wrap `inner` in double quotes for Pine source.
 *
 * @param inner Raw text (e.g. a glyph); backslashes and `"` are escaped.
 * @returns A double-quoted Pine string literal.
 */
export function quotePineString(inner: string): string {
  const escaped = inner.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/**
 * Build a ready-to-paste `plotchar` call that draws `char` below the bar.
 *
 * @param char Glyph to plot (quoted with {@link quotePineString}).
 * @returns One Pine statement; the condition is the literal placeholder `cond`.
 */
export function plotcharSnippet(char: string): string {
  return `plotchar(cond, "mark", ${quotePineString(char)}, location.belowbar)`;
}

/**
 * Filter the catalog by free text and optional category / monospace constraints.
 *
 * Matching is case-insensitive across name, id, hex code, notes, and the glyph
 * itself; an empty query keeps everything that passes the other filters.
 */
export function filterPineSymbols(
  query: string,
  opts?: { category?: PineSymbolCategory | 'all'; monoOnly?: boolean },
): PineSymbol[] {
  const q = query.trim().toLowerCase();
  const cat = opts?.category && opts.category !== 'all' ? opts.category : null;
  return PINE_SYMBOLS.filter((sym) => {
    if (cat && sym.category !== cat) return false;
    if (opts?.monoOnly && !sym.monoSafe) return false;
    if (!q) return true;
    return (
      sym.name.toLowerCase().includes(q) ||
      sym.id.toLowerCase().includes(q) ||
      (sym.hex !== undefined && sym.hex.toLowerCase().includes(q)) ||
      (sym.notes !== undefined && sym.notes.toLowerCase().includes(q)) ||
      sym.char.includes(query.trim())
    );
  });
}
