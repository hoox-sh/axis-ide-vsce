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
 * Colors pane composer. Markup, CSS, and the copy listener live next to
 * this file. Swatch colors are nonce'd stylesheet rules, never inline
 * style attributes.
 */

import {
  PINE_COLOR_LIST,
  PINE_NAMED_COLORS,
  clampByte,
  toHex6,
  transpToAlpha,
} from '../pine/colors';
import {
  colorFormats,
  formatReplacement,
  scanPineColors,
  styleFromColorKind,
  uniqueColorChips,
  type ColorOutStyle,
  type PineColorHit,
  type UniqueColorChip,
} from '../pine/color-scan';
import { nonce as sanitizeNonce } from './html';
import { colorToolsScript } from './color-pane-script';
import { COLORS_PANE_CSS } from './color-pane-css';
import { colorPaneCopyListenerJs } from './color-pane-copy';
import {
  renderColorChipButton,
  renderColorsPaneMain,
  renderFormatButtons,
  renderNamedColorButton,
  renderWriteRadio,
} from './color-pane-markup';

export { renderColorChipButton } from './color-pane-markup';
export { COLORS_PANE_CSS } from './color-pane-css';

function swatchBackground(r: number, g: number, b: number, transp: number): string {
  const alpha = Math.round((transpToAlpha(transp) / 255) * 1000) / 1000;
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${alpha})`;
}

type Seed = {
  r: number;
  g: number;
  b: number;
  transp: number;
  text: string;
  style: ColorOutStyle;
  hit: PineColorHit | null;
  count: number;
};

function seedFor(chips: readonly UniqueColorChip[]): Seed {
  const chip = chips[0];
  if (!chip) {
    return { r: 0, g: 0, b: 0, transp: 0, text: '', style: 'hex', hit: null, count: 0 };
  }
  let style = styleFromColorKind(chip.first.kind);
  const formats = colorFormats({
    r: chip.r,
    g: chip.g,
    b: chip.b,
    a: transpToAlpha(chip.transp),
  });
  if (style === 'named' && !formats.named) style = 'hex';
  return {
    r: chip.r,
    g: chip.g,
    b: chip.b,
    transp: chip.transp,
    text: toHex6({ r: chip.r, g: chip.g, b: chip.b }),
    style,
    hit: chip.first,
    count: chip.count,
  };
}

/** Head CSS plus body for the Colors pane. `source` empty means no script scan. */
export function buildColorsPane(nonce: string, source = '', uri = ''): { css: string; body: string } {
  const safeNonce = sanitizeNonce(nonce);
  const hits = source ? scanPineColors(source) : [];
  const chips = uniqueColorChips(hits);
  const seed = seedFor(chips);
  const formats = colorFormats({
    r: seed.r,
    g: seed.g,
    b: seed.b,
    a: transpToAlpha(seed.transp),
  });
  const replacement = formatReplacement(seed.r, seed.g, seed.b, seed.transp, seed.style);
  const pickerValue = toHex6({ r: seed.r, g: seed.g, b: seed.b }).toLowerCase();

  const namedSwatchCss = PINE_COLOR_LIST.map((entry, i) => {
    const hex = /^#[0-9a-fA-F]{6}$/.test(entry.hex) ? entry.hex : '#000000';
    return `.sw-${i} { background: ${hex}; }`;
  }).join('\n');
  const chipRules = chips
    .map((chip, i) => `.csw-${i}{background:${swatchBackground(chip.r, chip.g, chip.b, chip.transp)}}`)
    .join('\n');
  const draftRule = `.draft-swatch{background:${swatchBackground(seed.r, seed.g, seed.b, seed.transp)}}`;

  const chipHtml = chips.map((chip, i) => renderColorChipButton(chip, i, i === 0)).join('');
  const hitCount = hits.length;
  const summary = `${chips.length} unique · ${hitCount} hit${hitCount === 1 ? '' : 's'}`;
  const namedHtml = PINE_COLOR_LIST.map((entry, i) => renderNamedColorButton(entry.name, i)).join('');
  const writeHtml = [
    renderWriteRadio('write-hex', 'hex', 'Hex', seed.style === 'hex', false),
    renderWriteRadio('write-rgb', 'rgb', 'color.rgb', seed.style === 'rgb', false),
    renderWriteRadio('write-new', 'new', 'color.new', seed.style === 'new', false),
    renderWriteRadio('write-named', 'named', 'Named', seed.style === 'named', !formats.named),
  ].join('\n');

  const script = colorToolsScript(PINE_NAMED_COLORS, { uri, hits, chips });
  const bootHtml = `<style nonce="${safeNonce}" id="color-chip-css">${chipRules}</style>
<style nonce="${safeNonce}" id="color-draft-css">${draftRule}</style>
<script nonce="${safeNonce}">${script}\n${colorPaneCopyListenerJs()}</script>`;

  const body = renderColorsPaneMain({
    summary,
    chipsHidden: chips.length === 0,
    emptyHidden: chips.length !== 0,
    chipHtml,
    pickerValue,
    seedText: seed.text,
    transp: seed.transp,
    writeHtml,
    replacement,
    replaceLabel: seed.hit ? `Replace L${seed.hit.line}` : 'Replace',
    replaceDisabled: !seed.hit,
    replaceAllHidden: seed.count <= 1,
    replaceAllCount: seed.count,
    jumpHidden: !seed.hit,
    jumpLabel: seed.hit ? `Jump L${seed.hit.line}` : 'Jump',
    formatsHtml: renderFormatButtons(formats),
    namedHtml,
    bootHtml,
  });

  return { css: `${COLORS_PANE_CSS}\n${namedSwatchCss}\n`, body };
}
