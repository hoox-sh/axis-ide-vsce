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
 * `planInputApply` / `validateInputValue` — the host-side re-validation of
 * `chart.applyInputs` submissions (the webview checks too, but the host never
 * trusts it). Rejection is total: nothing is persisted on any error.
 */

import { describe, expect, test } from 'bun:test';
import { canonicalizeInputValue, planInputApply, validateInputValue } from './apply-inputs';
import { declarePineInputs, type PineInputDecl } from './pine-inputs';

const decl = (partial: Partial<PineInputDecl> & Pick<PineInputDecl, 'id' | 'type'>): PineInputDecl => ({
  varName: '',
  title: 'T',
  titleProvided: true,
  value: undefined,
  defval: undefined,
  ...partial,
});

describe('validateInputValue', () => {
  test('int honours min/max and whole-number rule', () => {
    const d = decl({ id: 'input-0-len', type: 'int', title: 'Length', min: 2, max: 100, step: 2 });
    expect(validateInputValue(d, 2)).toBeNull();
    expect(validateInputValue(d, 100)).toBeNull();
    expect(validateInputValue(d, 4)).toBeNull();
    expect(validateInputValue(d, 1)).toMatch(/at least 2/);
    expect(validateInputValue(d, 101)).toMatch(/at most 100/);
    expect(validateInputValue(d, 5)).toMatch(/steps of 2/);
    expect(validateInputValue(d, 3.5)).toMatch(/whole number/);
    expect(validateInputValue(d, Number.NaN)).toMatch(/number/);
    expect(validateInputValue(d, 'nope')).toMatch(/number/);
    // Numeric strings are accepted (the codec only guarantees JSON-safe values).
    expect(validateInputValue(d, '4')).toBeNull();
  });

  test('int step base defaults to min, else 0', () => {
    const fromZero = decl({ id: 'input-0', type: 'int', step: 3 });
    expect(validateInputValue(fromZero, 9)).toBeNull();
    expect(validateInputValue(fromZero, 10)).toMatch(/steps of 3 from 0/);
    const fromMin = decl({ id: 'input-1', type: 'int', min: 1, step: 3 });
    expect(validateInputValue(fromMin, 7)).toBeNull();
    expect(validateInputValue(fromMin, 6)).toMatch(/steps of 3 from 1/);
  });

  test('float accepts fractional values and enforces range', () => {
    const d = decl({ id: 'input-1-mult', type: 'float', min: 0, max: 10 });
    expect(validateInputValue(d, 2.5)).toBeNull();
    expect(validateInputValue(d, -0.5)).toMatch(/at least 0/);
    expect(validateInputValue(d, 10.5)).toMatch(/at most 10/);
  });

  test('non-number/non-string values fall through to "must be a number"/"valid time"', () => {
    const d = decl({ id: 'input-1-x', type: 'int' });
    expect(validateInputValue(d, true)).toMatch(/must be a number/);
    expect(validateInputValue(d, null)).toMatch(/must be a number/);
    expect(validateInputValue(d, [1])).toMatch(/must be a number/);
    const t = decl({ id: 'input-1-t', type: 'time' });
    expect(validateInputValue(t, false)).toMatch(/valid time/);
  });

  test('options are a closed list and bypass min/max', () => {
    const d = decl({
      id: 'input-2-mode',
      type: 'int',
      title: 'Mode',
      options: ['7', '50'],
      min: 0,
      max: 10,
    });
    // 50 fails the numeric range but is a listed option — options win.
    expect(validateInputValue(d, 50)).toBeNull();
    expect(validateInputValue(d, 7)).toBeNull();
    expect(validateInputValue(d, 3)).toMatch(/one of: 7, 50/);
  });

  test('bool accepts booleans and boolean strings only', () => {
    const d = decl({ id: 'input-3-on', type: 'bool', title: 'On' });
    expect(validateInputValue(d, true)).toBeNull();
    expect(validateInputValue(d, false)).toBeNull();
    expect(validateInputValue(d, 'true')).toBeNull();
    expect(validateInputValue(d, 'false')).toBeNull();
    expect(validateInputValue(d, 1)).toMatch(/true or false/);
    expect(validateInputValue(d, 'yes')).toMatch(/true or false/);
  });

  test('bool ignores options (Pine quirk parity with the webview)', () => {
    const d = decl({ id: 'input-4-on2', type: 'bool', options: ['a', 'b'] });
    expect(validateInputValue(d, true)).toBeNull();
  });

  test('string and text_area enforce the 40960-char cap', () => {
    const s = decl({ id: 'input-5-note', type: 'string' });
    const t = decl({ id: 'input-6-area', type: 'text_area' });
    const max = 'x'.repeat(40_960);
    const over = 'x'.repeat(40_961);
    expect(validateInputValue(s, max)).toBeNull();
    expect(validateInputValue(s, over)).toMatch(/40960/);
    expect(validateInputValue(t, max)).toBeNull();
    expect(validateInputValue(t, over)).toMatch(/40960/);
    // Primitive values are coerced to their string form before the cap check.
    expect(validateInputValue(s, 42)).toBeNull();
    // Objects and arrays are not text and must be rejected.
    expect(validateInputValue(s, { text: 'x' })).toMatch(/must be text/);
    expect(validateInputValue(t, ['x'])).toMatch(/must be text/);
  });

  test('session requires hhmm-hhmm with in-range hours and minutes', () => {
    const d = decl({ id: 'input-7-sess', type: 'session', title: 'Window' });
    expect(validateInputValue(d, '0600-1700')).toBeNull();
    expect(validateInputValue(d, '2359-0000')).toBeNull();
    expect(validateInputValue(d, '2400-0100')).toMatch(/hhmm-hhmm/);
    expect(validateInputValue(d, '6-1700')).toMatch(/hhmm-hhmm/);
    expect(validateInputValue(d, '')).toMatch(/hhmm-hhmm/);
    expect(validateInputValue(d, '06001700')).toMatch(/hhmm-hhmm/);
  });

  test('time requires a finite number', () => {
    const d = decl({ id: 'input-8-when', type: 'time', title: 'When' });
    expect(validateInputValue(d, 1_700_000_000_000)).toBeNull();
    expect(validateInputValue(d, Number.NaN)).toMatch(/valid time/);
    expect(validateInputValue(d, 'not-a-time')).toMatch(/valid time/);
  });

  test('invalid declaration (defval outside options) rejects every submitted value', () => {
    const d = decl({
      id: 'input-9-mode',
      type: 'string',
      title: 'Mode',
      options: ['fast', 'slow'],
      defval: 'nope',
    });
    const message = validateInputValue(d, 'fast');
    expect(message).toMatch(/default/);
    expect(validateInputValue(d, 'nope')).toMatch(/default/);
  });

  test('open-ended types (source, color) accept primitives but reject objects', () => {
    const d = decl({ id: 'input-10-src', type: 'source', title: 'Src' });
    expect(validateInputValue(d, 'hl2')).toBeNull();
    expect(validateInputValue(d, 123)).toBeNull();
    expect(validateInputValue(d, { bad: true })).toMatch(/string, number, or boolean/);
  });

  test('label falls back from title to varName to id', () => {
    const noTitle = decl({ id: 'input-11', type: 'int', title: '', varName: '', max: 0 });
    expect(validateInputValue(noTitle, 5)).toMatch(/"input-11"/);
    const named = decl({ id: 'input-12-len', type: 'int', title: '', varName: 'len', max: 0 });
    expect(validateInputValue(named, 5)).toMatch(/"len"/);
  });
});

