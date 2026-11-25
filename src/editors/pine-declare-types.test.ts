// Copyright (c) 2026 HOOX · AXIS · hoox-sh (jango_blockchained)
//
// This file is part of axis-ide (hoox-sh/axis-ide-vsce).
//
// axis-ide is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Based on the AXIS PWA test suite for pine-declare-types, extended for the
// ported line scanner and the IDE command's edit-mapping helper.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Pine type1/type2 declaration insertion (host port of the PWA pass).
 */

import { describe, expect, it } from 'bun:test';
import {
  addMissingTypeDeclarations,
  advancePineLineState,
  buildTypePrefix,
  defaultPineLineState,
  inferType1,
  inferType2,
  mapColumnThroughLineEdit,
  parseAssignLine,
  wouldAddTypeDeclarations,
  type PineLineScanState,
} from './pine-declare-types';

describe('parseAssignLine', () => {
  it('parses bare assign', () => {
    const h = parseAssignLine('len = 14');
    expect(h?.name).toBe('len');
    expect(h?.rhs).toBe('14');
    expect(h?.type1).toBeNull();
    expect(h?.type2).toBeNull();
  });

  it('parses var / typed forms', () => {
    const v = parseAssignLine('var float sum = 0.0');
    expect(v?.mode).toBe('var');
    expect(v?.type2).toBe('float');
    expect(v?.name).toBe('sum');
    const s = parseAssignLine('  series float rsi = ta.rsi(close, 14)');
    expect(s?.type1).toBe('series');
    expect(s?.type2).toBe('float');
  });

  it('parses varip and export prefixes', () => {
    const v = parseAssignLine('varip float acc = 0.0');
    expect(v?.mode).toBe('varip');
    expect(v?.type2).toBe('float');
    const e = parseAssignLine('export const int x = 3');
    expect(e?.exportKw).toBe(true);
    expect(e?.type1).toBe('const');
    expect(e?.type2).toBe('int');
  });

  it('rejects := reassignment', () => {
    expect(parseAssignLine('x := 1')).toBeNull();
  });

  it('rejects reserved words and non-assignments', () => {
    expect(parseAssignLine('if = 1')).toBeNull();
    expect(parseAssignLine('float = 1')).toBeNull();
    expect(parseAssignLine('not an assignment')).toBeNull();
  });

  it('captures generic collection types', () => {
    const h = parseAssignLine('array<string> vals = array.from(1.0)');
    expect(h?.name).toBe('vals');
    expect(h?.type2).toBe('array');
    expect(h?.type2Generic).toBe('<string>');
    const nested = parseAssignLine('map<string,float> book = na');
    expect(nested?.type2).toBe('map');
    expect(nested?.type2Generic).toBe('<string,float>');
  });
});

