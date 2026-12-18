// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Pure chart-webview input helpers: color parsing, widget choice, and the
 * declaration normalizer. No DOM.
 */

import { describe, expect, test } from 'bun:test';
import {
  alphaHexToTransparency,
  applyChartHostMessage,
  composeColorValue,
  duplicateTitleIndices,
  enumOptionLabels,
  groupInputs,
  initialChartState,
  inlineRows,
  inputColorValue,
  inputMetaLine,
  inputWidget,
  isInvalidDeclaration,
  normalizeInputs,
  normalizePlotLines,
  normalizeTimeframeOptions,
  plotDisplayHidesChart,
  splitHexColor,
  transparencyToAlphaHex,
  validateInput,
  type ChartInputDef,
} from './state';

describe('inputColorValue', () => {
  test('accepts 3-, 6-, and 8-digit hex; rejects named colors', () => {
    expect(inputColorValue('#ABC')).toBe('#aabbcc');
    expect(inputColorValue('#112233')).toBe('#112233');
    expect(inputColorValue('#FFEB3BB3')).toBe('#ffeb3bb3');
    expect(inputColorValue('color.blue')).toBeUndefined();
    expect(inputColorValue('blue')).toBeUndefined();
    expect(inputColorValue(1)).toBeUndefined();
  });
});

describe('inputWidget', () => {
  test('maps each declared type to its control', () => {
    expect(inputWidget({ type: 'bool', value: true })).toEqual({ kind: 'check' });
    expect(inputWidget({ type: 'int', value: 14, min: 1, max: 50, step: 2 })).toEqual({
      kind: 'number',
      step: '2',
      min: 1,
      max: 50,
    });
    expect(inputWidget({ type: 'float', value: 1.5 })).toEqual({ kind: 'number', step: 'any' });
    expect(inputWidget({ type: 'string', value: 'sma', options: ['sma', 'ema'] })).toEqual({
      kind: 'select',
      options: ['sma', 'ema'],
    });
    expect(inputWidget({ type: 'enum', value: 'slow', options: ['slow', 'fast'] })).toEqual({
      kind: 'select',
      options: ['slow', 'fast'],
    });
    expect(inputWidget({ type: 'source', value: 'hl2', options: ['close'] })).toEqual({
      kind: 'select',
      options: ['close'],
    });
    expect(inputWidget({ type: 'color', value: '#abc' })).toEqual({ kind: 'color' });
    expect(inputWidget({ type: 'color', value: '#ffeb3bb3' })).toEqual({ kind: 'color' });
    expect(inputWidget({ type: 'color', value: 'color.blue' })).toEqual({ kind: 'text' });
    for (const type of ['text_area', 'timeframe', 'symbol', 'session', 'time', 'price', 'any']) {
      expect(inputWidget({ type, value: '' })).toEqual({ kind: 'text' });
    }
  });
});

