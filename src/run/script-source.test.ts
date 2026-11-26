// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import { chooseRunScript, classifyMissingRunScript } from './script-source';

describe('chooseRunScript', () => {
  test('explicit source wins over the active editor', () => {
    const chosen = chooseRunScript({
      explicit: { text: '// chart script', path: '/chart/rsi.pyne' },
      active: { text: '// editor script', path: '/other.pyne' },
    });
    expect(chosen).toEqual({ script: '// chart script', pinePath: '/chart/rsi.pyne' });
  });

  test('explicit source with no path yields an empty pinePath', () => {
    const chosen = chooseRunScript({ explicit: { text: '// inline' } });
    expect(chosen).toEqual({ script: '// inline', pinePath: '' });
  });

  test('explicit with an unsafe path type falls back to empty path', () => {
    const chosen = chooseRunScript({
      explicit: { text: '// chart script', path: 42 as unknown as string },
    });
    expect(chosen).toEqual({ script: '// chart script', pinePath: '' });
  });

  test('explicit path is trimmed', () => {
    const chosen = chooseRunScript({ explicit: { text: 'x', path: '  /tmp/a.pyne  ' } });
    expect(chosen).toEqual({ script: 'x', pinePath: '/tmp/a.pyne' });
  });

  test('explicit present but empty does NOT fall through to the active editor', () => {
    const chosen = chooseRunScript({
      explicit: { text: '   \n  ', path: '/chart/rsi.pyne' },
      active: { text: '// editor script', path: '/other.pyne' },
    });
    expect(chosen).toBeUndefined();
  });

  test('explicit with non-string text does NOT fall through to the active editor', () => {
    const chosen = chooseRunScript({
      explicit: { text: undefined as unknown as string, path: '/chart/rsi.pyne' },
      active: { text: '// editor script', path: '/other.pyne' },
    });
    expect(chosen).toBeUndefined();
  });

  test('explicit non-object candidate is rejected', () => {
    const chosen = chooseRunScript({
      explicit: null as unknown as { text: string },
      active: { text: '// editor script', path: '/other.pyne' },
    });
    expect(chosen).toBeUndefined();
  });

  test('active editor is used when no explicit source is given', () => {
    const chosen = chooseRunScript({ active: { text: '// editor script', path: '/other.pyne' } });
    expect(chosen).toEqual({ script: '// editor script', pinePath: '/other.pyne' });
  });

  test('active editor without a path yields an empty pinePath', () => {
    const chosen = chooseRunScript({ active: { text: '// untitled buffer' } });
    expect(chosen).toEqual({ script: '// untitled buffer', pinePath: '' });
  });

  test('active editor with empty text is rejected', () => {
    expect(chooseRunScript({ active: { text: '   ' } })).toBeUndefined();
  });

  test('active editor with non-string path normalizes to empty', () => {
    const chosen = chooseRunScript({
      active: { text: '// editor script', path: 7 as unknown as string },
    });
    expect(chosen).toEqual({ script: '// editor script', pinePath: '' });
  });

  test('active non-object candidate is rejected', () => {
    expect(chooseRunScript({ active: 5 as unknown as { text: string } })).toBeUndefined();
  });

  test('nothing available returns undefined', () => {
    expect(chooseRunScript({})).toBeUndefined();
  });
});

describe('classifyMissingRunScript', () => {
  test('usable source is not missing', () => {
    expect(classifyMissingRunScript({ active: { text: 'plot(close)' } })).toBeUndefined();
    expect(classifyMissingRunScript({ explicit: { text: 'plot(close)' } })).toBeUndefined();
  });

  test('no candidate at all means no Pine editor', () => {
    expect(classifyMissingRunScript({})).toBe('no-pine');
  });

  test('blank active Pine editor is called out as empty', () => {
    expect(classifyMissingRunScript({ active: { text: '  \n\t' } })).toBe('empty-pine');
  });

  test('active Pine with non-string text is treated as no usable script', () => {
    expect(
      classifyMissingRunScript({ active: { text: 42 as unknown as string } }),
    ).toBe('empty-pine');
  });

  test('explicit chart source that is unusable stays chart-bound', () => {
    expect(
      classifyMissingRunScript({
        explicit: { text: '' },
        active: { text: 'plot(close)' },
      }),
    ).toBe('chart-no-script');
  });
});
