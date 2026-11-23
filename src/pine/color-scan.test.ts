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
import { PINE_LANGUAGE_ID } from '../host/open-chart';
import { PINE_NAMED_COLORS } from './colors';
import {
  PINE_COLORS_LANGUAGE_ID,
  colorFormats,
  colorKey,
  formatReplacement,
  hitsForKey,
  isPineColorsSource,
  parseColorInput,
  parseNamedColor,
  planColorEdits,
  readColorPaneRequest,
  replaceAllColorHits,
  replaceColorHit,
  scanPineColors,
  uniqueColorChips,
} from './color-scan';

/** Two of one color, one of another, and a comment that must not count. */
const FIXTURE = [
  'plot(close, color=#F23645)',
  'plot(open, color=#F23645)',
  '// color.green #112233',
  'plot(high, color=color.blue)',
  '/* color.white #FFFFFF */',
].join('\n');

describe('isPineColorsSource', () => {
  test('language id matches the Pine contribution', () => {
    expect(PINE_COLORS_LANGUAGE_ID).toBe(PINE_LANGUAGE_ID);
    expect(PINE_COLORS_LANGUAGE_ID).toBe('pinescript');
  });

  test('accepts Pine language or a .pine path, not a bare .pyne path', () => {
    expect(isPineColorsSource('pinescript', '/tmp/a.pyne')).toBe(true);
    expect(isPineColorsSource('pine', '/tmp/x.txt')).toBe(true);
    expect(isPineColorsSource('plaintext', '/tmp/a.pine')).toBe(true);
    expect(isPineColorsSource('plaintext', '/tmp/a.PINE')).toBe(true);
    expect(isPineColorsSource('plaintext', '/tmp/a.pyne')).toBe(false);
    expect(isPineColorsSource('markdown', '/tmp/readme.md')).toBe(false);
  });
});

describe('IDE named catalog', () => {
  test('color.red is the Pine hex, not CSS red', () => {
    expect(PINE_NAMED_COLORS.red).toBe('#F23645');
    expect(parseNamedColor('color.red')).toEqual({ r: 0xf2, g: 0x36, b: 0x45, a: 255 });
    expect(parseNamedColor('color.red')).not.toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(colorFormats(parseNamedColor('color.red')!).named).toBe('color.red');
    expect(colorFormats({ r: 255, g: 0, b: 0, a: 255 }).named).toBeNull();
  });

  test('shared gray/grey hex names the first catalog entry', () => {
    expect(colorFormats(parseNamedColor('grey')!).named).toBe('color.gray');
  });

  test('formatReplacement uses the IDE name and falls back to hex', () => {
    expect(formatReplacement(0xf2, 0x36, 0x45, 0, 'named')).toBe('color.red');
    expect(formatReplacement(255, 0, 0, 0, 'named')).toBe('#FF0000');
    expect(formatReplacement(1, 2, 3, 0, 'rgb')).toBe('color.rgb(1, 2, 3)');
    expect(formatReplacement(1, 2, 3, 40, 'rgb')).toBe('color.rgb(1, 2, 3, 40)');
    expect(formatReplacement(1, 2, 3, 40, 'new')).toBe('color.new(#010203, 40)');
    expect(formatReplacement(1, 2, 3, 0, 'hex')).toBe('#010203');
    expect(formatReplacement(1, 2, 3, 40, 'hex')).toBe('color.new(#010203, 40)');
  });
});