describe('normalizeInputs', () => {
  test('array keeps empty titles, ids, order, defval, and presentation fields', () => {
    const inputs = normalizeInputs([
      {
        id: 'decl-a',
        varName: 'a',
        title: '',
        titleProvided: true,
        type: 'int',
        value: 3,
        defval: 5,
        group: 'Risk',
        inline: 'row',
        tooltip: 'tip',
        display: 'display.status_line',
        confirm: true,
        active: false,
      },
      { varName: 'b', type: 'string', value: 'x' },
      { title: 'c', type: 'bool', value: true },
    ]);
    expect(inputs).toEqual([
      {
        id: 'decl-a',
        varName: 'a',
        title: '',
        titleProvided: true,
        type: 'int',
        value: 3,
        defval: 5,
        group: 'Risk',
        inline: 'row',
        tooltip: 'tip',
        display: 'status_line',
        confirm: true,
        active: false,
      },
      {
        id: 'input-1-b',
        varName: 'b',
        title: 'b',
        titleProvided: false,
        type: 'string',
        value: 'x',
        defval: undefined,
      },
      {
        id: 'input-2',
        varName: '',
        title: 'c',
        titleProvided: true,
        type: 'bool',
        value: true,
        defval: undefined,
      },
    ]);
  });

  test('map shape keeps order, infers int, and keeps defval', () => {
    expect(normalizeInputs({ Length: 9, On: true, Ratio: 1.5, Name: 'x', Empty: '' })).toEqual([
      {
        id: 'input-0',
        varName: '',
        title: 'Length',
        titleProvided: true,
        type: 'int',
        value: 9,
        defval: 9,
      },
      {
        id: 'input-1',
        varName: '',
        title: 'On',
        titleProvided: true,
        type: 'boolean',
        value: true,
        defval: true,
      },
      {
        id: 'input-2',
        varName: '',
        title: 'Ratio',
        titleProvided: true,
        type: 'number',
        value: 1.5,
        defval: 1.5,
      },
      {
        id: 'input-3',
        varName: '',
        title: 'Name',
        titleProvided: true,
        type: 'string',
        value: 'x',
        defval: 'x',
      },
      {
        id: 'input-4',
        varName: '',
        title: 'Empty',
        titleProvided: true,
        type: 'string',
        value: '',
        defval: '',
      },
    ]);
  });

  test('map keeps an empty title key', () => {
    expect(normalizeInputs({ '': 1 })).toEqual([
      {
        id: 'input-0',
        varName: '',
        title: '',
        titleProvided: true,
        type: 'int',
        value: 1,
        defval: 1,
      },
    ]);
  });

  test('array entry without title uses varName, then id; hostile input is empty', () => {
    expect(normalizeInputs([{ varName: 'len', type: 'int', value: 1 }])[0]).toMatchObject({
      id: 'input-0-len',
      title: 'len',
      titleProvided: false,
    });
    expect(normalizeInputs([{ id: 'OnlyId', type: 'int', value: 3 }])[0]).toMatchObject({
      id: 'OnlyId',
      title: 'OnlyId',
      titleProvided: false,
    });
    expect(normalizeInputs('nope')).toEqual([]);
    expect(normalizeInputs(null)).toEqual([]);
    expect(normalizeInputs([null, 'x', 3])).toEqual([]);
  });
});

describe('inputMetaLine', () => {
  const base = (over: Partial<ChartInputDef>): ChartInputDef => ({
    id: 'id-x',
    varName: 'x',
    title: 'X',
    titleProvided: true,
    type: 'int',
    value: 1,
    ...over,
  });

  test('joins type, default, range, step, options, group, inline, confirm', () => {
    expect(
      inputMetaLine(
        base({
          type: 'int',
          value: 14,
          defval: 14,
          min: 1,
          max: 100,
          step: 1,
          group: 'Trend',
          inline: 'sma',
          confirm: true,
        }),
      ),
    ).toBe('int · default 14 · range 1–100 · step 1 · group Trend · inline sma · confirm');
  });

  test('omits missing pieces and display=all', () => {
    expect(inputMetaLine(base({ type: 'string', value: 'x', defval: 'x', display: 'all' }))).toBe(
      'string · default x',
    );
  });

  test('shows one-sided ranges and non-default display', () => {
    expect(inputMetaLine(base({ type: 'float', value: 1.5, min: 0, display: 'status_line' }))).toBe(
      'float · default 1.5 · min 0 · display status_line',
    );
    expect(inputMetaLine(base({ type: 'float', value: 2, max: 9 }))).toBe(
      'float · default 2 · max 9',
    );
  });

  test('formats booleans, option counts, and invalid numbers', () => {
    expect(inputMetaLine(base({ type: 'bool', value: false, defval: false }))).toBe(
      'bool · default false',
    );
    expect(
      inputMetaLine(
        base({ type: 'source', value: 'close', defval: 'close', options: ['open', 'close'] }),
      ),
    ).toBe('source · default close · 2 options');
    expect(inputMetaLine(base({ type: 'float', value: Number.NaN, defval: Number.NaN }))).toBe(
      'float',
    );
    expect(inputMetaLine(base({ type: 'int', value: 3, defval: 3, options: ['3'] }))).toBe(
      'int · default 3 · 1 option',
    );
  });
});