describe('planInputApply', () => {
  const SCRIPT = [
    'length = input.int(14, "Length", minval=2, maxval=100, step=1)',
    'src = input.source(close, "Source")',
    'on = input.bool(true, "Enabled")',
  ].join('\n');

  test('a bool string false is stored and titled as boolean false', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [{ id: 'input-2-on', value: 'false' }],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap['input-2-on']).toBe(false);
    expect(result.titleMap).toEqual({ Enabled: false });
  });

  test('valid submission maps to id-keyed storage and a title map', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [
        { id: 'input-0-length', value: 21 },
        { id: 'input-1-src', value: 'open' },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({ 'input-0-length': 21, 'input-1-src': 'open' });
    expect(result.titleMap).toEqual({ Length: 21, Source: 'open' });
    expect(result.warnings).toEqual([]);
  });

  test('unknown ids are dropped with a warning, not an error', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [
        { id: 'input-9-gone', value: 1 },
        { id: 'input-0-length', value: 30 },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({ 'input-0-length': 30 });
    expect(result.titleMap).toEqual({ Length: 30 });
    expect(result.warnings.some((w) => w.includes('input-9-gone'))).toBe(true);
  });

  test('duplicate submission of one id: last wins, with a warning', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [
        { id: 'input-0-length', value: 10 },
        { id: 'input-0-length', value: 55 },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap['input-0-length']).toBe(55);
    expect(result.warnings.some((w) => w.includes('input-0-length'))).toBe(true);
  });

  test('out-of-range value rejects the whole submission', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [
        { id: 'input-0-length', value: 5000 },
        { id: 'input-1-src', value: 'open' },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/Length/);
  });

  test('invalid declaration rejects the submission', () => {
    const script = 'mode = input.string("nope", "Mode", options=["fast", "slow"])';
    const result = planInputApply({
      script,
      submitted: [{ id: 'input-0-mode', value: 'fast' }],
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/default/);
  });

  test('declarations without a title are stored but kept out of the title map', () => {
    const script = ['a = input.int(1, "")', 'b = input.int(2, "Kept")'].join('\n');
    const result = planInputApply({
      script,
      submitted: [
        { id: 'input-0-a', value: 11 },
        { id: 'input-1-b', value: 22 },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({ 'input-0-a': 11, 'input-1-b': 22 });
    expect(result.titleMap).toEqual({ Kept: 22 });
    expect(Object.hasOwn(result.titleMap, '')).toBe(false);
    expect(result.warnings.some((w) => w.includes('without a title'))).toBe(true);
  });

  test('duplicate titles: first declaration wins for the engine, with a warning', () => {
    const script = ['a = input.int(1, "Same")', 'b = input.int(2, "Same")'].join('\n');
    const result = planInputApply({
      script,
      submitted: [
        { id: 'input-0-a', value: 111 },
        { id: 'input-1-b', value: 222 },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.titleMap).toEqual({ Same: 111 });
    expect(result.storedMap).toEqual({ 'input-0-a': 111, 'input-1-b': 222 });
    expect(result.warnings.some((w) => w.includes('"Same"'))).toBe(true);
  });

  test('legacy title-keyed storage migrates to id keys on apply', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [{ id: 'input-1-src', value: 'open' }],
      stored: { Length: 33, Enabled: false },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({
      'input-0-length': 33,
      'input-2-on': false,
      'input-1-src': 'open',
    });
    expect(result.titleMap).toEqual({ Length: 33, Enabled: false, Source: 'open' });
  });

  test('submitted values override stored values for the same declaration', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [{ id: 'input-0-length', value: 99 }],
      stored: { 'input-0-length': 33 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap['input-0-length']).toBe(99);
  });

  test('stale id-keyed stored entries are dropped, not carried forward', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [],
      stored: { 'input-99-gone': 1, 'input-0-length': 77 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({ 'input-0-length': 77 });
  });

  test('legacy unknown keys survive migration untouched', () => {
    const result = planInputApply({
      script: SCRIPT,
      submitted: [],
      stored: { 'Custom Legacy': 'keep' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap['Custom Legacy']).toBe('keep');
    expect(result.titleMap['Custom Legacy']).toBe('keep');
  });
});

describe('planInputApply canonicalization', () => {
  test('numeric strings become numbers, sessions trim, and text stays text', () => {
    const script = [
      'len = input.int(14, "Length")',
      'mult = input.float(1.5, "Mult")',
      'sess = input.session("0600-1700", "Window")',
      'note = input.string("x", "Note")',
    ].join('\n');
    const result = planInputApply({
      script,
      submitted: [
        { id: 'input-0-len', value: '21' },
        { id: 'input-1-mult', value: '2.5' },
        { id: 'input-2-sess', value: ' 0800-1600 ' },
        { id: 'input-3-note', value: 42 },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap).toEqual({
      'input-0-len': 21,
      'input-1-mult': 2.5,
      'input-2-sess': '0800-1600',
      'input-3-note': '42',
    });
    expect(result.titleMap).toEqual({
      Length: 21,
      Mult: 2.5,
      Window: '0800-1600',
      Note: '42',
    });
  });

  test('string-like input families canonicalize primitives to strings', () => {
    const script = [
      'src = input.source(close, "Src")',
      'tf = input.timeframe("60", "TF")',
      'sym = input.symbol("BTC", "Sym")',
      'col = input.color(#fff, "Col")',
      'en = input.enum("a", "En", options=["a", "b"])',
    ].join('\n');
    const result = planInputApply({
      script,
      submitted: [
        { id: 'input-0-src', value: 123 },
        { id: 'input-1-tf', value: 60 },
        { id: 'input-2-sym', value: true },
        { id: 'input-3-col', value: 456 },
        { id: 'input-4-en', value: 'b' },
      ],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.titleMap).toEqual({
      Src: '123',
      TF: '60',
      Sym: 'true',
      Col: '456',
      En: 'b',
    });
    expect(canonicalizeInputValue(decl({ id: 'x', type: 'any' }), { keep: true })).toEqual({
      keep: true,
    });
  });

  test('an object submitted for a text input rejects the whole apply', () => {
    const script = 'note = input.string("x", "Note")';
    const result = planInputApply({
      script,
      submitted: [{ id: 'input-0-note', value: { bad: true } }],
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/must be text/);
  });
});

describe('planInputApply bool coercion pass-through', () => {
  const SCRIPT = 'on = input.bool(true, "Enabled")';

  test('a real boolean submitted for a bool input is stored as-is', () => {
    const id = declarePineInputs(SCRIPT)[0]?.id ?? 'input-0-on';
    const result = planInputApply({
      script: SCRIPT,
      submitted: [{ id, value: true }],
      stored: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.storedMap[id]).toBe(true);
  });
});