describe('inferType1 / inferType2', () => {
  it('literals → const + type2', () => {
    expect(inferType2('14')).toBe('int');
    expect(inferType2('1.5')).toBe('float');
    expect(inferType2('"hi"')).toBe('string');
    expect(inferType2('true')).toBe('bool');
    expect(inferType2('color.red')).toBe('color');
    expect(inferType1('14', 'int')).toBe('const');
    expect(inferType1('color.red', 'color')).toBe('const');
  });

  it('ta / OHLCV → series float', () => {
    expect(inferType2('ta.rsi(close, 14)')).toBe('float');
    expect(inferType1('ta.rsi(close, 14)', 'float')).toBe('series');
    expect(inferType2('ta.crossover(a, b)')).toBe('bool');
  });

  it('input.* → simple + typed', () => {
    expect(inferType2('input.int(14, "Len")')).toBe('int');
    expect(inferType1('input.int(14, "Len")', 'int')).toBe('simple');
    expect(inferType2('input.float(1.5)')).toBe('float');
    expect(inferType2('input.price(1.5)')).toBe('float');
    expect(inferType2('input.bool(true)')).toBe('bool');
    expect(inferType2('input.string("a")')).toBe('string');
    expect(inferType2('input.timeframe("1D")')).toBe('string');
    expect(inferType2('input.symbol("AAPL")')).toBe('string');
    expect(inferType2('input.session("0930-1600")')).toBe('string');
    expect(inferType2('input.text_area("notes")')).toBe('string');
    expect(inferType2('input.color(#ff0000)')).toBe('color');
    expect(inferType2('input.source(close)')).toBe('float');
    expect(inferType2('input(14)')).toBe('float');
    expect(inferType1('input.timeframe("1D")', 'string')).toBe('simple');
  });

  it('empty / whitespace RHS → null', () => {
    expect(inferType2('')).toBeNull();
    expect(inferType2('   ')).toBeNull();
    expect(inferType1('', null)).toBeNull();
  });

  it('comparison and boolean expressions → bool', () => {
    expect(inferType2('close > open')).toBe('bool');
    expect(inferType2('ta.crossover(a, b)')).toBe('bool');
    expect(inferType2('crossover(a, b)')).toBe('bool');
    expect(inferType2('rising(x, 2)')).toBe('bool');
    expect(inferType2('a == b and c > d')).toBe('bool');
    expect(inferType2('not found')).toBe('bool');
    // comparison mixed with arithmetic is not a clean bool
    expect(inferType2('close + open > 1')).not.toBe('bool');
  });

  it('colors: hex, rgb/new/from_gradient, named palette', () => {
    expect(inferType2('#ff0000')).toBe('color');
    expect(inferType2('#fff')).toBe('color');
    expect(inferType2('#ff000080')).toBe('color');
    expect(inferType2('color.rgb(255, 0, 0)')).toBe('color');
    expect(inferType2('color.new(color.red, 50)')).toBe('color');
    expect(inferType2('color.from_gradient(1, 0, 2, color.red, color.green)')).toBe('color');
    expect(inferType2('color.navy')).toBe('color');
    expect(inferType1('#ff0000', 'color')).toBe('const');
    expect(inferType1('color.red', 'color')).toBe('const');
  });

  it('drawing constructors → that type', () => {
    expect(inferType2('line.new(bar_index, 1, bar_index, 2)')).toBe('line');
    expect(inferType2('label.new(bar_index, close, "x")')).toBe('label');
    expect(inferType2('box.new(0, 0, 1, 1)')).toBe('box');
    expect(inferType2('table.new(position.top_right, 2, 2)')).toBe('table');
    expect(inferType2('polyline.new(pts)')).toBe('polyline');
    expect(inferType1('line.new(0, 0, 1, 1)', 'line')).toBe('series');
  });

  it('string helpers and syminfo/timeframe → string (except numeric)', () => {
    // NB: faithful port of the PWA heuristic — str.format is typed float there.
    expect(inferType2('str.format("{0}", close)')).toBe('float');
    expect(inferType2('str.tonumber("1.5")')).toBe('float');
    expect(inferType2('syminfo.tickerid')).toBe('string');
    expect(inferType2('timeframe.period')).toBe('string');
  });

  it('int / float literals incl. exponents', () => {
    expect(inferType2('-3')).toBe('int');
    expect(inferType2('.5')).toBe('float');
    expect(inferType2('1.')).toBe('float');
    expect(inferType2('1e3')).toBe('float');
    expect(inferType2('+2.5e-2')).toBe('float');
    expect(inferType1('1e3', 'float')).toBe('const');
    expect(inferType1('"s"', 'string')).toBe('const');
    expect(inferType1('true', 'bool')).toBe('const');
    expect(inferType1('na', null)).toBe('const');
  });

  it('bar_index / barssince → int, series for ta.* / OHLCV', () => {
    expect(inferType2('bar_index')).toBe('int');
    expect(inferType2('barssince(ta.crossover(close, open))')).toBe('int');
    expect(inferType2('close > open')).toBe('bool');
    expect(inferType1('bar_index', 'int')).toBe('series');
    expect(inferType2('close')).toBe('float');
    expect(inferType1('close', 'float')).toBe('series');
    expect(inferType1('math.max(close, open)', 'float')).toBe('series');
    expect(inferType1('request.security(syminfo.tickerid, "1D", close)', 'float')).toBe('series');
    expect(inferType2('math.round(close)')).toBe('float');
  });

  it('ternary prefers the matching / float-promoted branch type', () => {
    expect(inferType2('cond ? 1 : 2')).toBe('int');
    expect(inferType2('cond ? 1 : 1.5')).toBe('float');
    expect(inferType2('cond ? "a" : "b"')).toBe('string');
    expect(inferType2('cond ? true : false')).toBe('bool');
    expect(inferType2('cond ? 1 : true')).toBe('float'); // int+bool → float
    expect(inferType2('cond ? "a" : unknownCall()')).toBe('string'); // a || b fallback
  });

  it('arithmetic: int-only stays int, float-ish → float', () => {
    expect(inferType2('1 + 2')).toBe('int');
    expect(inferType2('close + 1')).toBe('float');
    expect(inferType2('2 * 3 - 4 / 5')).toBe('int');
  });

  it('unknown expressions → null', () => {
    expect(inferType2('myFunc()')).toBeNull();
    expect(inferType1('myFunc()', null)).toBeNull();
  });

  it('int/bool/string/color without series refs → simple; float → series', () => {
    expect(inferType1('someInput', 'int')).toBe('simple');
    expect(inferType1('someInput', 'bool')).toBe('simple');
    expect(inferType1('someInput', 'string')).toBe('simple');
    // A float RHS with no literal const evidence defaults to series.
    expect(inferType1('whatever', 'float')).toBe('series');
  });
});

