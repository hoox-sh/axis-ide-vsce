// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only
//
// buildConfirmGatePlan — pure decision behind the pre-run confirm modal.

import { describe, expect, test } from 'bun:test';
import { buildConfirmGatePlan } from './confirm-gate';
import type { PineInputDecl } from './pine-inputs';

const decl = (partial: Partial<PineInputDecl> & Pick<PineInputDecl, 'id' | 'type'>): PineInputDecl => ({
  varName: '',
  title: 'T',
  titleProvided: true,
  value: undefined,
  defval: undefined,
  ...partial,
});

describe('buildConfirmGatePlan', () => {
  test('empty declarations are not required', () => {
    const plan = buildConfirmGatePlan([], undefined);
    expect(plan).toEqual({ required: false, rows: [] });
  });

  test('no confirm flags means not required', () => {
    const plan = buildConfirmGatePlan(
      [
        decl({ id: 'input-0', type: 'int', title: 'Length', defval: 20 }),
        decl({ id: 'input-1', type: 'bool', title: 'Show', defval: true, confirm: false }),
      ],
      { Length: 55 },
    );
    expect(plan.required).toBe(false);
    expect(plan.rows).toEqual([]);
  });

  test('only confirm=true declarations gate the run', () => {
    const plan = buildConfirmGatePlan(
      [
        decl({ id: 'input-0', type: 'int', title: 'Length', defval: 20, confirm: true }),
        decl({ id: 'input-1', type: 'bool', title: 'Show', defval: true }),
        decl({ id: 'input-2', type: 'float', title: 'Multiplier', defval: 3, confirm: true }),
      ],
      undefined,
    );
    expect(plan.required).toBe(true);
    expect(plan.rows.map((r) => r.title)).toEqual(['Length', 'Multiplier']);
  });

  test('effective value comes from values[title] ?? defval', () => {
    const plan = buildConfirmGatePlan(
      [
        decl({ id: 'input-0', type: 'int', title: 'Length', defval: 20, confirm: true }),
        decl({ id: 'input-1', type: 'string', title: 'Symbol', defval: 'BTCUSDT', confirm: true }),
      ],
      { Length: 55 },
    );
    expect(plan.rows).toEqual([
      { title: 'Length', value: '55' },
      { title: 'Symbol', value: 'BTCUSDT' },
    ]);
  });

  test('nullish override values fall back to defval', () => {
    const plan = buildConfirmGatePlan(
      [decl({ id: 'input-0', type: 'int', title: 'Length', defval: 20, confirm: true })],
      { Length: undefined },
    );
    expect(plan.rows[0]?.value).toBe('20');
    const withNull = buildConfirmGatePlan(
      [decl({ id: 'input-0', type: 'int', title: 'Length', defval: 20, confirm: true })],
      { Length: null as unknown as number },
    );
    expect(withNull.rows[0]?.value).toBe('20');
  });

  test('value formatting: booleans, strings, empty string, missing defval, objects', () => {
    const plan = buildConfirmGatePlan(
      [
        decl({ id: 'input-0', type: 'bool', title: 'Flag', defval: true, confirm: true }),
        decl({ id: 'input-1', type: 'string', title: 'Empty', defval: '', confirm: true }),
        decl({ id: 'input-2', type: 'source', title: 'Src', confirm: true }),
        decl({ id: 'input-3', type: 'string', title: 'Pair', defval: 'A-B', confirm: true }),
      ],
      { Pair: ['a', 'b'] },
    );
    expect(plan.rows).toEqual([
      { title: 'Flag', value: 'true' },
      { title: 'Empty', value: '(empty)' },
      { title: 'Src', value: '(not set)' },
      { title: 'Pair', value: '["a","b"]' },
    ]);
  });

  test('unstringifiable defval falls back to String(value)', () => {
    const plan = buildConfirmGatePlan(
      [decl({ id: 'input-0', type: 'int', title: 'Big', defval: 10n as unknown as number, confirm: true })],
      undefined,
    );
    expect(plan.rows[0]?.value).toBe('10');
  });

  test('rows preserve declaration order and duplicate titles both appear', () => {
    const plan = buildConfirmGatePlan(
      [
        decl({ id: 'input-0', type: 'int', title: 'Dup', defval: 1, confirm: true }),
        decl({ id: 'input-1', type: 'int', title: 'Other', defval: 2 }),
        decl({ id: 'input-2', type: 'int', title: 'Dup', defval: 3, confirm: true }),
      ],
      { Dup: 9 },
    );
    expect(plan.rows).toEqual([
      { title: 'Dup', value: '9' },
      { title: 'Dup', value: '9' },
    ]);
  });

  test('undefined effectiveValues map behaves like an empty map', () => {
    const plan = buildConfirmGatePlan(
      [decl({ id: 'input-0', type: 'int', title: 'Length', defval: 14, confirm: true })],
      undefined,
    );
    expect(plan).toEqual({ required: true, rows: [{ title: 'Length', value: '14' }] });
  });
});
