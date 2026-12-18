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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CHART_SCHEMA,
  CHART_VIEW_TYPE,
  defaultChartDocument,
  isIdKeyedInputKey,
  migrateStoredInputs,
  normalizeChartDocument,
  parseChartDocument,
  readStoredInputs,
  scriptInputsFromDoc,
  serializeChartDocument,
  translateStoredInputs,
  writeScriptInputs,
} from './chart-document';
import { setLogSink } from '../host/logger';
import { declarePineInputs } from '../run/pine-inputs';

describe('chart document helpers', () => {
  test('prototype-sensitive input keys stay own properties', () => {
    const stored = JSON.parse('{"__proto__":"x","toString":"y"}') as Record<string, unknown>;
    const migrated = migrateStoredInputs(stored, []);
    expect(Object.hasOwn(migrated, '__proto__')).toBe(true);
    expect(migrated['__proto__']).toBe('x');
    expect(Object.hasOwn(migrated, 'toString')).toBe(true);
    expect(Object.getPrototypeOf(migrated)).toBe(Object.prototype);

    const translated = translateStoredInputs(stored);
    expect(Object.hasOwn(translated, '__proto__')).toBe(true);
    expect(translated['toString']).toBe('y');

    const doc = { ...defaultChartDocument(), unknownTopLevel: [['__proto__', 'z']] };
    const parsed = JSON.parse(serializeChartDocument(doc)) as Record<string, unknown>;
    expect(Object.hasOwn(parsed, '__proto__')).toBe(true);
    expect(parsed['__proto__']).toBe('z');
  });

  test('viewType and schema constants', () => {
    expect(CHART_VIEW_TYPE).toBe('axis.chart');
    expect(CHART_SCHEMA).toBe('axis.chart.v1');
  });

  test('defaultChartDocument is axis.chart.v1 with price pane', () => {
    const doc = defaultChartDocument();
    expect(doc.schema).toBe(CHART_SCHEMA);
    expect(doc.panes).toEqual([{ id: 'price', kind: 'price' }]);
    expect(doc.drawings).toEqual([]);
    expect(doc.interval).toBe('1m');
    expect(doc.barsPath).toBe('');
  });

  test('empty / whitespace string parses to default doc', () => {
    expect(parseChartDocument('').ok).toBe(true);
    expect(parseChartDocument('   \n').ok).toBe(true);
    const a = parseChartDocument('');
    const b = parseChartDocument('{}');
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.doc.schema).toBe(CHART_SCHEMA);
      expect(b.doc.schema).toBe(CHART_SCHEMA);
      expect(b.doc.panes[0]?.kind).toBe('price');
    }
  });

  test('rejects non-object JSON text and invalid JSON', () => {
    const arr = parseChartDocument('[1]');
    expect(arr.ok).toBe(false);
    if (!arr.ok) expect(arr.error).toContain('object');

    const bad = parseChartDocument('{');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('invalid JSON');

    const nul = parseChartDocument('null');
    expect(nul.ok).toBe(false);
  });

  test('rejects non-string non-object roots (no silent default)', () => {
    expect(parseChartDocument(undefined).ok).toBe(false);
    expect(parseChartDocument(null).ok).toBe(false);
    expect(parseChartDocument([1, 2]).ok).toBe(false);
    expect(parseChartDocument(42).ok).toBe(false);
    expect(parseChartDocument(true).ok).toBe(false);
    const arr = parseChartDocument([1, 2]);
    if (!arr.ok) expect(arr.error).toContain('string or plain object');
  });

  test('normalize fills defaults and keeps known fields', () => {
    const doc = normalizeChartDocument({
      schema: CHART_SCHEMA,
      symbol: 'ETH/USDT',
      panes: [{ id: 'price', kind: 'price' }, { id: 'bad' }],
      historyBars: 100,
    });
    expect(doc.symbol).toBe('ETH/USDT');
    expect(doc.historyBars).toBe(100);
    expect(doc.panes).toEqual([{ id: 'price', kind: 'price' }]);
    expect(doc.exchange).toBe('');
    expect(doc.barsPath).toBe('');
  });

  test('normalize keeps barsPath', () => {
    const doc = normalizeChartDocument({ barsPath: ' fixtures/sample-bars.csv ' });
    expect(doc.barsPath).toBe('fixtures/sample-bars.csv');
    const text = serializeChartDocument(doc);
    const again = parseChartDocument(text);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.doc.barsPath).toBe('fixtures/sample-bars.csv');
  });

  test('normalize coerces unknown schema and non-positive historyBars to default', () => {
    const doc = normalizeChartDocument({
      schema: 'axis.chart.v0',
      historyBars: -12,
    });
    expect(doc.schema).toBe(CHART_SCHEMA);
    expect(doc.historyBars).toBe(1500);

    const zero = normalizeChartDocument({ historyBars: 0 });
    expect(zero.historyBars).toBe(1500);
  });

  test('serialize round-trips through parse', () => {
    const original = defaultChartDocument();
    original.symbol = 'BTC/USDT';
    original.exchange = 'binance';
    const text = serializeChartDocument(original);
    expect(text.endsWith('\n')).toBe(true);
    const again = parseChartDocument(text);
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.doc.symbol).toBe('BTC/USDT');
      expect(again.doc.exchange).toBe('binance');
      expect(again.doc.schema).toBe(CHART_SCHEMA);
    }
  });

  test('sample fixture is valid axis.chart.v1', () => {
    const path = resolve(__dirname, '../../fixtures/sample.axis.json');
    const raw = readFileSync(path, 'utf8');
    const parsed = parseChartDocument(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.doc.schema).toBe(CHART_SCHEMA);
      expect(parsed.doc.symbol).toBe('BTC/USDT');
    }
  });

  test('walkthrough/examples *.axis.json engine matches hosted default', () => {
    expect(defaultChartDocument().engine).toBe('server');
    const root = resolve(__dirname, '../..');
    const rels = [
      'fixtures/orb.axis.json',
      'fixtures/sample.axis.json',
      'examples/sma.axis.json',
      'examples/strategy.axis.json',
    ];
    for (const rel of rels) {
      const parsed = parseChartDocument(readFileSync(resolve(root, rel), 'utf8'));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.doc.engine).toBe('server');
    }
  });

  test('normalize tolerates empty schema and empty panes list', () => {
    const doc = normalizeChartDocument({
      schema: '',
      panes: [],
      scripts: 'nope',
      drawings: null,
      historyBars: Number.NaN,
    } as Record<string, unknown>);
    expect(doc.schema).toBe(CHART_SCHEMA);
    expect(doc.panes).toEqual([{ id: 'price', kind: 'price' }]);
    expect(doc.scripts).toEqual([]);
    expect(doc.drawings).toEqual([]);
    expect(doc.historyBars).toBe(1500);
  });

  test('parseChartDocument accepts plain objects and valid JSON strings', () => {
    expect(parseChartDocument('{"schema":"axis.chart.v1"}').ok).toBe(true);
    expect(parseChartDocument('false').ok).toBe(false);
    expect(parseChartDocument({ symbol: 'BTC/USDT' }).ok).toBe(true);
  });

  test('scriptInputsFromDoc reads first non-empty scripts[].inputs', () => {
    expect(scriptInputsFromDoc(defaultChartDocument())).toBeUndefined();
    expect(
      scriptInputsFromDoc({
        ...defaultChartDocument(),
        scripts: [{ id: 'a', uri: 'a.pyne', inputs: {} }, { id: 'b', uri: 'b.pyne' }],
      }),
    ).toBeUndefined();
    expect(
      scriptInputsFromDoc({
        ...defaultChartDocument(),
        scripts: [
          { id: 'a', uri: 'a.pyne', inputs: {} },
          { id: 'b', uri: 'b.pyne', inputs: { Length: 9 } },
        ],
      }),
    ).toEqual({ Length: 9 });
    const hostile = defaultChartDocument();
    Object.defineProperty(hostile, 'scripts', {
      get() {
        throw new Error('boom');
      },
    });
    expect(scriptInputsFromDoc(hostile)).toBeUndefined();
  });

  test('writeScriptInputs replaces the stored map verbatim on the first script', () => {
    const created = writeScriptInputs(defaultChartDocument(), { 'input-0-length': 14 });
    expect(created.scripts[0]).toMatchObject({ id: 'script', inputs: { 'input-0-length': 14 } });
    // Replacement (not merge): stale keys from the stored map are gone.
    const merged = writeScriptInputs(
      {
        ...defaultChartDocument(),
        scripts: [{ id: 's', uri: './s.pyne', inputs: { 'input-0-length': 9, Legacy: 'gone' } }],
      },
      { 'input-0-length': 21, 'input-1-source': 'open' },
    );
    expect(merged.scripts[0]).toEqual({
      id: 's',
      uri: './s.pyne',
      inputs: { 'input-0-length': 21, 'input-1-source': 'open' },
    });
    const tidied = writeScriptInputs(
      { ...defaultChartDocument(), scripts: [{ id: 's', uri: './s.pyne', inputs: 3 }] },
      { 'input-0-fast': 5 },
    );
    expect(tidied.scripts[0]).toMatchObject({ id: 's', inputs: { 'input-0-fast': 5 } });
    const json = serializeChartDocument(created);
    expect(json).toContain('"input-0-length": 14');
  });

  test('id-keyed write round-trips through readStoredInputs with declarations', () => {
    const decls = declarePineInputs(
      ['length = input.int(14, "Length")', 'src = input.source(close, "Source")'].join('\n'),
    );
    expect(decls.map((d) => d.id)).toEqual(['input-0-length', 'input-1-src']);
    const written = writeScriptInputs(defaultChartDocument(), {
      'input-0-length': 21,
      'input-1-src': 'open',
    });
    expect(readStoredInputs(written, decls)).toEqual({ Length: 21, Source: 'open' });
    // Same map without declarations passes through untouched.
    expect(readStoredInputs(written)).toEqual({ 'input-0-length': 21, 'input-1-src': 'open' });
  });

  test('legacy title-keyed storage reads through unchanged without declarations', () => {
    const doc = {
      ...defaultChartDocument(),
      scripts: [{ id: 's', uri: './s.pyne', inputs: { Length: 21, On: true } }],
    };
    expect(readStoredInputs(doc)).toEqual({ Length: 21, On: true });
    expect(scriptInputsFromDoc(doc)).toEqual({ Length: 21, On: true });
  });

  test('legacy title-keyed storage is adopted when declarations are known', () => {
    const decls = declarePineInputs('length = input.int(14, "Length")');
    const doc = {
      ...defaultChartDocument(),
      scripts: [{ id: 's', uri: './s.pyne', inputs: { Length: 21 } }],
    };
    const migrated = migrateStoredInputs(doc.scripts[0]?.inputs as Record<string, unknown>, decls);
    expect(migrated).toEqual({ 'input-0-length': 21 });
    expect(readStoredInputs(doc, decls)).toEqual({ Length: 21 });
  });

  test('declaration without varName falls back to input-<index>', () => {
    const decls = declarePineInputs('input.int(7, "Bare")');
    expect(decls[0]?.id).toBe('input-0');
    const doc = {
      ...defaultChartDocument(),
      scripts: [{ id: 's', uri: './s.pyne', inputs: { 'input-0': 7 } }],
    };
    expect(readStoredInputs(doc, decls)).toEqual({ Bare: 7 });
  });

  test('duplicate titles: first declaration wins, later one warns', () => {
    const decls = declarePineInputs(
      ['first = input.int(1, "Same")', 'second = input.int(2, "Same")'].join('\n'),
    );
    const warnings: string[] = [];
    const out = translateStoredInputs(
      { 'input-0-first': 10, 'input-1-second': 20 },
      decls,
      (message) => warnings.push(message),
    );
    expect(out).toEqual({ Same: 10 });
    expect(warnings.some((w) => w.includes('"Same"'))).toBe(true);
  });

  test('stale id-like keys are dropped with a warning; unknown plain keys pass through', () => {
    const decls = declarePineInputs('length = input.int(1, "Length")');
    const warnings: string[] = [];
    const out = translateStoredInputs(
      { 'input-9-gone': 5, 'legacy Custom': 'keep' },
      decls,
      (message) => warnings.push(message),
    );
    expect(out).toEqual({ 'legacy Custom': 'keep' });
    expect(warnings.some((w) => w.includes('input-9-gone'))).toBe(true);
  });

  test('isIdKeyedInputKey matches the declaration id format only', () => {
    expect(isIdKeyedInputKey('input-0')).toBe(true);
    expect(isIdKeyedInputKey('input-12-fooBar')).toBe(true);
    expect(isIdKeyedInputKey('input-')).toBe(false);
    expect(isIdKeyedInputKey('input-1-Foo Bar')).toBe(false);
    expect(isIdKeyedInputKey('input-1-foo1')).toBe(true);
    expect(isIdKeyedInputKey('Length')).toBe(false);
  });

  test('parseChartDocument catches hostile object getters', () => {
    const hostile: Record<string, unknown> = {};
    Object.defineProperty(hostile, 'symbol', {
      enumerable: true,
      get() {
        throw new Error('hostile symbol');
      },
    });
    const result = parseChartDocument(hostile);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('parse failed');
  });

  test('round-trips unknown keys and coerces numeric historyBars', () => {
    const parsed = parseChartDocument(
      '{"schema":"axis.chart.v1","notes":"x","vendor":1,"historyBars":"500"}',
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.doc.historyBars).toBe(500);
    expect(parsed.doc.unknownTopLevel).toEqual([
      ['notes', 'x'],
      ['vendor', 1],
    ]);
    const text = serializeChartDocument(parsed.doc);
    expect(text).not.toContain('unknownTopLevel');
    expect(text.indexOf('"notes"')).toBeLessThan(text.indexOf('"vendor"'));
    const again = JSON.parse(text) as { notes: string; vendor: number; historyBars: number };
    expect(again.notes).toBe('x');
    expect(again.vendor).toBe(1);
    expect(again.historyBars).toBe(500);
    const viaRun = parseChartDocument(JSON.stringify(parsed.doc));
    expect(viaRun.ok).toBe(true);
    if (viaRun.ok) {
      expect(viaRun.doc.unknownTopLevel).toEqual([
        ['notes', 'x'],
        ['vendor', 1],
      ]);
    }
  });

  test('non-numeric historyBars warns instead of silently becoming 1500', () => {
    const warns: string[] = [];
    setLogSink((level, message) => {
      if (level === 'warn') warns.push(message);
    });
    try {
      const bad = normalizeChartDocument({ historyBars: 'nope' });
      expect(bad.historyBars).toBe(1500);
      expect(warns.some((line) => line.includes('historyBars'))).toBe(true);
      warns.length = 0;
      const missing = normalizeChartDocument({ symbol: 'BTC/USDT' });
      expect(missing.historyBars).toBe(1500);
      expect(warns.length).toBe(0);
    } finally {
      setLogSink(null);
    }
  });
});

describe('normalizeChartDocument historyBars with non-primitive values', () => {
  test('object historyBars warns with its JSON text instead of being silent', () => {
    const warns: string[] = [];
    setLogSink((level, message) => {
      if (level === 'warn') warns.push(message);
    });
    try {
      const doc = normalizeChartDocument({ historyBars: { count: 5 } });
      expect(doc.historyBars).toBe(1500);
      expect(
        warns.some((line) => line.includes('historyBars') && line.includes('{"count":5}')),
      ).toBe(true);
    } finally {
      setLogSink(null);
    }
  });

  test('circular historyBars warns with the typeof fallback', () => {
    const warns: string[] = [];
    setLogSink((level, message) => {
      if (level === 'warn') warns.push(message);
    });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    try {
      const doc = normalizeChartDocument({ historyBars: circular });
      expect(doc.historyBars).toBe(1500);
      expect(warns.some((line) => line.includes('historyBars') && line.includes('object'))).toBe(
        true,
      );
    } finally {
      setLogSink(null);
    }
  });
});
