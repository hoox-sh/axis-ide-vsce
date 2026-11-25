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
import { diagnosePost } from './diagnostics';
import { POST_STARTER_TEMPLATE } from './starter';

describe('POST_STARTER_TEMPLATE', () => {
  test('parses with zero error-severity diagnostics', () => {
    const errors = diagnosePost(POST_STARTER_TEMPLATE).filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
  });

  test('contains a title line and live [b] and [quote] tags outside the raw block', () => {
    const lines = POST_STARTER_TEMPLATE.split('\n');
    expect(lines[0]).toBe('Your Title Here');
    const pineStart = lines.indexOf('[pine]');
    const pineEnd = lines.indexOf('[/pine]');
    expect(pineStart).toBeGreaterThan(-1);
    expect(pineEnd).toBeGreaterThan(pineStart);
    const live = lines.filter((_, i) => i < pineStart || i > pineEnd).join('\n');
    expect(live).toContain('[b]');
    expect(live).toContain('[quote]');
    expect(live).toContain('[/quote]');
  });

  test('stays small enough to read at a glance', () => {
    expect(POST_STARTER_TEMPLATE.split('\n').length).toBeLessThanOrEqual(12);
  });
});
