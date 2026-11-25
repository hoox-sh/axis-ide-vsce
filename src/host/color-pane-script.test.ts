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
import { PINE_NAMED_COLORS } from '../pine/colors';
import { colorFormats, formatReplacement, parseColorInput, type ColorOutStyle } from '../pine/color-scan';
import { colorToolsBootJs, colorToolsLibJs, embedJsonForScript } from './color-pane-script';

type ClientApi = {
  parseColorInput: (raw: string) => { r: number; g: number; b: number; a: number } | null;
  formatReplacement: (r: number, g: number, b: number, transp: number, style: ColorOutStyle) => string;
  colorFormats: (c: { r: number; g: number; b: number; a: number }) => { named: string | null; hex6: string; pineRgb: string };
};

function clientApi(): ClientApi {
  const source = `var NAMED = ${JSON.stringify(PINE_NAMED_COLORS)};\n${colorToolsLibJs()}\nreturn { parseColorInput, formatReplacement, colorFormats };`;
  return new Function(source)() as ClientApi;
}

describe('color tools webview lib', () => {
  const api = clientApi();
  const samples = [
    '#F23645',
    '#f00',
    '#F2364580',
    'color.red',
    'color.RED',
    'red',
    'color.rgb(1, 2, 3)',
    'color.rgb(1, 2, 3, 40)',
    'color.new(#2962FF, 25)',
    'color.new(color.red, 10)',
    'rgba(1, 2, 3, 0.5)',
    'rgb(1, 2, 3)',
    'nope',
    '',
  ];

  test('parseColorInput matches the IDE scanner, including color.red', () => {
    for (const sample of samples) {
      expect(api.parseColorInput(sample), sample).toEqual(parseColorInput(sample));
    }
    expect(api.parseColorInput('color.red')).toEqual({ r: 0xf2, g: 0x36, b: 0x45, a: 255 });
    expect(api.colorFormats(api.parseColorInput('color.red')!).named).toBe('color.red');
    expect(api.colorFormats({ r: 255, g: 0, b: 0, a: 255 }).named).toBeNull();
  });

  test('formatReplacement matches the host for each write-as style', () => {
    const styles: ColorOutStyle[] = ['hex', 'rgb', 'new', 'named'];
    const drafts = [
      [0xf2, 0x36, 0x45, 0],
      [1, 2, 3, 0],
      [1, 2, 3, 40],
      [255, 0, 0, 0],
    ];
    for (const [r, g, b, transp] of drafts) {
      for (const style of styles) {
        expect(api.formatReplacement(r!, g!, b!, transp!, style)).toBe(formatReplacement(r!, g!, b!, transp!, style));
      }
    }
    const host = colorFormats({ r: 0xf2, g: 0x36, b: 0x45, a: 255 });
    const web = api.colorFormats({ r: 0xf2, g: 0x36, b: 0x45, a: 255 });
    expect(web.hex6).toBe(host.hex6);
    expect(web.pineRgb).toBe(host.pineRgb);
  });

  test('boot keeps listbox Home/End and skips unchanged swatch CSS writes', () => {
    const boot = colorToolsBootJs();
    expect(boot).toContain("event.key === 'Home'");
    expect(boot).toContain("event.key === 'End'");
    expect(boot).toContain('paintDraftCss');
    expect(boot).toContain('sameChipSet');
    expect(boot).toContain('styleEl.textContent === next');
    expect(boot).toContain('chip-mark');
    expect(boot).not.toContain('innerHTML');
  });

  test('embedJsonForScript cannot close the script tag', () => {
    const encoded = embedJsonForScript({ text: '</script><img src=x onerror=alert(1)>' });
    expect(encoded).not.toContain('<');
    expect(encoded).not.toContain('>');
    expect(JSON.parse(encoded).text).toBe('</script><img src=x onerror=alert(1)>');
  });
});
