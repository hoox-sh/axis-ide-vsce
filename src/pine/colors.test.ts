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
  PINE_COLOR_LIST,
  PINE_NAMED_COLORS,
  alphaToTransp,
  clampByte,
  clampTransp,
  pineNamedColorHex,
  rgbaFromChannels,
  toCssRgba,
  toHex6,
  toHex8,
  toPineNew,
  toPineRgb,
  transpToAlpha,
} from './colors';

describe('PINE_NAMED_COLORS (Pine v6 values, mirrors pynescript)', () => {
  test('carries the Pine v6 values from the engine table', () => {
    expect(PINE_NAMED_COLORS.red).toBe('#F23645');
    expect(PINE_NAMED_COLORS.green).toBe('#22AB94');
    expect(PINE_NAMED_COLORS.blue).toBe('#2962FF');
    expect(PINE_NAMED_COLORS.gray).toBe('#787B86');
    expect(PINE_NAMED_COLORS.grey).toBe('#787B86');
    expect(PINE_NAMED_COLORS.aqua).toBe('#00BCD4');
  });

  test('every value is uppercase #RRGGBB', () => {
    for (const [name, hex] of Object.entries(PINE_NAMED_COLORS)) {
      expect(hex, name).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  test('PINE_COLOR_LIST preserves table order and name/hex pairing', () => {
    expect(PINE_COLOR_LIST.map((c) => c.name)).toEqual(Object.keys(PINE_NAMED_COLORS));
    for (const entry of PINE_COLOR_LIST) {
      expect(PINE_NAMED_COLORS[entry.name]).toBe(entry.hex);
    }
  });

  test('pineNamedColorHex resolves names and color.-prefixed constants', () => {
    expect(pineNamedColorHex('red')).toBe('#F23645');
    expect(pineNamedColorHex('color.red')).toBe('#F23645');
    expect(pineNamedColorHex('  RED ')).toBe('#F23645');
    expect(pineNamedColorHex('notacolor')).toBeUndefined();
  });
});

describe('clamp helpers', () => {
  test('clampByte clamps and rounds; non-finite becomes 0', () => {
    expect(clampByte(-3)).toBe(0);
    expect(clampByte(300)).toBe(255);
    expect(clampByte(127.6)).toBe(128);
    expect(clampByte(Number.NaN)).toBe(0);
    expect(clampByte(Number.POSITIVE_INFINITY)).toBe(0);
  });

  test('clampTransp clamps 0-100 and rounds', () => {
    expect(clampTransp(-1)).toBe(0);
    expect(clampTransp(101)).toBe(100);
    expect(clampTransp(33.6)).toBe(34);
    expect(clampTransp(Number.NaN)).toBe(0);
  });
});

describe('transparency <-> alpha', () => {
  test('round-trips at the extremes', () => {
    expect(transpToAlpha(0)).toBe(255);
    expect(transpToAlpha(100)).toBe(0);
    expect(alphaToTransp(255)).toBe(0);
    expect(alphaToTransp(0)).toBe(100);
  });

  test('round-trips within rounding error', () => {
    for (const t of [10, 25, 50, 75, 90]) {
      expect(Math.abs(alphaToTransp(transpToAlpha(t)) - t)).toBeLessThanOrEqual(1);
    }
  });
});

describe('color builders', () => {
  test('rgbaFromChannels clamps channels', () => {
    expect(rgbaFromChannels(300, -2, 12.4)).toEqual({ r: 255, g: 0, b: 12, a: 255 });
  });

  test('toHex6 / toHex8 upper-case', () => {
    expect(toHex6({ r: 0xf2, g: 0x36, b: 0x45 })).toBe('#F23645');
    expect(toHex8({ r: 0, g: 0, b: 0, a: 255 })).toBe('#000000FF');
    expect(toHex8({ r: 0, g: 0, b: 0, a: 0 })).toBe('#00000000');
  });

  test('toCssRgba normalizes alpha to 0-1 with 3 decimals', () => {
    expect(toCssRgba({ r: 1, g: 2, b: 3, a: 255 })).toBe('rgba(1, 2, 3, 1)');
    expect(toCssRgba({ r: 1, g: 2, b: 3, a: 128 })).toBe('rgba(1, 2, 3, 0.502)');
  });

  test('toPineRgb omits transp unless needed; emits 0-100 transp', () => {
    expect(toPineRgb({ r: 242, g: 54, b: 69, a: 255 })).toBe('color.rgb(242, 54, 69)');
    expect(toPineRgb({ r: 242, g: 54, b: 69, a: 255 }, true)).toBe('color.rgb(242, 54, 69, 0)');
    expect(toPineRgb({ r: 242, g: 54, b: 69, a: 128 })).toBe('color.rgb(242, 54, 69, 50)');
  });

  test('toPineNew drops redundant transp=0 and uppercases the base', () => {
    expect(toPineNew('#f23645', 0)).toBe('#F23645');
    expect(toPineNew('#f23645', 80)).toBe('color.new(#F23645, 80)');
    expect(toPineNew('#F23645', 150)).toBe('color.new(#F23645, 100)');
  });
});