describe('groupInputs', () => {
  const def = (title: string, group?: string): ChartInputDef => ({
    id: `id-${title}`,
    varName: '',
    title,
    titleProvided: true,
    type: 'int',
    value: 1,
    ...(group !== undefined ? { group } : {}),
  });

  test('no groups: a single empty-group section keeps declaration order', () => {
    const sections = groupInputs([def('a'), def('b'), def('c')]);
    expect(sections).toEqual([
      { group: '', defs: [expect.objectContaining({ title: 'a' }), expect.objectContaining({ title: 'b' }), expect.objectContaining({ title: 'c' })] },
    ]);
  });

  test('one section per distinct group, ordered by first appearance, members keep declaration order', () => {
    const sections = groupInputs([def('s1', 'Risk'), def('s2', 'Style'), def('s3', 'Risk'), def('s4', 'Style')]);
    expect(sections.map((s) => s.group)).toEqual(['Risk', 'Style']);
    expect(sections[0].defs.map((d) => d.title)).toEqual(['s1', 's3']);
    expect(sections[1].defs.map((d) => d.title)).toEqual(['s2', 's4']);
  });

  test('group matching is case-sensitive', () => {
    const sections = groupInputs([def('a', 'Risk'), def('b', 'risk')]);
    expect(sections.map((s) => s.group)).toEqual(['Risk', 'risk']);
  });

  test('ungrouped defs lead as an unheaded section, in declaration order', () => {
    const sections = groupInputs([def('g', 'Risk'), def('u1'), def('g2', 'Risk'), def('u2')]);
    expect(sections.map((s) => s.group)).toEqual(['', 'Risk']);
    expect(sections[0].defs.map((d) => d.title)).toEqual(['u1', 'u2']);
    expect(sections[1].defs.map((d) => d.title)).toEqual(['g', 'g2']);
  });

  test('empty and whitespace-only group strings mean ungrouped', () => {
    const sections = groupInputs([def('a', ''), def('b', '   '), def('c', 'Risk')]);
    expect(sections.map((s) => s.group)).toEqual(['', 'Risk']);
    expect(sections[0].defs.map((d) => d.title)).toEqual(['a', 'b']);
  });
});

describe('duplicateTitleIndices', () => {
  let n = 0;
  const def = (title: string): ChartInputDef => ({
    id: `id-${n++}`,
    varName: '',
    title,
    titleProvided: true,
    type: 'int',
    value: 1,
  });

  test('no duplicates → empty set', () => {
    expect([...duplicateTitleIndices([def('a'), def('b'), def('c')])]).toEqual([]);
  });

  test('two declarations sharing a title are both flagged', () => {
    const defs = [def('a'), def('Same'), def('b'), def('Same')];
    expect([...duplicateTitleIndices(defs)].sort((x, y) => x - y)).toEqual([1, 3]);
  });

  test('three-way duplicate flags all three', () => {
    const defs = [def('x'), def('x'), def('y'), def('x')];
    expect([...duplicateTitleIndices(defs)].sort((a, b) => a - b)).toEqual([0, 1, 3]);
  });

  test('empty titles never collide', () => {
    const defs = [def(''), def(''), def('')];
    expect([...duplicateTitleIndices(defs)]).toEqual([]);
  });

  test('matching is exact and case-sensitive', () => {
    const defs = [def('Len'), def('len'), def('Len ')];
    expect([...duplicateTitleIndices(defs)]).toEqual([]);
  });
});

