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
import { makeGenerationGuard } from './generation-guard';

describe('makeGenerationGuard', () => {
  test('starts at generation 0', () => {
    const guard = makeGenerationGuard();
    expect(guard.current()).toBe(0);
    expect(guard.isCurrent(0)).toBe(true);
    expect(guard.isCurrent(1)).toBe(false);
  });

  test('bump advances and returns the new generation', () => {
    const guard = makeGenerationGuard();
    expect(guard.bump()).toBe(1);
    expect(guard.bump()).toBe(2);
    expect(guard.current()).toBe(2);
  });

  test('isCurrent only matches the latest generation', () => {
    const guard = makeGenerationGuard();
    const first = guard.bump();
    expect(guard.isCurrent(first)).toBe(true);
    const second = guard.bump();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
    expect(guard.isCurrent(0)).toBe(false);
  });

  test('guards are independent', () => {
    const a = makeGenerationGuard();
    const b = makeGenerationGuard();
    a.bump();
    a.bump();
    expect(a.current()).toBe(2);
    expect(b.current()).toBe(0);
    expect(b.isCurrent(0)).toBe(true);
  });
});
