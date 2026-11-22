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
 * Pine `color.*` reference data + helpers.
 *
 * The runtime implementation of `color.*` lives in the engine (pynescript
 * `builtins/color.py`); this module is the host-side mirror used by the
 * Glyphs tab color reference and by tests. Named colors use the Pine v6
 * values from the engine's `_NAMED_COLORS` table — these intentionally differ
 * from CSS keywords (e.g. Pine `color.red` is #F23645, not #FF0000).
 *
 * Pure data + math — safe to import from the chart webview (no Node APIs).
 */

/** One Pine named color: the constant suffix (`color.<name>`) and its hex. */
export interface PineNamedColor {
  /** Pine constant suffix, e.g. `red` for `color.red`. */
  readonly name: string;
  /** Uppercase `#RRGGBB` (opaque, alpha is applied via `color.new`/`color.rgb`). */
  readonly hex: string;
  /** Short hue note for the reference grid. */
  readonly note?: string;
}

/**
 * Pine v6 named colors, mirroring pynescript `_NAMED_COLORS`.
 * Key order matches the engine table.
 */
export const PINE_NAMED_COLORS: Readonly<Record<string, string>> = {
  red: '#F23645',
  green: '#22AB94',
  blue: '#2962FF',
  black: '#000000',
  white: '#FFFFFF',
  gray: '#787B86',
  grey: '#787B86',
  orange: '#FF6D00',
  purple: '#7B1FA2',
  yellow: '#FDD835',
  aqua: '#00BCD4',
  fuchsia: '#E040FB',
  lime: '#00E676',
  maroon: '#880E4F',
  navy: '#311B92',
  olive: '#808000',
  silver: '#B2B5BE',
  teal: '#089981',
};

/** Ordered list form of {@link PINE_NAMED_COLORS} for reference UIs. */
export const PINE_COLOR_LIST: readonly PineNamedColor[] = Object.entries(
  PINE_NAMED_COLORS,
).map(([name, hex]) => ({ name, hex }));

/** Normalized RGBA (channels 0–255). */
export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Clamp to an integer channel 0–255; non-finite input becomes 0. */
export function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** Clamp a Pine transparency value to an integer 0–100. */
export function clampTransp(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Alpha 0–255 from Pine transparency 0–100 (0 = opaque). */
export function transpToAlpha(transp: number): number {
  return clampByte(255 * (1 - clampTransp(transp) / 100));
}

/** Pine transparency 0–100 from alpha 0–255. */
export function alphaToTransp(alpha: number): number {
  return clampTransp(100 * (1 - clampByte(alpha) / 255));
}

/** Clamp channels into 0–255 and build a normalized RGBA value. */
export function rgbaFromChannels(r: number, g: number, b: number, a = 255): RgbaColor {
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: clampByte(a) };
}

/** `#RRGGBB` (alpha ignored). */
export function toHex6(c: RgbaColor | { r: number; g: number; b: number }): string {
  const r = clampByte(c.r);
  const g = clampByte(c.g);
  const b = clampByte(c.b);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

/** `#RRGGBBAA`. */
export function toHex8(c: RgbaColor): string {
  return `${toHex6(c)}${clampByte(c.a).toString(16).padStart(2, '0').toUpperCase()}`;
}

/** CSS `rgba()` for previews (alpha 0–1, rounded to 3 decimals). */
export function toCssRgba(c: RgbaColor): string {
  const a = Math.round((clampByte(c.a) / 255) * 1000) / 1000;
  return `rgba(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)}, ${a})`;
}

/**
 * Pine source for an `color.rgb(...)` call. Emits the 4th `transp` argument
 * only when `withTransp` is set or alpha is not fully opaque.
 */
export function toPineRgb(c: RgbaColor, withTransp = false): string {
  if (withTransp || c.a < 255) {
    return `color.rgb(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)}, ${alphaToTransp(c.a)})`;
  }
  return `color.rgb(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)})`;
}

/**
 * Pine source for `color.new(base, transp)`.
 * Emits the bare base when `transp` is 0 (Pine semantics: `color.new(x, 0) == x`).
 */
export function toPineNew(baseHex: string, transp: number): string {
  const t = clampTransp(transp);
  const base = baseHex.toUpperCase();
  return t === 0 ? base : `color.new(${base}, ${t})`;
}

/** Resolve a Pine named-color constant (`color.red`) to its `#RRGGBB`, else undefined. */
export function pineNamedColorHex(name: string): string | undefined {
  const key = name.trim().toLowerCase().replace(/^color\./, '');
  return PINE_NAMED_COLORS[key];
}
