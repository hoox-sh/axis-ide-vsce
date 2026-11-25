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
import { PREVIEW_CSS, PREVIEW_PANEL_TITLE } from './theme';

describe('PREVIEW_CSS', () => {
  test('declares the spec §4.4 token set', () => {
    for (const token of [
      '--pv-font:',
      '--pv-font-mono:',
      '--pv-body: 18px',
      '--pv-leading: 28px',
      '--pv-measure: 800px',
      '--pv-bg: #ffffff',
      '--pv-link: #2962ff',
      '--pv-code: 16px',
      '--pv-code-leading: 24px',
    ]) {
      expect(PREVIEW_CSS).toContain(token);
    }
  });

  test('has a dark token set via body.vscode-dark and prefers-color-scheme', () => {
    expect(PREVIEW_CSS).toContain('body.vscode-dark');
    expect(PREVIEW_CSS).toContain('@media (prefers-color-scheme: dark)');
    expect(PREVIEW_CSS).toContain('--pv-bg: #000000');
  });

  test('declares color-scheme and never loads remote assets', () => {
    expect(PREVIEW_CSS).toContain('color-scheme: light dark');
    expect(PREVIEW_CSS).not.toContain('@font-face');
    expect(PREVIEW_CSS).not.toContain('@import');
    expect(PREVIEW_CSS).not.toContain('url(');
    expect(PREVIEW_CSS).not.toContain('http');
    expect(PREVIEW_CSS.toLowerCase()).not.toContain('tradingview.com');
  });

  test('visible focus indicator and forced-colors borders', () => {
    expect(PREVIEW_CSS).toContain(':focus-visible');
    expect(PREVIEW_CSS).toContain('@media (forced-colors: active)');
    expect(PREVIEW_CSS).toContain('outline: 2px solid');
  });

  test('uses system/open font stack only (no proprietary fonts)', () => {
    expect(PREVIEW_CSS).toContain('-apple-system');
    expect(PREVIEW_CSS).not.toContain('Trebuchet');
    expect(PREVIEW_CSS).not.toContain('Circular');
  });

  test('panel title is stable', () => {
    expect(PREVIEW_PANEL_TITLE).toBe('Preview Post');
  });
});