describe('inlineRows', () => {
  const def = (title: string, inline?: string): ChartInputDef => ({
    id: `id-${title}`,
    varName: '',
    title,
    titleProvided: true,
    type: 'int',
    value: 1,
    ...(inline !== undefined ? { inline } : {}),
  });

  test('empty input yields no rows', () => {
    expect(inlineRows([])).toEqual([]);
  });

  test('defs without inline each get their own row', () => {
    expect(inlineRows([def('a'), def('b')]).map((r) => r.map((d) => d.title))).toEqual([['a'], ['b']]);
  });

  test('same inline key merges into one row, declaration order kept', () => {
    const rows = inlineRows([def('a', 'row'), def('b', 'row'), def('c', 'row')]);
    expect(rows.map((r) => r.map((d) => d.title))).toEqual([['a', 'b', 'c']]);
  });

  test('non-consecutive declarations with the same key still share a row, row position set by first appearance', () => {
    const rows = inlineRows([def('a', 'x'), def('b'), def('c', 'x')]);
    expect(rows.map((r) => r.map((d) => d.title))).toEqual([['a', 'c'], ['b']]);
  });

  test('empty-string and undefined inline never group', () => {
    const rows = inlineRows([def('a', ''), def('b', ''), def('c')]);
    expect(rows.map((r) => r.map((d) => d.title))).toEqual([['a'], ['b'], ['c']]);
  });

  test('inline keys are case-sensitive and rows keep first-appearance order', () => {
    const rows = inlineRows([def('a', 'x'), def('b', 'X'), def('c', 'x'), def('d', 'y')]);
    expect(rows.map((r) => r.map((d) => d.title))).toEqual([['a', 'c'], ['b'], ['d']]);
  });

  test('a single declaration with an inline key is a normal one-def row', () => {
    expect(inlineRows([def('solo', 'row')]).map((r) => r.map((d) => d.title))).toEqual([['solo']]);
  });
});

describe('validateInput', () => {
  const def = (over: Partial<ChartInputDef>): ChartInputDef => ({
    id: 'id',
    varName: '',
    title: 't',
    titleProvided: true,
    type: 'float',
    value: 0,
    ...over,
  });

  test('invalid declaration: defval outside options is read-only error', () => {
    const d = def({ type: 'string', options: ['a', 'b'], defval: 'c' });
    expect(validateInput(d, 'a')).toEqual({
      code: 'invalid-declaration',
      message: "This input's default is not valid for its options.",
    });
  });

  test('valid declaration passes', () => {
    const d = def({ type: 'string', options: ['a', 'b'], defval: 'a' });
    expect(validateInput(d, 'b')).toBeNull();
  });

  test('options: value not in list', () => {
    const d = def({ type: 'string', options: ['a', 'b'], defval: 'a' });
    expect(validateInput(d, 'zzz')).toEqual({ code: 'options', message: 'Choose one of the listed values.' });
  });

  test('empty numeric is rejected', () => {
    expect(validateInput(def({ type: 'int' }), '')).toEqual({ code: 'number', message: 'Enter a number.' });
    expect(validateInput(def({ type: 'int' }), 'abc')).toEqual({ code: 'number', message: 'Enter a number.' });
  });

  test('int rejects non-integers, ok for integer strings', () => {
    const d = def({ type: 'int' });
    expect(validateInput(d, 2.5)).toEqual({ code: 'integer', message: 'Use a whole number.' });
    expect(validateInput(d, '3.0')).toBeNull();
    expect(validateInput(d, 4)).toBeNull();
  });

  test('min/max bounds are inclusive', () => {
    const d = def({ type: 'float', min: 0, max: 10 });
    expect(validateInput(d, -0.5)).toEqual({ code: 'min', message: 'Minimum is 0.' });
    expect(validateInput(d, 0)).toBeNull();
    expect(validateInput(d, 10)).toBeNull();
    expect(validateInput(d, 10.5)).toEqual({ code: 'max', message: 'Maximum is 10.' });
  });

  test('step is measured from min (or zero) and tolerates float dust', () => {
    const d = def({ type: 'float', min: 1, step: 0.5 });
    expect(validateInput(d, 2.5)).toBeNull();
    expect(validateInput(d, 2.6)).toEqual({ code: 'step', message: 'Use steps of 0.5.' });
    const zero = def({ type: 'int', step: 3 });
    expect(validateInput(zero, 9)).toBeNull();
    expect(validateInput(zero, 10)).toEqual({ code: 'step', message: 'Use steps of 3.' });
  });

  test('string length limit is 40960 characters', () => {
    const d = def({ type: 'string' });
    expect(validateInput(d, 'x'.repeat(40960))).toBeNull();
    expect(validateInput(d, 'x'.repeat(40961))).toEqual({
      code: 'length',
      message: 'Limit is 40,960 characters.',
    });
    const area = def({ type: 'text_area' });
    expect(validateInput(area, 'x'.repeat(40961))?.code).toBe('length');
  });

  test('session requires hhmm-hhmm with valid 24h clock values', () => {
    const d = def({ type: 'session' });
    expect(validateInput(d, '0600-1700')).toBeNull();
    expect(validateInput(d, '2359-0000')).toBeNull();
    expect(validateInput(d, '600-170')?.code).toBe('session');
    expect(validateInput(d, '2460-1200')?.code).toBe('session');
    expect(validateInput(d, '0600')?.code).toBe('session');
    expect(validateInput(d, '')?.code).toBe('session');
    expect(validateInput(d, 'nope')).toEqual({
      code: 'session',
      message: 'Use hhmm-hhmm, for example 0600-1700.',
    });
  });

  test('time requires a finite millisecond timestamp', () => {
    const d = def({ type: 'time' });
    expect(validateInput(d, 1700000000000)).toBeNull();
    expect(validateInput(d, Number.NaN)).toEqual({
      code: 'time',
      message: 'Enter a valid date and time.',
    });
  });

  test('bool, unknown types and unlisted strings are accepted', () => {
    expect(validateInput(def({ type: 'bool' }), true)).toBeNull();
    expect(validateInput(def({ type: 'some-future-type' }), 'anything')).toBeNull();
    expect(validateInput(def({ type: 'string' }), 'free text')).toBeNull();
  });

  test('options membership still applies to int selects', () => {
    const d = def({ type: 'int', options: ['1', '2', '3'], defval: '1' });
    expect(validateInput(d, 2)).toBeNull();
    expect(validateInput(d, '2')).toBeNull();
    expect(validateInput(d, 4)?.code).toBe('options');
  });
});

