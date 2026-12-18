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

describe('Pine input parity — P0-A', () => {
  test('parses all 14 official input functions', () => {
    const script = [
      'a = input(1, "A")',
      'b = input.int(2, "B")',
      'c = input.float(1.5, "C")',
      'd = input.bool(true, "D")',
      'e = input.string("x", "E")',
      'f = input.text_area("line", "F")',
      'g = input.timeframe("60", "G")',
      'h = input.symbol("BTC/USDT", "H")',
      'i = input.session("0600-1700", "I")',
      'j = input.source(close, "J")',
      'k = input.time(1700000000000, "K")',
      'l = input.price(100.5, "L")',
      'm = input.color(#ffeb3bb3, "M")',
      'n = input.enum(Enum.slow, "N", options=[Enum.slow, Enum.fast])',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared).toHaveLength(14);
    expect(declared.map((d) => [d.varName, d.title, d.type, d.value])).toEqual([
      ['a', 'A', 'int', 1],
      ['b', 'B', 'int', 2],
      ['c', 'C', 'float', 1.5],
      ['d', 'D', 'bool', true],
      ['e', 'E', 'string', 'x'],
      ['f', 'F', 'text_area', 'line'],
      ['g', 'G', 'timeframe', '60'],
      ['h', 'H', 'symbol', 'BTC/USDT'],
      ['i', 'I', 'session', '0600-1700'],
      ['j', 'J', 'source', 'close'],
      ['k', 'K', 'time', 1700000000000],
      ['l', 'L', 'price', 100.5],
      ['m', 'M', 'color', '#ffeb3bb3'],
      ['n', 'N', 'enum', 'Enum.slow'],
    ]);
    expect(declared[13]?.options).toEqual(['Enum.slow', 'Enum.fast']);
  });

  test('omitted title uses the variable name; explicit empty stays empty', () => {
    const script = [
      'omitted = input.int(1)',
      'empty = input.int(2, title="")',
      'positionalEmpty = input.int(3, "")',
      'input.int(4)',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared[0]).toMatchObject({
      varName: 'omitted',
      title: 'omitted',
      titleProvided: false,
    });
    expect(declared[1]).toMatchObject({ varName: 'empty', title: '', titleProvided: true });
    expect(declared[2]).toMatchObject({
      varName: 'positionalEmpty',
      title: '',
      titleProvided: true,
    });
    expect(declared[3]).toMatchObject({ varName: '', title: '', titleProvided: false });
  });

  test('duplicate titles stay separate declarations with distinct ids', () => {
    const script = [
      'first = input.int(1, "Same")',
      'second = input.int(2, "Same")',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared.map((d) => d.title)).toEqual(['Same', 'Same']);
    expect(declared.map((d) => d.id)).toEqual(['input-0-first', 'input-1-second']);
  });

  test('named args parse in any order and keep the function quirks', () => {
    const script = [
      'a = input.int(group="Risk", defval=3, title="A", minval=1, step=2, tooltip="tip", inline="row", confirm=true, display=display.status_line)',
      'b = input.text_area(defval="x", title="B", tooltip="t", group="G", confirm=true, display=display.none)',
      'c = input.source(close, "C", "tip", "row", "G", display.data_window, true, true)',
      'd = input(1, "D", "tip", "row", "G", display.all, true, true)',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared[0]).toMatchObject({
      type: 'int',
      value: 3,
      min: 1,
      step: 2,
      group: 'Risk',
      inline: 'row',
      tooltip: 'tip',
      confirm: true,
      display: 'status_line',
    });
    expect(declared[1]).toMatchObject({
      type: 'text_area',
      group: 'G',
      confirm: true,
      display: 'none',
    });
    expect(declared[1]?.inline).toBeUndefined();
    expect(declared[2]).toMatchObject({
      type: 'source',
      value: 'close',
      display: 'data_window',
      confirm: true,
    });
    expect(declared[3]).toMatchObject({ type: 'int', value: 1, display: 'all' });
    expect(declared[3]?.confirm).toBeUndefined();
  });

  test('generic input() infers its overload from defval', () => {
    const script = [
      'i = input(14, "I")',
      'f = input(1.5, "F")',
      'b = input(true, "B")',
      'c = input(#abc, "C")',
      's = input("x", "S")',
      'src = input(close, "Src")',
      'hl = input(hl2, "Hl")',
      'empty = input()',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared.map((d) => [d.type, d.value])).toEqual([
      ['int', 14],
      ['float', 1.5],
      ['bool', true],
      ['color', '#abc'],
      ['string', 'x'],
      ['source', 'close'],
      ['source', 'hl2'],
      ['string', ''],
    ]);
  });

  test('input.color keeps 8-digit alpha and leaves named colors unresolved', () => {
    const script = [
      'alpha = input.color(#ffeb3bb3, "Alpha")',
      'named = input.color(color.blue, "Named")',
      'ctor = input.color(color.new(color.blue, 50), "Ctor")',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared[0]).toMatchObject({ type: 'color', value: '#ffeb3bb3' });
    expect(declared[1]).toMatchObject({ type: 'color', value: 'color.blue' });
    expect(declared[2]).toMatchObject({ type: 'color', value: 'color.new(color.blue, 50)' });
  });

  test('ids use the declaration index and variable name', () => {
    const script = [
      'len = input.int(14, "Length")',
      'input.int(2, "Bare")',
      'mode = input.string("x", "Mode")',
    ].join('\n');
    expect(declarePineInputs(script).map((d) => d.id)).toEqual([
      'input-0-len',
      'input-1',
      'input-2-mode',
    ]);
  });

  test('input.source confirm is last; input() has no confirm', () => {
    const source = declarePineInputs(
      'src = input.source(close, "Src", "tip", "row", "G", display.all, false, true)',
    );
    expect(source[0]?.confirm).toBe(true);
    const generic = declarePineInputs(
      'g = input(1, "G", "tip", "row", "G", display.all, true, true)',
    );
    expect(generic[0]?.confirm).toBeUndefined();
  });

  test('input.text_area has no inline, positional or named', () => {
    const positional = declarePineInputs(
      'a = input.text_area("x", "A", "tip", "G", true, display.all, true)',
    );
    expect(positional[0]).toMatchObject({ group: 'G', confirm: true, display: 'all' });
    expect(positional[0]?.inline).toBeUndefined();
    const named = declarePineInputs('b = input.text_area("x", "B", inline="row")');
    expect(named[0]?.inline).toBeUndefined();
  });

  test('active is not guessed from the script', () => {
    const declared = declarePineInputs('a = input.int(1, "A", active=false)');
    expect(declared[0]?.active).toBeUndefined();
  });

  test('positional options overloads for int, float, string, timeframe, enum', () => {
    const script = [
      'i = input.int(1, "I", [1, 2, 3])',
      'f = input.float(1.5, "F", [1.5, 2.5])',
      's = input.string("a", "S", ["a", "b"])',
      't = input.timeframe("60", "T", ["60", "240"])',
      'e = input.enum(Enum.slow, "E", [Enum.slow, Enum.fast])',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared[0]).toMatchObject({ type: 'int', value: 1, options: ['1', '2', '3'] });
    expect(declared[1]).toMatchObject({ type: 'float', value: 1.5, options: ['1.5', '2.5'] });
    expect(declared[2]).toMatchObject({ type: 'string', value: 'a', options: ['a', 'b'] });
    expect(declared[3]).toMatchObject({ type: 'timeframe', value: '60', options: ['60', '240'] });
    expect(declared[4]).toMatchObject({
      type: 'enum',
      value: 'Enum.slow',
      options: ['Enum.slow', 'Enum.fast'],
    });
  });

  test('value/min/max aliases, unknown display, and invalid confirm stay honest', () => {
    const script = [
      'a = input.int(value=3, title="V", min=1, max=9)',
      'b = input.int(1, "B", display=nope)',
      'c = input.int(1, "C", confirm=false)',
      'd = input.int(1, "D", confirm=someBool)',
      'e = input.nope(1, "E")',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared[0]).toMatchObject({ value: 3, min: 1, max: 9 });
    expect(declared[1]?.display).toBeUndefined();
    expect(declared[2]?.confirm).toBe(false);
    expect(declared[3]?.confirm).toBeUndefined();
    expect(declared.find((d) => d.title === 'E')).toBeUndefined();
  });

  test('options-only int and float defaults come from the first option', () => {
    const declared = declarePineInputs(
      [
        'i = input.int(title="I", options=[1, 2])',
        'f = input.float(title="F", options=[1.5, 2.5])',
      ].join('\n'),
    );
    expect(declared[0]).toMatchObject({ type: 'int', value: 1, options: ['1', '2'] });
    expect(declared[1]).toMatchObject({ type: 'float', value: 1.5, options: ['1.5', '2.5'] });
  });

  test('quoted color fallback and oversized integer stay honest', () => {
    const declared = declarePineInputs(
      ['c = input.color("red", "C")', `h = input(${'9'.repeat(400)}, "H")`].join('\n'),
    );
    expect(declared[0]).toMatchObject({ type: 'color', value: 'red' });
    expect(declared[1]?.type).toBe('string');
    expect(declared[1]?.value).toBe('9'.repeat(400));
  });

  test('time and price overrides coerce numerically', () => {
    const script = [
      't = input.time(1000, "T")',
      'p = input.price(1.5, "P")',
    ].join('\n');
    const declared = declarePineInputs(script, { T: '2000', P: '2.5' });
    expect(declared[0]?.value).toBe(2000);
    expect(declared[1]?.value).toBe(2.5);
    const invalid = declarePineInputs(script, { T: 'nope', P: 'nope' });
    expect(invalid[0]?.value).toBe(1000);
    expect(invalid[1]?.value).toBe(1.5);
  });

  test('reassignment and non-input lines stay out of the declaration list', () => {
    const declared = declarePineInputs('x := input.int(1, "X")\nplot(close)');
    expect(declared).toHaveLength(1);
    expect(declared[0]?.title).toBe('X');
  });

  test('comments inside strings are preserved; real block/line comments are stripped', () => {
    const script = [
      'url = input.string("https://example.com", "URL", confirm=true)',
      'slash = input.string("a/*b*/c", "Slash")',
      '/* block',
      ' comment */',
      'x = input.int(1, "X") // trailing',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared.find((d) => d.title === 'URL')).toMatchObject({
      type: 'string',
      value: 'https://example.com',
      confirm: true,
    });
    expect(declared.find((d) => d.title === 'Slash')?.value).toBe('a/*b*/c');
    expect(declared.find((d) => d.title === 'X')?.value).toBe(1);
  });

  test('escaped quotes/backslashes and == expressions do not break argument parsing', () => {
    const script = [
      'a = input.string("a\\\\", "A")',
      'b = input.string("say \\"hi\\"", "B")',
      'c = input.bool(a == b, "C")',
      'd = input.string("", "D", options=["", "x"])',
    ].join('\n');
    const declared = declarePineInputs(script);
    expect(declared.find((d) => d.title === 'A')).toBeDefined();
    expect(declared.find((d) => d.title === 'B')?.value).toContain('hi');
    expect(declared.find((d) => d.title === 'C')).toMatchObject({ type: 'bool' });
    expect(declared.find((d) => d.title === 'D')?.options).toEqual(['', 'x']);
  });
});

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
    expect(declared.find((d) => d.title === 'Src')).toMatchObject({ type: 'source', value: 'open' });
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
    expect(declared.find((d) => d.title === 'Ink2')?.value).toBe('color.blue');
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

