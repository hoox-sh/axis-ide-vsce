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
import { MAX_LOG_LINES, MAX_LOG_MESSAGE, normalizeRunLogs } from './run-logs';

describe('normalizeRunLogs', () => {
  test('returns undefined for non-arrays (caller omits the wire key)', () => {
    expect(normalizeRunLogs(undefined)).toBeUndefined();
    expect(normalizeRunLogs(null)).toBeUndefined();
    expect(normalizeRunLogs('log')).toBeUndefined();
    expect(normalizeRunLogs({ level: 'info' })).toBeUndefined();
    expect(normalizeRunLogs(42)).toBeUndefined();
  });

  test('empty array is meaningful — passes through as []', () => {
    expect(normalizeRunLogs([])).toEqual([]);
  });

  test('string entries become info lines, trimmed and capped', () => {
    const long = 'y'.repeat(MAX_LOG_MESSAGE + 100);
    const out = normalizeRunLogs(['  hello  ', long, '   ']);
    expect(out).toHaveLength(2);
    expect(out?.[0]).toEqual({ level: 'info', message: 'hello' });
    expect(out?.[1]?.message).toHaveLength(MAX_LOG_MESSAGE);
  });

  test('object entries: level synonyms, msg/text fallbacks, bar/time passthrough', () => {
    const out = normalizeRunLogs([
      { level: 'warning', message: 'a' },
      { severity: 'fatal', msg: 'b' },
      { level: 'CRITICAL', text: 'c' },
      { level: 'err', message: 'd' },
      { level: 'weird', message: 'e' },
      { message: 'f', bar: 7, time: 1700000000000 },
      { message: 'g', bar_index: 3, bar_time: 1700000001000 },
      { message: 'h', barIndex: '11', ts: '1700000002000' },
    ]);
    expect(out?.map((l) => l.level)).toEqual([
      'warn',
      'error',
      'error',
      'error',
      'info',
      'info',
      'info',
      'info',
    ]);
    expect(out?.[5]).toMatchObject({ bar: 7, time: 1700000000000 });
    expect(out?.[6]).toMatchObject({ bar: 3, time: 1700000001000 });
    // String numbers are accepted for bar/time (engines vary).
    expect(out?.[7]).toMatchObject({ bar: 11, time: 1700000002000 });
  });

  test('drops entries with no usable message; never throws on hostile input', () => {
    expect(
      normalizeRunLogs([
        { level: 'info' },
        { level: 'info', message: '   ' },
        42,
        null,
        ['nested'],
        { level: 'info', message: 'kept' },
      ]),
    ).toEqual([{ level: 'info', message: 'kept' }]);
  });

  test('non-finite or missing bar/time are omitted, not zeroed', () => {
    const out = normalizeRunLogs([
      { message: 'a', bar: Number.NaN, time: Number.POSITIVE_INFINITY },
      { message: 'b', bar: 'not-a-number' },
    ]);
    expect(out?.[0]).toEqual({ level: 'info', message: 'a' });
    expect(out?.[1]).toEqual({ level: 'info', message: 'b' });
  });

  test(`caps output at ${MAX_LOG_LINES} lines`, () => {
    const many = Array.from({ length: MAX_LOG_LINES + 50 }, (_, i) => `line ${i}`);
    const out = normalizeRunLogs(many);
    expect(out).toHaveLength(MAX_LOG_LINES);
    expect(out?.[MAX_LOG_LINES - 1]?.message).toBe(`line ${MAX_LOG_LINES - 1}`);
  });

  test('scrubs secret material from messages', () => {
    const pro = `pyn_${'a'.repeat(32)}`;
    const out = normalizeRunLogs([`token ${pro} leaked`]);
    expect(out?.[0]?.message).not.toContain(pro);
  });
});
