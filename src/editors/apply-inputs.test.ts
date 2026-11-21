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
 * `applyChartInputs` — the chart editor's `chart.applyInputs` executor.
 * The host re-validates against the live script; any failure leaves the
 * document untouched (fail closed) and surfaces one user-facing message.
 */

import { describe, expect, test } from 'bun:test';
import { applyChartInputs, type ApplyInputsTarget } from './apply-inputs';
import { defaultChartDocument, type AxisChartDocV1 } from './chart-document';

const SCRIPT = [
  'length = input.int(14, "Length", minval=2, maxval=100)',
  'src = input.source(close, "Source")',
].join('\n');

function makeTarget(doc?: AxisChartDocV1) {
  const updates: AxisChartDocV1[] = [];
  const target: ApplyInputsTarget = {
    documentData: doc ?? defaultChartDocument(),
    update(next) {
      updates.push(next);
    },
  };
  return { target, updates };
}

function harness(doc?: AxisChartDocV1) {
  const { target, updates } = makeTarget(doc);
  const errors: string[] = [];
  const warnings: string[] = [];
  const effects = {
    script: SCRIPT as string | undefined,
    showError: (message: string) => {
      errors.push(message);
    },
    logWarn: (message: string) => {
      warnings.push(message);
    },
  };
  return { target, updates, effects, errors, warnings };
}

describe('applyChartInputs', () => {
  test('fail-closed when the script cannot be resolved: no write, one error', () => {
    const { target, updates } = makeTarget();
    const errors: string[] = [];
    const result = applyChartInputs(
      target,
      [{ id: 'input-0-length', value: 21 }],
      {
        script: undefined,
        showError: (message) => errors.push(message),
        logWarn: () => {
          throw new Error('logWarn must not fire on the fail-closed path');
        },
      },
    );
    expect(result.ok).toBe(false);
    expect(updates).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/could not be read/);
  });

  test('validation failure: document untouched, one error, ok=false', () => {
    const { target, updates, effects, errors } = harness();
    const result = applyChartInputs(target, [{ id: 'input-0-length', value: 5000 }], effects);
    expect(result.ok).toBe(false);
    expect(updates).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Length/);
  });

  test('success: writes the id-keyed map and returns the title map', () => {
    const { target, updates, effects, errors, warnings } = harness();
    const result = applyChartInputs(
      target,
      [
        { id: 'input-0-length', value: 42 },
        { id: 'input-1-src', value: 'open' },
      ],
      effects,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.titleMap).toEqual({ Length: 42, Source: 'open' });
    expect(warnings).toEqual([]);
    expect(errors).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.scripts?.[0]?.inputs).toEqual({
      'input-0-length': 42,
      'input-1-src': 'open',
    });
  });

  test('unknown ids are dropped with a warning; valid ids still apply', () => {
    const { target, updates, effects, warnings } = harness();
    const result = applyChartInputs(
      target,
      [
        { id: 'input-99-gone', value: 5 },
        { id: 'input-0-length', value: 33 },
      ],
      effects,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(updates[0]?.scripts?.[0]?.inputs).toEqual({ 'input-0-length': 33 });
    expect(warnings.some((w) => w.includes('input-99-gone'))).toBe(true);
    expect(warnings.every((w) => w.startsWith('chart inputs: '))).toBe(true);
  });

  test('hostile ids from the wire never reach the document', () => {
    const { target, updates, effects } = harness();
    const result = applyChartInputs(
      target,
      [{ id: '__proto__', value: 1 }],
      effects,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(updates).toHaveLength(1);
    const stored = updates[0]?.scripts?.[0]?.inputs ?? {};
    expect(Object.hasOwn(stored, '__proto__')).toBe(false);
    expect(stored).toEqual({});
  });
});