describe('Pine input parity — P1-A enum titles', () => {
  const SCRIPT = [
    '//@version=6',
    'indicator("t")',
    '//@enum Signal direction entries and exits.',
    'enum Signal',
    '    buy = "Buy signal"',
    '    sell = "Sell signal"',
    '    neutral',
    'sig = input.enum(Signal.buy, "Signal", options=[Signal.buy, Signal.sell, Signal.neutral])',
  ].join('\n');

  test('enum dropdown options carry field titles from the enum declaration', () => {
    const declared = declarePineInputs(SCRIPT);
    const sig = declared.find((d) => d.title === 'Signal');
    expect(sig?.options).toEqual(['Signal.buy', 'Signal.sell', 'Signal.neutral']);
    expect(sig?.optionTitles).toEqual({
      'Signal.buy': 'Buy signal',
      'Signal.sell': 'Sell signal',
      'Signal.neutral': 'neutral',
    });
  });

  test('enum declared after the input resolves the same (parse order independent)', () => {
    const script = [
      'sig = input.enum(Signal.buy, "Signal", options=[Signal.buy, Signal.sell])',
      'enum Signal',
      '    buy = "Buy signal"',
      '    sell = "Sell signal"',
    ].join('\n');
    const sig = declarePineInputs(script).find((d) => d.title === 'Signal');
    expect(sig?.optionTitles).toEqual({
      'Signal.buy': 'Buy signal',
      'Signal.sell': 'Sell signal',
    });
  });

  test('export enum and single-quoted titles parse', () => {
    const script = [
      "export enum Mode",
      "    fast = 'Fast lane'",
      "    slow = 'Slow lane'",
      "m = input.enum(Mode.fast, \"Mode\", options=[Mode.fast, Mode.slow])",
    ].join('\n');
    const m = declarePineInputs(script).find((d) => d.title === 'Mode');
    expect(m?.optionTitles).toEqual({ 'Mode.fast': 'Fast lane', 'Mode.slow': 'Slow lane' });
  });

  test('unresolvable options omit optionTitles entirely (never partial)', () => {
    const mixed = declarePineInputs(
      'x = input.enum(Alpha.one, "X", options=[Alpha.one, Bare, Beta.two])\n' +
        'enum Alpha\n    one = "One"\n',
    ).find((d) => d.title === 'X');
    expect(mixed?.options).toEqual(['Alpha.one', 'Bare', 'Beta.two']);
    expect(mixed?.optionTitles).toBeUndefined();
  });

  test('options with no enum declaration anywhere carry no titles', () => {
    const declared = declarePineInputs(
      'x = input.enum(Alpha.one, "X", options=[Alpha.one, Alpha.two])',
    );
    expect(declared[0]?.optionTitles).toBeUndefined();
  });

  test('non-enum options never carry optionTitles', () => {
    const declared = declarePineInputs(
      's = input.string("a", "S", options=["a", "b"])\nn = input.int(1, "N", options=[1, 2])',
    );
    expect(declared[0]?.optionTitles).toBeUndefined();
    expect(declared[1]?.optionTitles).toBeUndefined();
  });

  test('invalid enum default keeps parsed options + titles (webview flags defval not in options)', () => {
    const declared = declarePineInputs(
      'enum Signal\n    buy = "Buy"\n    sell = "Sell"\nsig = input.enum(Signal.nope, "Signal", options=[Signal.buy, Signal.sell])',
    );
    const sig = declared.find((d) => d.title === 'Signal');
    expect(sig?.value).toBe('Signal.nope');
    expect(sig?.options).toEqual(['Signal.buy', 'Signal.sell']);
    expect(sig?.optionTitles).toEqual({ 'Signal.buy': 'Buy', 'Signal.sell': 'Sell' });
    expect(sig?.options?.includes(String(sig?.defval))).toBe(false);
  });

  test('bare member options resolve titles when exactly one enum declares them', () => {
    const declared = declarePineInputs(
      'enum Speed\n    slow = "Slow lane"\n    fast = "Fast lane"\nx = input.enum("slow", "Kind", options=[slow, fast])',
    );
    const x = declared.find((d) => d.title === 'Kind');
    expect(x?.options).toEqual(['slow', 'fast']);
    expect(x?.optionTitles).toEqual({ slow: 'Slow lane', fast: 'Fast lane' });
  });

  test('bare member declared by two enums is ambiguous and omits optionTitles', () => {
    const declared = declarePineInputs(
      'enum A\n    slow = "A slow"\nenum B\n    slow = "B slow"\nx = input.enum("slow", "Kind", options=[slow])',
    );
    const x = declared.find((d) => d.title === 'Kind');
    expect(x?.options).toEqual(['slow']);
    expect(x?.optionTitles).toBeUndefined();
  });
});
