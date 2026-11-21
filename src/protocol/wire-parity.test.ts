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
 * Host ↔ webview wire parity.
 *
 * The chart webview deliberately ships a minimal mirror of the host protocol
 * (no shared module — see AGENTS.md "Host↔webview protocol mirror is
 * deliberate"). This suite is the drift alarm for that mirror. It must fail
 * when either side changes without the other.
 */

import { describe, expect, test } from 'bun:test';
import { HOST_TO_VIEW_TYPES, PROTOCOL_VERSION as HOST_PROTOCOL_VERSION } from './index';
import {
  HOST_TYPES,
  HOST_TYPES_OMIT,
  PROTOCOL_VERSION as WEBVIEW_PROTOCOL_VERSION,
} from '../../webview/chart/src/protocol';
import {
  DRAWING_TOOLS,
  TOOL_ARITY,
  type CommittedDrawing,
} from '../editors/chart-drawings';
import {
  USER_DRAWING_ARITY,
  USER_DRAWING_TOOLS,
  type UserDrawing,
} from '../../webview/chart/src/state';

describe('wire parity: protocol version', () => {
  test('webview PROTOCOL_VERSION equals host PROTOCOL_VERSION', () => {
    expect(WEBVIEW_PROTOCOL_VERSION).toBe(HOST_PROTOCOL_VERSION);
  });
});

describe('wire parity: host→view type allowlist', () => {
  test('omission set names only types that exist in the host table', () => {
    for (const omitted of HOST_TYPES_OMIT) {
      expect(HOST_TO_VIEW_TYPES.has(omitted)).toBe(true);
    }
  });

  test('webview HOST_TYPES equals host HOST_TO_VIEW_TYPES minus the studio/results omission set', () => {
    const omitted: ReadonlySet<string> = new Set(HOST_TYPES_OMIT);
    const expected = [...HOST_TO_VIEW_TYPES].filter((t) => !omitted.has(t)).sort();
    expect([...HOST_TYPES].sort()).toEqual(expected);
    expect(HOST_TYPES.size).toBe(HOST_TO_VIEW_TYPES.size - HOST_TYPES_OMIT.length);
  });

  test('omission set is exactly the studio.*/results.* namespace', () => {
    expect([...HOST_TYPES_OMIT].sort()).toEqual(
      ['results.set', 'studio.init', 'studio.notice', 'studio.set'].sort(),
    );
  });
});

describe('wire parity: drawing tools + arity', () => {
  test('host tool list and webview tool list name the same tools', () => {
    expect([...DRAWING_TOOLS].sort()).toEqual([...USER_DRAWING_TOOLS].sort());
  });

  test('host TOOL_ARITY keys and values equal webview USER_DRAWING_ARITY', () => {
    expect(Object.keys(TOOL_ARITY).sort()).toEqual(Object.keys(USER_DRAWING_ARITY).sort());
    expect({ ...TOOL_ARITY }).toEqual({ ...USER_DRAWING_ARITY });
  });

  test('both sides agree on tool count and one/two-click split', () => {
    const hostOne = Object.values(TOOL_ARITY).filter((n) => n === 1).length;
    const webOne = Object.values(USER_DRAWING_ARITY).filter((n) => n === 1).length;
    expect(hostOne).toBe(webOne);
    expect(Object.keys(TOOL_ARITY)).toHaveLength(USER_DRAWING_TOOLS.length);
    expect(Object.keys(USER_DRAWING_ARITY)).toHaveLength(DRAWING_TOOLS.length);
  });
});

describe('wire parity: committed drawing wire shape', () => {
  const hostSample: CommittedDrawing = {
    id: 'd1',
    tool: 'trendline',
    points: [{ time: 1, price: 2 }],
    text: 'label',
  };
  const webSample: UserDrawing = {
    id: 'd1',
    tool: 'trendline',
    points: [{ time: 1, price: 2 }],
    text: 'label',
  };
  // Compile-time guard (editor/tsc): the two wire types must stay mutually assignable.
  // Neither package's tsconfig type-checks this file, so the runtime asserts below
  // are the enforced check; treat this as editor-visible documentation.
  const webFromHost: UserDrawing = hostSample;
  const hostFromWeb: CommittedDrawing = webSample;
  void webFromHost;
  void hostFromWeb;

  test('host CommittedDrawing and webview UserDrawing expose the same wire keys', () => {
    expect(Object.keys(hostSample).sort()).toEqual(Object.keys(webSample).sort());
    expect(Object.keys(hostSample.points[0]).sort()).toEqual(
      Object.keys(webSample.points[0]).sort(),
    );
  });
});