describe('addMissingTypeDeclarations', () => {
  it('annotates a typical untyped indicator', () => {
    const src = `//@version=6
indicator("RSI")
len = 14
src = close
rsi = ta.rsi(src, len)
up = ta.crossover(rsi, 50)
plot(rsi)
`;
    const { source, changed, edits } = addMissingTypeDeclarations(src);
    expect(changed).toBeGreaterThanOrEqual(3);
    expect(source).toContain('const int len = 14');
    expect(source).toContain('series float src = close');
    expect(source).toContain('series float rsi = ta.rsi(src, len)');
    expect(source).toMatch(/series bool up = ta\.crossover/);
    expect(edits.every((e) => e.line >= 1)).toBe(true);
  });

  it('handles empty input', () => {
    const { source, changed, edits } = addMissingTypeDeclarations('');
    expect(source).toBe('');
    expect(changed).toBe(0);
    expect(edits).toEqual([]);
  });

  it('normalizes CRLF line endings', () => {
    const { source, changed } = addMissingTypeDeclarations('a = 1\r\nb = 2.5\r\n');
    expect(changed).toBe(2);
    expect(source).toBe('const int a = 1\nconst float b = 2.5\n');
  });

  it('keeps fully typed lines (type1 + type2)', () => {
    const src = `series float x = close\nconst int y = 1\n`;
    const { changed, source } = addMissingTypeDeclarations(src);
    expect(changed).toBe(0);
    expect(source).toBe(src);
  });

  it('adds missing type1 when only type2 is present', () => {
    const src = `int y = 1\n`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(1);
    expect(source).toContain('const int y = 1');
  });

  it('adds missing type2 when only type1 is present', () => {
    const src = `const y = 1.5\n`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(1);
    expect(source).toContain('const float y = 1.5');
  });

  it('uses last-run series names as series float hints', () => {
    const src = `foo = bar + 1\n`;
    const { source, changed } = addMissingTypeDeclarations(src, {
      seriesNames: ['foo'],
    });
    expect(changed).toBe(1);
    expect(source).toContain('series float foo = bar + 1');
  });

  it('preserves var / varip and indent', () => {
    const src = `    var sum = 0.0\n`;
    const { source } = addMissingTypeDeclarations(src);
    expect(source).toMatch(/^\s{4}var (?:const |simple |series )?float sum = 0\.0/m);
  });

  it('keeps generic args when adding a type1 qualifier', () => {
    const src = 'array<string> vals = str.split("1|2", "|")\n';
    const { source } = addMissingTypeDeclarations(src);
    expect(source).toContain('array<string> vals');
    expect(source).not.toMatch(/\barray vals\b/);
  });

  it('skips comments and function defs', () => {
    const src = `// x = 1
f(a) =>
    a + 1
y = 2
`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(source).toContain('// x = 1');
    expect(source).toContain('f(a) =>');
    expect(changed).toBe(1);
    expect(source).toContain('const int y = 2');
  });

  it('skips control-flow and export-only lines', () => {
    const src = 'if close > open\n    x = 1\nexport method f() =>\nexport enum Foo\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    // The indented `x = 1` under `if` is still an assignment and gets typed —
    // only the control/keyword lines themselves are skipped.
    expect(source).toContain('if close > open');
    expect(source).toContain('export method f() =>');
    expect(source).toContain('export enum Foo');
    expect(changed).toBe(1);
  });

  it('skips lines inside block comments (single and multi-line)', () => {
    const src = `/*\ny = 1\n*/\nz = 2\n`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(source).toContain('y = 1');
    expect(changed).toBe(1);
    expect(source).toContain('const int z = 2');
    // A trailing comment after the RHS defeats rhs inference (faithful to the
    // PWA): the line is left alone, but the scanner still closes the comment on
    // the same line, so the next line is processed normally.
    const src2 = 'a = 1 /* trailing */\nb = 2\n';
    const r2 = addMissingTypeDeclarations(src2);
    expect(r2.source).toContain('a = 1 /* trailing */');
    expect(r2.source).toContain('const int b = 2');
  });

  it('skips lines inside triple-quoted strings', () => {
    const src = 'x = """\ny = 1\n"""\nz = 3\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    // The opening line is a normal assignment (const string); lines inside the
    // string are skipped; the line after the closing delimiter is processed.
    expect(source).toContain('const string x = """');
    expect(source).toContain('\ny = 1\n');
    expect(source).toContain('const int z = 3');
    expect(changed).toBe(2);
  });

  it('handles single-line strings with comment markers inside', () => {
    const src = 'u = "// not a comment"\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(1);
    expect(source).toContain('const string u = "// not a comment"');
  });

  it('handles escaped quotes inside strings without ending them', () => {
    const src = 'q = "a \\" b"\nw = 2\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(2);
    expect(source).toContain('const string q = "a \\" b"');
  });

  it('lines starting inside a single-quoted string are skipped', () => {
    const src = "s = 'abc\nstill string y = 9\n";
    const { source, changed } = addMissingTypeDeclarations(src);
    // `s = 'abc` starts an unterminated string; the second line is inside it.
    expect(changed).toBe(1);
    expect(source).toContain('const string s = \'abc');
    expect(source).toContain('still string y = 9');
  });

  it('keeps already-typed varip / export lines untouched', () => {
    const src = 'varip const float total = 0.0\nexport const int LIMIT = 10\n';
    const { changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(0);
    // varip without a type1 qualifier gets one added:
    const r2 = addMissingTypeDeclarations('varip float total = 0.0\n');
    expect(r2.source).toBe('varip const float total = 0.0\n');
  });

  it('honors addType1 / addType2 option switches', () => {
    const only2 = addMissingTypeDeclarations('x = 1\n', { addType1: false });
    expect(only2.source).toBe('int x = 1\n');
    const only1 = addMissingTypeDeclarations('x = close\n', { addType2: false });
    expect(only1.changed).toBe(0);
    expect(only1.source).toBe('x = close\n');
    const neither = addMissingTypeDeclarations('x = 1\n', {
      addType1: false,
      addType2: false,
    });
    expect(neither.changed).toBe(0);
    expect(neither.source).toBe('x = 1\n');
  });

  it('returns original line text when already correct', () => {
    const src = 'const int final = 1\n';
    const { source, edits } = addMissingTypeDeclarations(src);
    expect(source).toBe(src);
    expect(edits).toEqual([]);
  });

  it('wouldAddTypeDeclarations mirrors changed', () => {
    expect(wouldAddTypeDeclarations('x = 1\n')).toBe(true);
    expect(wouldAddTypeDeclarations('const int x = 1\n')).toBe(false);
  });
});

describe('buildTypePrefix', () => {
  it('returns null when nothing needs adding', () => {
    const out = buildTypePrefix(
      {
        indent: '',
        exportKw: false,
        mode: null,
        type1: 'const',
        type2: 'int',
        type2Generic: '',
        name: 'x',
        rhs: '1',
        raw: 'const int x = 1',
      },
      'const',
      'int',
      {},
    );
    expect(out).toBeNull();
  });
});

describe('advancePineLineState / defaultPineLineState', () => {
  it('returns to a clean state after balanced constructs on one line', () => {
    const s0 = defaultPineLineState();
    const s1 = advancePineLineState('x = 1 // comment', s0);
    expect(s1).toEqual({ inBlockComment: false, stringQuote: null });
    const s2 = advancePineLineState('x = "str" /* tail */ y = 2', s0);
    expect(s2).toEqual({ inBlockComment: false, stringQuote: null });
  });

  it('carries an unterminated block comment across lines', () => {
    let s: PineLineScanState = defaultPineLineState();
    s = advancePineLineState('/* start', s);
    expect(s.inBlockComment).toBe(true);
    s = advancePineLineState('middle', s);
    expect(s.inBlockComment).toBe(true);
    s = advancePineLineState('end */ z = 1', s);
    expect(s.inBlockComment).toBe(false);
  });

  it('carries unterminated strings across lines', () => {
    let s: PineLineScanState = defaultPineLineState();
    s = advancePineLineState('x = "abc', s);
    expect(s.stringQuote).toBe('"');
    s = advancePineLineState('def " more', s);
    expect(s.stringQuote).toBeNull();
    s = advancePineLineState("y = 'abc", defaultPineLineState());
    expect(s.stringQuote).toBe("'");
    s = advancePineLineState("z = '''abc", defaultPineLineState());
    expect(s.stringQuote).toBe("'''");
    s = advancePineLineState("still ' inside", s);
    expect(s.stringQuote).toBe("'''");
    s = advancePineLineState("end ''' trailing", s);
    expect(s.stringQuote).toBeNull();
  });

  it('escaped quote inside a single-line string does not close it', () => {
    const s = advancePineLineState('q = "a \\" b', defaultPineLineState());
    expect(s.stringQuote).toBe('"');
  });

  it('triple-quoted strings ignore backslashes', () => {
    const s = advancePineLineState('x = """a \\ not end"""', defaultPineLineState());
    expect(s.stringQuote).toBeNull();
  });
});

describe('mapColumnThroughLineEdit', () => {
  it('maps columns before, inside, and after an insertion', () => {
    const before = 'int y = 1';
    const after = 'const int y = 1';
    expect(mapColumnThroughLineEdit(before, after, 0)).toBe(0);
    expect(mapColumnThroughLineEdit(before, after, 3)).toBe(9);
    expect(mapColumnThroughLineEdit(before, after, 9)).toBe(15);
  });

  it('keeps columns unchanged when nothing moved before them', () => {
    const before = 'series x = 1';
    const after = 'series float x = 1';
    expect(mapColumnThroughLineEdit(before, after, 0)).toBe(0);
    expect(mapColumnThroughLineEdit(before, after, 7)).toBe(7);
    expect(mapColumnThroughLineEdit(before, after, 13)).toBe(19);
  });

  it('handles identical lines', () => {
    expect(mapColumnThroughLineEdit('abc', 'abc', 2)).toBe(2);
  });

  it('parks a cursor inside the replaced middle at the end of it', () => {
    const before = 'int y = 1';
    const after = 'const str y = 1';
    // 'int' (cols 0-2) is replaced by 'const str'; cursor at col 2 is inside it.
    const mapped = mapColumnThroughLineEdit(before, after, 2);
    expect(mapped).toBe('const str'.length);
  });
});
