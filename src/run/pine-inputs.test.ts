// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Input-declaration parser tests (chart Inputs pane data path).
 * The JS executor was removed; the real runtime is pynescript via
 * Pyodide, the local engine, or the hosted engine.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { declarePineInputs } from './pine-inputs';

describe('declarePineInputs', () => {
  test('walkthrough fixture: input length, source, assignment, and plot color', () => {
    const script = readFileSync(join(import.meta.dir, '../../fixtures/orb.pine'), 'utf8');
    const declared = declarePineInputs(script);
    expect(declared.map((d) => d.title)).toEqual(['Length', 'Source']);
    expect(declared[0]).toMatchObject({ type: 'int', value: 14, defval: 14 });
    const shorter = declarePineInputs(script, { Length: 2, Source: 'open' });
    expect(shorter.find((d) => d.title === 'Length')?.value).toBe(2);
    expect(shorter.find((d) => d.title === 'Source')?.value).toBe('open');
  });
  test('named inputs, aliases, nested args, overrides, and a hostile declaration', () => {
    const script = [
      'indicator("forms")',
      'len = input.int(title="Length", defval=max(1, 2), tooltip="tip")',
      'mult = input.float(1.5, "Mult")',
      'badF = input.float(nope, "BadF")',
      'name = input.string(title="Name")',
      'srcIn = input.source(title="Src", defval="open")',
      'on = input.bool(true, "On")',
      'input.float(2.5, "Bare")',
      'lenBroken = input.int(14, "Open"',
      'src = close',
      'copy = src',
      'label = input.string("x", "Label")',
      'ma = ta.sma(close, label)',
      'plot(copy, "c", color=color.blue)',
      'plot(close, "plain", color=color.nope)',
      'plot(ma, "bad")',
    ].join('\n');

    const declared = declarePineInputs(script);
    expect(declared.find((d) => d.title === 'Length')).toMatchObject({ type: 'int', value: 0 });
    expect(declared.find((d) => d.title === 'Mult')).toMatchObject({ type: 'float', value: 1.5 });
    expect(declared.find((d) => d.title === 'BadF')).toMatchObject({ type: 'float', value: 0 });
    expect(declared.find((d) => d.title === 'Name')).toMatchObject({ type: 'string', value: '' });
    expect(declared.find((d) => d.title === 'Src')).toMatchObject({ type: 'source', value: 'close' });
    expect(declared.find((d) => d.title === 'Bare')).toMatchObject({ type: 'float', value: 2.5 });
    expect(declared.find((d) => d.title === 'Open')).toBeUndefined();

    expect(declarePineInputs(script, { On: false }).find((d) => d.title === 'On')?.value).toBe(false);
    expect(declarePineInputs(script, { On: 'true' }).find((d) => d.title === 'On')?.value).toBe(true);
    expect(declarePineInputs(script, { On: 'false' }).find((d) => d.title === 'On')?.value).toBe(false);
    expect(declarePineInputs(script, { On: 'maybe' }).find((d) => d.title === 'On')?.value).toBe(true);
    expect(declarePineInputs(script, { Length: '9' }).find((d) => d.title === 'Length')?.value).toBe(9);
    expect(declarePineInputs(script, { Mult: '2.5' }).find((d) => d.title === 'Mult')?.value).toBe(2.5);
    expect(declarePineInputs(script, { Length: 'nope' }).find((d) => d.title === 'Length')?.value).toBe(0);
    expect(declarePineInputs(script, { Name: 'axis' }).find((d) => d.title === 'Name')?.value).toBe('axis');
    expect(declarePineInputs(script, { Name: 3 }).find((d) => d.title === 'Name')?.value).toBe(3);
    expect(declarePineInputs(script, { Name: true }).find((d) => d.title === 'Name')?.value).toBe(true);
    expect(declarePineInputs(script, { Name: null }).find((d) => d.title === 'Name')?.value).toBe('');

    const hostile = {
      toString() {
        throw new Error('boom');
      },
    };
    expect(declarePineInputs(hostile as unknown as string)).toEqual([]);
  });
  test('enum and string options become a closed list; bounds ride along', () => {
    const script = [
      'mode = input.string("sma", "Mode", options=["sma", "ema"])',
      'kind = input.enum("slow", "Kind", options=[slow, fast])',
      'bare = input.enum(title="Bare", options=["a"])',
      'openList = input.string("x", "Open", options=nope)',
      'empty = input.string("x", "Empty", options=[])',
      'len = input.int(14, "Length", minval=1, maxval=100, step=1)',
      'badBound = input.int(2, "Bad", minval=nope, step=0)',
      'ink = input.color(#abc, "Ink")',
      'ink2 = input.colour(color.blue, "Ink2")',
      'ink3 = input.color(color.nope, "Ink3")',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared.find((d) => d.title === 'Mode')).toMatchObject({
      type: 'string',
      value: 'sma',
      options: ['sma', 'ema'],
    });
    expect(declared.find((d) => d.title === 'Kind')).toMatchObject({
      type: 'enum',
      value: 'slow',
      options: ['slow', 'fast'],
    });
    expect(declared.find((d) => d.title === 'Bare')).toMatchObject({ type: 'enum', value: 'a', options: ['a'] });
    expect(declared.find((d) => d.title === 'Open')?.options).toBeUndefined();
    expect(declared.find((d) => d.title === 'Empty')?.options).toBeUndefined();
    expect(declared.find((d) => d.title === 'Length')).toMatchObject({ min: 1, max: 100, step: 1 });
    expect(declared.find((d) => d.title === 'Bad')?.min).toBeUndefined();
    expect(declared.find((d) => d.title === 'Bad')?.step).toBeUndefined();
    expect(declared.find((d) => d.title === 'Ink')?.value).toBe('#abc');
    expect(declared.find((d) => d.title === 'Ink2')?.value).toBe('#8b9cff');
    expect(declared.find((d) => d.title === 'Ink3')?.value).toBe('color.nope');

    expect(declarePineInputs(script, { Mode: 'ema' }).find((d) => d.title === 'Mode')?.value).toBe('ema');
    expect(declarePineInputs(script, { Mode: 'wma' }).find((d) => d.title === 'Mode')?.value).toBe('sma');
    expect(declarePineInputs(script, { Mode: 1 }).find((d) => d.title === 'Mode')?.value).toBe('sma');
    const sized = [
      'n = input.int(1, "N", options=[1, 2])',
    ].join('\n');
    expect(declarePineInputs(sized, { N: '2' }).find((d) => d.title === 'N')?.value).toBe(2);
    expect(declarePineInputs(sized, { N: '9' }).find((d) => d.title === 'N')?.value).toBe(1);
    expect(declarePineInputs(sized, { N: { bad: true } }).find((d) => d.title === 'N')?.value).toBe(1);
    const words = 'n = input.int(1, "Word", options=[1, fast])';
    expect(declarePineInputs(words, { Word: 'fast' }).find((d) => d.title === 'Word')?.value).toBe(1);
    const floats = 'f = input.float(1.5, "F", options=[1.5, nope])';
    expect(declarePineInputs(floats, { F: '1.5' }).find((d) => d.title === 'F')?.value).toBe(1.5);
    expect(declarePineInputs(floats, { F: 'nope' }).find((d) => d.title === 'F')?.value).toBe(1.5);
  });
});