describe('color helpers', () => {
  test('splitHexColor handles 3/6/8 digits and rejects junk', () => {
    expect(splitHexColor('#abc')).toEqual({ hex: '#aabbcc', alpha: 'ff' });
    expect(splitHexColor('#A0B1C8')).toEqual({ hex: '#a0b1c8', alpha: 'ff' });
    expect(splitHexColor('#ff008040')).toEqual({ hex: '#ff0080', alpha: '40' });
    expect(splitHexColor('blue')).toBeNull();
    expect(splitHexColor('#12345')).toBeNull();
  });

  test('alphaHexToTransparency maps ff→0 and 00→100', () => {
    expect(alphaHexToTransparency('ff')).toBe(0);
    expect(alphaHexToTransparency('00')).toBe(100);
    expect(alphaHexToTransparency('80')).toBe(50);
    expect(alphaHexToTransparency('zz')).toBe(0);
  });

  test('transparencyToAlphaHex clamps and round-trips', () => {
    expect(transparencyToAlphaHex(0)).toBe('ff');
    expect(transparencyToAlphaHex(100)).toBe('00');
    expect(transparencyToAlphaHex(50)).toBe('80');
    expect(transparencyToAlphaHex(-5)).toBe('ff');
    expect(transparencyToAlphaHex(500)).toBe('00');
    expect(transparencyToAlphaHex(Number.NaN)).toBe('ff');
  });

  test('composeColorValue builds #rrggbbaa or null', () => {
    expect(composeColorValue('#ff0000', 0)).toBe('#ff0000ff');
    expect(composeColorValue('#ff0000', 100)).toBe('#ff000000');
    expect(composeColorValue('#ff0000', 50)).toBe('#ff000080');
    expect(composeColorValue('red', 0)).toBeNull();
  });
});

describe('isInvalidDeclaration', () => {
  test('detects defval outside options; requires defval to be comparable', () => {
    expect(isInvalidDeclaration({ options: ['a'], defval: 'b' })).toBe(true);
    expect(isInvalidDeclaration({ options: ['a'], defval: 'a' })).toBe(false);
    expect(isInvalidDeclaration({ options: ['1', '2'], defval: 2 })).toBe(false);
    expect(isInvalidDeclaration({ options: ['1'], defval: 2 })).toBe(true);
    expect(isInvalidDeclaration({ options: [], defval: 'x' })).toBe(false);
    expect(isInvalidDeclaration({ options: ['a'] })).toBe(false);
    expect(isInvalidDeclaration({})).toBe(false);
  });
});

