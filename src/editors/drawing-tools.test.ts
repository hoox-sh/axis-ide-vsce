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
import { createDrawingPlacer, DRAWING_TOOLS } from '../../webview/chart/src/drawings';

const P1 = { time: 100, price: 10 };
const P2 = { time: 200, price: 20 };

describe('drawing placer', () => {
  test('every advertised tool is selectable and clears on null', () => {
    const placer = createDrawingPlacer();
    for (const tool of DRAWING_TOOLS) {
      placer.setTool(tool);
      expect(placer.tool).toBe(tool);
    }
    placer.setTool(null);
    expect(placer.tool).toBeNull();
    placer.setTool('bogus-tool');
    expect(placer.tool).toBeNull();
  });

  test('two-click tools commit on the second click and keep the tool active', () => {
    for (const tool of ['trendline', 'ray', 'rect', 'arrow', 'ellipse'] as const) {
      const placer = createDrawingPlacer();
      placer.setTool(tool);
      expect(placer.onClick(P1)).toBeNull();
      expect(placer.getDraft()).toEqual(P1);
      const committed = placer.onClick(P2);
      expect(committed?.tool).toBe(tool);
      expect(committed?.points).toEqual([P1, P2]);
      expect(placer.getDraft()).toBeNull();
      expect(placer.tool).toBe(tool);
    }
  });

  test('one-click tools commit immediately with a single point', () => {
    for (const tool of ['hline', 'vline'] as const) {
      const placer = createDrawingPlacer();
      placer.setTool(tool);
      const committed = placer.onClick(P1);
      expect(committed?.tool).toBe(tool);
      expect(committed?.points).toEqual([P1]);
      expect(placer.getDraft()).toBeNull();
    }
  });

  test('switching tools drops the in-flight draft', () => {
    const placer = createDrawingPlacer();
    placer.setTool('trendline');
    placer.onClick(P1);
    expect(placer.getDraft()).toEqual(P1);
    placer.setTool('rect');
    expect(placer.getDraft()).toBeNull();
    expect(placer.tool).toBe('rect');
  });

  test('text tool never commits via the placer (inline editor commits it)', () => {
    const placer = createDrawingPlacer();
    placer.setTool('text');
    expect(placer.onClick(P1)).toBeNull();
    expect(placer.onClick(P2)).toBeNull();
  });

  test('no active tool swallows clicks', () => {
    const placer = createDrawingPlacer();
    expect(placer.onClick(P1)).toBeNull();
  });

  test('resetDraft clears an in-flight two-click draft', () => {
    const placer = createDrawingPlacer();
    placer.setTool('ray');
    placer.onClick(P1);
    placer.resetDraft();
    expect(placer.getDraft()).toBeNull();
    expect(placer.onClick(P2)).toBeNull();
  });
});