describe('scanPineColors', () => {
  test('counts two of one color, one of another, and skips comments', () => {
    const hits = scanPineColors(FIXTURE);
    expect(hits.map((hit) => hit.text)).toEqual(['#F23645', '#F23645', 'color.blue']);
    const chips = uniqueColorChips(hits);
    expect(chips).toHaveLength(2);
    expect(chips[0]?.count).toBe(2);
    expect(chips[0]?.shortLabel).toBe('#F23645');
    expect(chips[0]?.key).toBe(colorKey({ r: 0xf2, g: 0x36, b: 0x45, transp: 0 }));
    expect(chips[1]?.count).toBe(1);
    expect(chips[1]?.text ?? chips[1]?.label).toBe('color.blue');
    expect(chips[1]?.r).toBe(0x29);
    expect(chips[1]?.g).toBe(0x62);
    expect(chips[1]?.b).toBe(0xff);
    expect(hits.some((hit) => hit.text.includes('112233') || hit.text.includes('color.green'))).toBe(false);
    expect(hits.some((hit) => hit.text.includes('color.white') || hit.text.includes('#FFFFFF'))).toBe(false);
  });

  test('scans color.rgb and color.new and does not scan color.rgba', () => {
    const src = 'a = color.rgb(1, 2, 3, 40)\nb = color.new(#010203, 10)\nc = color.rgba(9, 9, 9, 1)\n';
    const hits = scanPineColors(src);
    expect(hits.map((hit) => hit.kind).sort()).toEqual(['hex', 'new', 'rgb']);
    expect(hits.some((hit) => hit.text.includes('rgba'))).toBe(false);
    expect(hits.find((hit) => hit.kind === 'rgb')?.transp).toBe(40);
    expect(hits.find((hit) => hit.kind === 'new')?.transp).toBe(10);
  });

  test('parseColorInput accepts the forms the text field must', () => {
    expect(parseColorInput('#f00')).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(parseColorInput('color.rgb(10, 20, 30)')).toMatchObject({ r: 10, g: 20, b: 30, a: 255 });
    expect(parseColorInput('color.new(color.red, 25)')?.a).toBeLessThan(255);
    expect(parseColorInput('rgba(1, 2, 3, 0.5)')?.a).toBe(128);
    expect(parseColorInput('nope')).toBeNull();
  });
});

describe('replace helpers', () => {
  test('replaceColorHit and replaceAllColorHits keep the comment', () => {
    const hits = scanPineColors(FIXTURE);
    const one = hits[0]!;
    expect(replaceColorHit(FIXTURE, one, 'color.red').startsWith('plot(close, color=color.red)')).toBe(true);
    const reds = hitsForKey(hits, colorKey({ r: 0xf2, g: 0x36, b: 0x45, transp: 0 }));
    expect(reds).toHaveLength(2);
    const next = replaceAllColorHits(FIXTURE, reds, 'color.red');
    expect(next.match(/color\.red/g)?.length).toBe(2);
    expect(next).toContain('// color.green #112233');
    expect(next).toContain('color.blue');
    expect(next).not.toContain('#F23645');
  });

  test('planColorEdits drops a nested hit so ranges do not overlap', () => {
    const src = 'color.new(#F23645, 0)';
    const hits = scanPineColors(src);
    expect(hits.length).toBeGreaterThan(1);
    const plan = planColorEdits(
      src,
      hits.map((hit) => ({ from: hit.from, to: hit.to, expected: hit.text })),
      'color.red',
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.edits).toHaveLength(1);
    expect(plan.edits[0]?.from).toBe(0);
    expect(src.slice(plan.edits[0]!.from, plan.edits[0]!.to)).toBe('color.new(#F23645, 0)');
  });

  test('planColorEdits rejects a stale span', () => {
    const plan = planColorEdits('color.red', [{ from: 0, to: 5, expected: 'color.blue' }], '#000');
    expect(plan).toEqual({ ok: false, reason: 'stale' });
  });
});

describe('readColorPaneRequest', () => {
  test('accepts a replace message and rejects junk', () => {
    expect(
      readColorPaneRequest({
        type: 'replace',
        uri: 'file:///a.pine',
        key: '242,54,69,0',
        from: 0,
        to: 7,
        expected: '#F23645',
        r: 242,
        g: 54,
        b: 69,
        transp: 0,
        style: 'hex',
      })?.type,
    ).toBe('replace');
    expect(readColorPaneRequest({ type: 'jump', uri: 'file:///a.pine', from: 1, to: 2, expected: 'x' })?.type).toBe(
      'jump',
    );
    expect(readColorPaneRequest({ type: 'replace', uri: '', from: 0, to: 1, expected: 'a' })).toBeNull();
    expect(readColorPaneRequest({ type: 'nope' })).toBeNull();
    expect(readColorPaneRequest(null)).toBeNull();
  });
});
