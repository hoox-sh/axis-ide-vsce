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
  inferCollectionType,
  inferType1,
  inferType2,
  mapColumnThroughLineEdit,
  parseAssignLine,
  stripRhsComment,
  walkPineLine,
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
    expect(inferType2('input.time(1700000000000)')).toBe('int');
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
    // str.format returns a string in Pine (the old PWA heuristic said float).
    expect(inferType2('str.format("{0}", close)')).toBe('string');
    expect(inferType2('str.tonumber("1.5")')).toBe('float');
    expect(inferType2('str.length("abc")')).toBe('int');
    expect(inferType2('str.contains(note, "A")')).toBe('bool');
    expect(inferType2('str.startswith(note, "A")')).toBe('bool');
    expect(inferType2('str.format("{0} and {1}", a, b)')).toBe('string');
    expect(inferType2('syminfo.tickerid')).toBe('string');
    expect(inferType2('syminfo.mintick')).toBe('float');
    expect(inferType2('timeframe.period')).toBe('string');
    expect(inferType2('timeframe.multiplier')).toBe('int');
  });

  it('int / float literals incl. exponents', () => {
    expect(inferType2('-3')).toBe('int');
    expect(inferType2('.5')).toBe('float');
    expect(inferType2('1.')).toBe('float');
    expect(inferType2('1e3')).toBe('float');
    expect(inferType2('+2.5e-2')).toBe('float');
    expect(inferType1('1e3', 'float')).toBe('const');
    expect(inferType1('"s"', 'string')).toBe('const');
    expect(inferType1('"""abc"""', 'string')).toBe('const');
    expect(inferType1('true', 'bool')).toBe('const');
    expect(inferType1('na', null)).toBe('const');
    // Literal prefixes are not constants when the expression continues.
    expect(inferType1('"a" + x', 'string')).not.toBe('const');
    expect(inferType1('true and x', 'bool')).not.toBe('const');
    expect(inferType1('#fff + x', 'color')).not.toBe('const');
  });

  it('bar_index / barssince → int, series for ta.* / OHLCV', () => {
    expect(inferType2('bar_index')).toBe('int');
    expect(inferType2('bar_index + 0.5')).toBe('float');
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
    expect(inferType2('close > open ? 1 : 0')).toBe('int');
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

  it('normalizes CRLF line endings when it changes the source', () => {
    const { source, changed } = addMissingTypeDeclarations('a = 1\r\nb = 2.5\r\n');
    expect(changed).toBe(2);
    expect(source).toBe('const int a = 1\nconst float b = 2.5\n');
  });

  it('returns the original CRLF source unchanged when nothing is edited', () => {
    const src = 'series float x = close\r\nconst int y = 1\r\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(0);
    expect(source).toBe(src);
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
    // A trailing comment no longer defeats rhs inference: the comment is
    // stripped for inference only and the written line keeps it.
    const src2 = 'a = 1 /* trailing */\nb = 2\n';
    const r2 = addMissingTypeDeclarations(src2);
    expect(r2.source).toContain('const int a = 1 /* trailing */');
    expect(r2.source).toContain('const int b = 2');
    expect(r2.changed).toBe(2);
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

  it('threads the inferred collection generic into the prefix', () => {
    const out = buildTypePrefix(
      {
        indent: '',
        exportKw: false,
        mode: null,
        type1: null,
        type2: null,
        type2Generic: '',
        name: 'levels',
        rhs: 'array.new<float>(0)',
        raw: 'levels = array.new<float>(0)',
      },
      'series',
      'array',
      {},
      '<float>',
    );
    expect(out).toEqual({
      type1: 'series',
      type2: 'array',
      type2Generic: '<float>',
      prefix: 'series array<float>',
    });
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

describe('parseAssignLine arrow guard', () => {
  it('never parses `x => val` switch branches as assignments', () => {
    expect(parseAssignLine('crossUp => 2')).toBeNull();
    expect(parseAssignLine('    crossUp => 2')).toBeNull();
    // An arrow inside a string literal also rejects — a missed annotation is
    // always safer than a mangled one.
    expect(parseAssignLine('x = "a => b"')).toBeNull();
    expect(parseAssignLine('x = 1')).not.toBeNull();
  });
});

describe('stripRhsComment', () => {
  it('cuts trailing // comments and trims', () => {
    expect(stripRhsComment('5  // trailing note')).toBe('5');
    expect(stripRhsComment('ta.sma(close, 14) // avg')).toBe('ta.sma(close, 14)');
  });

  it('removes closed block-comment segments and keeps scanning', () => {
    expect(stripRhsComment('1 /* keep */')).toBe('1');
    expect(stripRhsComment('f() /* c */ + 2')).toBe('f()  + 2');
  });

  it('cuts everything from an unterminated block comment', () => {
    expect(stripRhsComment('1 /* dangling')).toBe('1');
  });

  it('keeps // and /* inside string literals verbatim', () => {
    expect(stripRhsComment('"https://example.com/x"')).toBe('"https://example.com/x"');
    expect(stripRhsComment('"a // b"')).toBe('"a // b"');
    expect(stripRhsComment('"a /* b"')).toBe('"a /* b"');
  });

  it('honors escaped quotes so a trailing comment after them still cuts', () => {
    expect(stripRhsComment('"a \\" b" // tail')).toBe('"a \\" b"');
    // A lone backslash at the end of an open string does not read past the end.
    expect(stripRhsComment('"a\\')).toBe('"a\\');
  });
});

describe('walkPineLine paren deltas', () => {
  it('counts parens on plain code lines', () => {
    const w = walkPineLine('x = f(a, (b))', defaultPineLineState());
    expect(w.parenDelta).toBe(0);
    const open = walkPineLine('t = table.new(pos, 2, 2,', defaultPineLineState());
    expect(open.parenDelta).toBe(1);
    expect(open.next).toEqual({ inBlockComment: false, stringQuote: null });
  });

  it('ignores parens inside strings and comments', () => {
    const str = walkPineLine('x = ")( "', defaultPineLineState());
    expect(str.parenDelta).toBe(0);
    const comment = walkPineLine('x = 1 // )(', defaultPineLineState());
    expect(comment.parenDelta).toBe(0);
    const block = walkPineLine('x = 1 /* ) */', defaultPineLineState());
    expect(block.parenDelta).toBe(0);
    expect(block.next.inBlockComment).toBe(false);
  });

  it('carries the call-continuation guard across lines in addMissingTypeDeclarations', () => {
    const src = 'panel = table.new(pos, 2, 2,\n    bgcolor = color.black,\n    border = c)\na = 1\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(2);
    expect(source).toContain('series table panel = table.new(pos, 2, 2,');
    expect(source).toContain('    bgcolor = color.black,');
    expect(source).toContain('    border = c)');
    expect(source).toContain('const int a = 1');
  });

  it('clamps a stray closer at zero so one broken line cannot disable the file', () => {
    const { source, changed } = addMissingTypeDeclarations(')\nx = 1\n');
    expect(changed).toBe(1);
    expect(source).toContain('const int x = 1');
  });
});

describe('structural guards: switch, enum, type, call continuations', () => {
  it('leaves switch expressions and their bare-identifier branches untouched', () => {
    const src = `sig = switch
    change > 0 => 1
    crossUp => 2
    => 0
`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(0);
    expect(source).toBe(src);
  });

  it('leaves if-expression headers, bodies, and else branches untouched', () => {
    const src = `zone = if change > 0
    zoneColor
else
    na
`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(0);
    expect(source).toBe(src);
  });

  it('skips enum members and type fields, then resumes on dedent', () => {
    const src = `enum Mode
    OFF = "Off"
    ON = "On"

type Vec
    float x
    float y

y = 2
`;
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(1);
    expect(source).toContain('OFF = "Off"');
    expect(source).not.toContain('const string OFF');
    expect(source).toContain('float x');
    expect(source).toContain('const int y = 2');
    // Comment lines inside a block do not close it.
    const commented = addMissingTypeDeclarations(
      'enum Mode\n    // doc\n    OFF = "Off"\ny = 2\n',
    );
    expect(commented.source).toContain('OFF = "Off"');
    expect(commented.source).toContain('const int y = 2');
    expect(commented.changed).toBe(1);
  });

  it('export enum opens a guarded block too', () => {
    const src = 'export enum Mode\n    OFF = "Off"\ny = 2\n';
    const { source, changed } = addMissingTypeDeclarations(src);
    expect(changed).toBe(1);
    expect(source).toContain('OFF = "Off"');
    expect(source).toContain('const int y = 2');
  });
});

describe('request / clock / input.source inference', () => {
  it('request.* is float even when syminfo or timeframe appears in the args', () => {
    // Regression lock: the syminfo heuristic used to win and type this string.
    expect(inferType2('request.security(syminfo.tickerid, "1D", close)')).toBe('float');
    expect(inferType1('request.security(syminfo.tickerid, "1D", close)', 'float')).toBe('series');
    expect(inferType2('request.dividends()')).toBe('float');
  });

  it('clocks, calendar accessors, and bar offsets are int — not float', () => {
    expect(inferType2('time')).toBe('int');
    expect(inferType2('timenow')).toBe('int');
    expect(inferType2('hour(time)')).toBe('int');
    expect(inferType2('minute(time)')).toBe('int');
    expect(inferType2('year(time)')).toBe('int');
    expect(inferType2('dayofmonth')).toBe('int');
    expect(inferType2('ta.highestbars(high, 14)')).toBe('int');
    expect(inferType2('ta.lowestbars(low, 14)')).toBe('int');
    // ta.barssince(cond) stays int even when the condition compares.
    expect(inferType2('ta.barssince(low == low[1])')).toBe('int');
    expect(inferType1('hour(time)', 'int')).toBe('series');
    expect(inferType1('timenow', 'int')).toBe('series');
  });

  it('a comparison outside the parens is still bool', () => {
    expect(inferType2('str.length(note) > 3')).toBe('bool');
    expect(inferType2('f(a) > g(b)')).toBe('bool');
  });

  it('input.source is series; input.enum has no inferable type', () => {
    // Regression lock: input.source used to be typed `simple float`.
    expect(inferType1('input.source(close, "Source")', 'float')).toBe('series');
    expect(inferType2('input.source(close, "Source")')).toBe('float');
    expect(inferType2('input.enum(Mode.OFF, "Mode")')).toBeNull();
  });
});

describe('inferCollectionType', () => {
  it('captures the kind and normalizes the generic argument list', () => {
    expect(inferCollectionType('array.new<float>(0)')).toEqual({
      type2: 'array',
      generic: '<float>',
    });
    expect(inferCollectionType('map.new<string, float>()')).toEqual({
      type2: 'map',
      generic: '<string,float>',
    });
    expect(inferCollectionType('matrix.new<float>(2, 2)')).toEqual({
      type2: 'matrix',
      generic: '<float>',
    });
  });

  it('returns null without an explicit .new<…> generic', () => {
    expect(inferCollectionType('array.from(1.0, 2.0)')).toBeNull();
    expect(inferCollectionType('array.new(3)')).toBeNull();
    expect(inferCollectionType('array.new<array<int>>(0)')).toBeNull();
    expect(inferCollectionType('ta.sma(close, 14)')).toBeNull();
  });

  it('declares untyped collections with the reconstructed generic', () => {
    const { source, changed, edits } = addMissingTypeDeclarations(
      'levels = array.new<float>(0)\nbook = map.new<string, float>()\n',
    );
    expect(changed).toBe(2);
    expect(source).toBe(
      'series array<float> levels = array.new<float>(0)\nseries map<string,float> book = map.new<string, float>()\n',
    );
    expect(edits[0]?.type2).toBe('array');
    expect(edits[1]?.type2).toBe('map');
  });

  it('repairs a bare collection declaration with the constructor generic', () => {
    const { source, changed } = addMissingTypeDeclarations(
      'array vals = array.new<float>(3)\n',
    );
    expect(changed).toBe(1);
    expect(source).toBe('series array<float> vals = array.new<float>(3)\n');
  });
});

describe('full script set01', () => {
  const SET01 = `//@version=6
indicator("AXIS declare-types set01", overlay = true)

// ── enum / type / method blocks (never rewritten) ──
enum Mode
    OFF = "Off"
    ON = "On"

type Vec
    float x
    float y

method Vec.len(Vec this) =>
    math.sqrt(this.x * this.x + this.y * this.y)

norm(float v) =>
    v > 0 ? v : -v

// ── inputs ──
len = input.int(14, "Length", minval = 1)
src = input.source(close, "Source")
factor = input.float(2.0, "Factor")
showZ = input.bool(true, "Show zone")
tf = input.timeframe("1D", "Timeframe")
note = input.string("hi", "Note")
oscMode = input.enum(Mode.OFF, "Mode")

// ── constants ──
limit = 100
ratio = 1.5
labelText = "AXIS"
active = true
upColor = #26a69a
zoneColor = color.new(color.blue, 70)

// ── series math ──
change = close - close[1]
avg = ta.sma(src, len)
vol = volume
barTime = time
hours = hour(time)
clock = timenow
idx = bar_index
sinceLow = ta.barssince(low == low[1])
hiN = ta.highestbars(high, len)
htfClose = request.security(syminfo.tickerid, tf, close)

// ── conditions ──
isUp = close > open[1]
crossUp = ta.crossover(avg, avg[1])

// ── var / varip ──
var runSum = 0.0
varip ticks = 0

// ── collections ──
levels = array.new<float>(0)
book = map.new<string, float>()
array<float> vals = array.from(1.0, 2.0)

// ── drawings ──
peak = label.new(bar_index, high, "P")
zig = line.new(bar_index, low, bar_index + 1, low)

// ── strings ──
n = str.length(note)
hasAxis = str.contains(labelText, "AXIS")
fmt = str.format("{0} {1}", labelText, note)
url = "https://example.com/x"

// ── trailing comments no longer block inference ──
commented = 5  // trailing note
inline = 1 /* keep */

// ── switch: branches stay untouched ──
sig = switch
    change > 0 => 1
    crossUp => 2
    => 0

// ── if-expression: the header cannot carry a type ──
zone = if change > 0
    zoneColor
else
    na

// ── multi-line call: named args are not declarations ──
panel = table.new(position.top_right, 2, 2,
    bgcolor = color.new(color.black, 60),
    border_color = color.gray)

// ── plots & already-typed lines ──
plot(avg, "Avg", color = upColor)
hline(0, "Zero")
series float prevAvg = avg
const int MAX_BARS = 500
naVal = na
`;

  const SET01_EXPECTED = `//@version=6
indicator("AXIS declare-types set01", overlay = true)

// ── enum / type / method blocks (never rewritten) ──
enum Mode
    OFF = "Off"
    ON = "On"

type Vec
    float x
    float y

method Vec.len(Vec this) =>
    math.sqrt(this.x * this.x + this.y * this.y)

norm(float v) =>
    v > 0 ? v : -v

// ── inputs ──
simple int len = input.int(14, "Length", minval = 1)
series float src = input.source(close, "Source")
simple float factor = input.float(2.0, "Factor")
simple bool showZ = input.bool(true, "Show zone")
simple string tf = input.timeframe("1D", "Timeframe")
simple string note = input.string("hi", "Note")
oscMode = input.enum(Mode.OFF, "Mode")

// ── constants ──
const int limit = 100
const float ratio = 1.5
const string labelText = "AXIS"
const bool active = true
const color upColor = #26a69a
simple color zoneColor = color.new(color.blue, 70)

// ── series math ──
series float change = close - close[1]
series float avg = ta.sma(src, len)
series float vol = volume
series int barTime = time
series int hours = hour(time)
series int clock = timenow
series int idx = bar_index
series int sinceLow = ta.barssince(low == low[1])
series int hiN = ta.highestbars(high, len)
series float htfClose = request.security(syminfo.tickerid, tf, close)

// ── conditions ──
series bool isUp = close > open[1]
series bool crossUp = ta.crossover(avg, avg[1])

// ── var / varip ──
var const float runSum = 0.0
varip const int ticks = 0

// ── collections ──
series array<float> levels = array.new<float>(0)
series map<string,float> book = map.new<string, float>()
array<float> vals = array.from(1.0, 2.0)

// ── drawings ──
series label peak = label.new(bar_index, high, "P")
series line zig = line.new(bar_index, low, bar_index + 1, low)

// ── strings ──
simple int n = str.length(note)
simple bool hasAxis = str.contains(labelText, "AXIS")
simple string fmt = str.format("{0} {1}", labelText, note)
const string url = "https://example.com/x"

// ── trailing comments no longer block inference ──
const int commented = 5  // trailing note
const int inline = 1 /* keep */

// ── switch: branches stay untouched ──
sig = switch
    change > 0 => 1
    crossUp => 2
    => 0

// ── if-expression: the header cannot carry a type ──
zone = if change > 0
    zoneColor
else
    na

// ── multi-line call: named args are not declarations ──
series table panel = table.new(position.top_right, 2, 2,
    bgcolor = color.new(color.black, 60),
    border_color = color.gray)

// ── plots & already-typed lines ──
plot(avg, "Avg", color = upColor)
hline(0, "Zero")
series float prevAvg = avg
const int MAX_BARS = 500
naVal = na
`;

  it('transforms the full script exactly as specified', () => {
    const { source, changed, edits } = addMissingTypeDeclarations(SET01);
    expect(source).toBe(SET01_EXPECTED);
    expect(changed).toBe(37);
    expect(edits).toHaveLength(37);
  });

  it('first and last edits point at the right lines and names', () => {
    const { edits } = addMissingTypeDeclarations(SET01);
    expect(edits[0]).toMatchObject({ line: 20, name: 'len' });
    expect(edits[36]).toMatchObject({ line: 88, name: 'panel' });
    // The exact edit positions: everything else — enum/type blocks, the
    // switch and its branches, the if-expression, the call continuations,
    // input.enum, plots, typed lines, and the na init — stays untouched.
    expect(edits.map((e) => e.line)).toEqual([
      20, 21, 22, 23, 24, 25, // inputs
      29, 30, 31, 32, 33, 34, // constants
      37, 38, 39, 40, 41, 42, 43, 44, 45, 46, // series math
      49, 50, // conditions
      53, 54, // var / varip
      57, 58, // collections
      62, 63, // drawings
      66, 67, 68, 69, // strings
      72, 73, // trailing comments
      88, // multi-line call header
    ]);
    const names = edits.map((e) => e.name);
    expect(names).not.toContain('OFF');
    expect(names).not.toContain('sig');
    expect(names).not.toContain('zone');
    expect(names).not.toContain('bgcolor');
    expect(names).not.toContain('oscMode');
    expect(names).not.toContain('naVal');
  });

  it('is idempotent: the annotated script passes through unchanged', () => {
    const again = addMissingTypeDeclarations(SET01_EXPECTED);
    expect(again.changed).toBe(0);
    expect(again.source).toBe(SET01_EXPECTED);
    expect(wouldAddTypeDeclarations(SET01)).toBe(true);
    expect(wouldAddTypeDeclarations(SET01_EXPECTED)).toBe(false);
  });
});