describe('normalizeInputs — enum option titles', () => {
  test('accepts {value,title} option entries and carries titles', () => {
    const [input] = normalizeInputs([
      {
        id: 'e1',
        type: 'enum',
        value: 'Signal.buy',
        defval: 'Signal.buy',
        options: [
          { value: 'Signal.buy', title: 'Buy signal' },
          { value: 'Signal.sell', title: 'Sell signal' },
        ],
      },
    ]);
    expect(input?.options).toEqual(['Signal.buy', 'Signal.sell']);
    expect(input?.optionTitles).toEqual({
      'Signal.buy': 'Buy signal',
      'Signal.sell': 'Sell signal',
    });
  });

  test('partial or missing titles are dropped entirely (no mixed states)', () => {
    const [partial] = normalizeInputs([
      {
        type: 'enum',
        value: 'a',
        options: [
          { value: 'a', title: 'A' },
          { value: 'b' },
        ],
      },
    ]);
    expect(partial?.options).toEqual(['a', 'b']);
    expect(partial?.optionTitles).toBeUndefined();
  });

  test('sidecar optionTitles map is honored only when it covers every option', () => {
    const [full] = normalizeInputs([
      {
        type: 'enum',
        value: 'x',
        options: ['x', 'y'],
        optionTitles: { x: 'Ex', y: 'Why' },
      },
    ]);
    expect(full?.optionTitles).toEqual({ x: 'Ex', y: 'Why' });
    const [partial] = normalizeInputs([
      {
        type: 'enum',
        value: 'x',
        options: ['x', 'y'],
        optionTitles: { x: 'Ex' },
      },
    ]);
    expect(partial?.optionTitles).toBeUndefined();
  });

  test('plain string options carry no titles', () => {
    const [input] = normalizeInputs([{ type: 'enum', value: 'x', options: ['x', 'y'] }]);
    expect(input?.options).toEqual(['x', 'y']);
    expect(input?.optionTitles).toBeUndefined();
  });
});

describe('enumOptionLabels', () => {
  test('returns titles when every option is covered', () => {
    expect(
      enumOptionLabels(['a', 'b'], { a: 'Alpha', b: 'Beta' }),
    ).toEqual({ labels: ['Alpha', 'Beta'], titled: true });
  });

  test('falls back to raw identifiers when titles are missing or incomplete', () => {
    expect(enumOptionLabels(['a', 'b'], undefined)).toEqual({
      labels: ['a', 'b'],
      titled: false,
    });
    expect(enumOptionLabels(['a', 'b'], { a: 'Alpha' })).toEqual({
      labels: ['a', 'b'],
      titled: false,
    });
    expect(enumOptionLabels(['a', 'b'], { a: '', b: 'Beta' })).toEqual({
      labels: ['a', 'b'],
      titled: false,
    });
  });

  test('empty option list is untitled', () => {
    expect(enumOptionLabels([], {})).toEqual({ labels: [], titled: false });
  });
});

describe('normalizeTimeframeOptions', () => {
  test('undefined for non-arrays', () => {
    expect(normalizeTimeframeOptions(undefined)).toBeUndefined();
    expect(normalizeTimeframeOptions('1h')).toBeUndefined();
    expect(normalizeTimeframeOptions(7)).toBeUndefined();
    expect(normalizeTimeframeOptions(null)).toBeUndefined();
  });

  test('trims, drops invalid entries, dedupes preserving order', () => {
    expect(
      normalizeTimeframeOptions([' 1h ', '1h', '', 'bogus entry', '4h', '1D', 5, null, '1h']),
    ).toEqual(['1h', '4h', '1D']);
  });

  test('empty array round-trips as empty', () => {
    expect(normalizeTimeframeOptions([])).toEqual([]);
  });

  test('caps nothing but enforces token shape', () => {
    expect(normalizeTimeframeOptions(['x'.repeat(33)])).toEqual([]);
    expect(normalizeTimeframeOptions(['x'.repeat(32)])).toEqual(['x'.repeat(32)]);
  });
});

describe('plot display filtering', () => {
  test('plotDisplayHidesChart follows Pine display bitfields and tokens', () => {
    expect(plotDisplayHidesChart(undefined)).toBe(false);
    expect(plotDisplayHidesChart(0)).toBe(true);
    expect(plotDisplayHidesChart('none')).toBe(true);
    expect(plotDisplayHidesChart('display.none')).toBe(true);
    expect(plotDisplayHidesChart(1)).toBe(false);
    expect(plotDisplayHidesChart(4)).toBe(false);
    expect(plotDisplayHidesChart(15)).toBe(false);
    expect(plotDisplayHidesChart('all')).toBe(false);
    expect(plotDisplayHidesChart('pane')).toBe(false);
    expect(plotDisplayHidesChart('price_scale')).toBe(false);
    expect(plotDisplayHidesChart('pane + data_window')).toBe(false);
    expect(plotDisplayHidesChart(2)).toBe(true);
    expect(plotDisplayHidesChart(8)).toBe(true);
    expect(plotDisplayHidesChart('data_window')).toBe(true);
    expect(plotDisplayHidesChart('status_line')).toBe(true);
    expect(plotDisplayHidesChart('weird')).toBe(false);
  });

  test('normalizePlotLines skips plots hidden from the chart pane', () => {
    const plots = normalizePlotLines(
      undefined,
      {
        close: [1, 2],
        sma2: [1.5, 2],
        equity: [100, 110],
        data: [3, 4],
        status: [5, 6],
        scale: [7, 8],
      },
      {
        close: { kind: 'plot' },
        sma2: { kind: 'plot' },
        equity: { kind: 'plot', display: 0 },
        data: { kind: 'plot', display: 2 },
        status: { kind: 'plot', display: 8 },
        scale: { kind: 'plot', display: 4 },
      },
    );
    expect(plots.map((plot) => plot.id)).toEqual(['close', 'sma2', 'scale']);
    expect(
      normalizePlotLines([1, 2, 3], undefined, { plot: { display: 'none' } }),
    ).toEqual([]);
  });
});

describe('chart.init timeframe handling', () => {
  const base = { theme: 'dark', seriesKey: 'k', panes: [] };

  test('applies valid timeframe and options', () => {
    const { state } = applyChartHostMessage(initialChartState(), 'chart.init', {
      ...base,
      timeframe: '4h',
      timeframeOptions: ['1m', '4h', '1d'],
    });
    expect(state.timeframe).toBe('4h');
    expect(state.timeframeOptions).toEqual(['1m', '4h', '1d']);
  });

  test('missing keys leave prior values alone', () => {
    const first = applyChartHostMessage(initialChartState(), 'chart.init', {
      ...base,
      timeframe: '1h',
      timeframeOptions: ['1h', '1d'],
    }).state;
    const second = applyChartHostMessage(first, 'chart.init', { ...base }).state;
    expect(second.timeframe).toBe('1h');
    expect(second.timeframeOptions).toEqual(['1h', '1d']);
  });

  test('invalid values clear rather than carry stale entries', () => {
    const first = applyChartHostMessage(initialChartState(), 'chart.init', {
      ...base,
      timeframe: '1h',
      timeframeOptions: ['1h', '1d'],
    }).state;
    const second = applyChartHostMessage(first, 'chart.init', {
      ...base,
      timeframe: 'not a timeframe!',
      timeframeOptions: 'nope',
    }).state;
    expect(second.timeframe).toBeUndefined();
    expect(second.timeframeOptions).toBeUndefined();
  });

  test('non-array timeframeOptions becomes undefined; garbage entries are dropped', () => {
    const { state } = applyChartHostMessage(initialChartState(), 'chart.init', {
      ...base,
      timeframeOptions: ['1h', 'bad token', 3, '1h', '1d'],
    });
    expect(state.timeframeOptions).toEqual(['1h', '1d']);
  });
});

