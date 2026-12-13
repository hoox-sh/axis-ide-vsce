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
import { CHART_SCHEMA, parseChartDocument } from '../editors/chart-document';
import {
  OPEN_CHART_SOURCE_TOOL,
  OPEN_CHART_VIEW_COLUMN_ACTIVE,
  OPEN_CHART_VIEW_COLUMN_BESIDE,
  chartSourceFromScripts,
  defaultChartDocumentForPine,
  isPineFilePath,
  openChartColumn,
  openChartEditorOptions,
  planSiblingChartOpen,
  resolveChartSourcePath,
  resolveOpenChartReveal,
  serializeSiblingChartDocument,
  siblingAxisJsonPath,
  siblingPineCandidates,
  chartPathForPine,
  chartSaveLocationFromConfig,
  chartTmpFileName,
  chartTmpHash,
  legacyChartPathForPine,
  planChartOpen,
  resolveChartPathForPine,
  dirOfPath,
} from './open-chart';

describe('openChart sibling helper', () => {
  test('openChartEditorOptions disables preview; openChartColumn picks Active or Beside', () => {
    expect(OPEN_CHART_VIEW_COLUMN_ACTIVE).toBe(-1);
    expect(OPEN_CHART_VIEW_COLUMN_BESIDE).toBe(-2);
    expect(openChartColumn(true)).toBe(-2);
    expect(openChartColumn(false)).toBe(-1);
    expect(openChartEditorOptions()).toEqual({
      viewColumn: -1,
      preview: false,
      preserveFocus: false,
    });
    expect(openChartEditorOptions(true).preserveFocus).toBe(true);
  });

  test('resolveOpenChartReveal reuses an already-open sibling chart tab', () => {
    expect(
      resolveOpenChartReveal({
        siblingPath: '/w/rsi.axis.json',
        openChartFsPath: '/w/rsi.axis.json',
      }),
    ).toEqual({ path: '/w/rsi.axis.json', reuseExisting: true });
    expect(
      resolveOpenChartReveal({
        siblingPath: 'C:\\w\\rsi.axis.json',
        openChartFsPath: 'c:/w/rsi.axis.json',
      }),
    ).toEqual({ path: 'C:\\w\\rsi.axis.json', reuseExisting: true });
    expect(
      resolveOpenChartReveal({
        siblingPath: '/w/rsi.axis.json',
        openChartFsPath: '/w/other.axis.json',
      }),
    ).toEqual({ path: '/w/rsi.axis.json', reuseExisting: false });
    expect(
      resolveOpenChartReveal({ siblingPath: '/w/rsi.axis.json', openChartFsPath: null }),
    ).toEqual({ path: '/w/rsi.axis.json', reuseExisting: false });
  });

  test('isPineFilePath accepts known suffixes', () => {
    expect(isPineFilePath('/w/rsi.pyne')).toBe(true);
    expect(isPineFilePath('/w/x.PINE')).toBe(true);
    expect(isPineFilePath('/w/x.pinev5')).toBe(true);
    expect(isPineFilePath('/w/x.axis.json')).toBe(false);
    expect(isPineFilePath('/w/readme.md')).toBe(false);
  });

  test('siblingAxisJsonPath maps stem beside Pine file', () => {
    expect(siblingAxisJsonPath('/proj/indicators/rsi.pyne')).toBe(
      '/proj/indicators/rsi.axis.json',
    );
    expect(siblingAxisJsonPath('C:\\a\\macd.pine')).toBe('C:\\a\\macd.axis.json');
    expect(siblingAxisJsonPath('/a/b.pinescript')).toBe('/a/b.axis.json');
    expect(siblingAxisJsonPath('/a/chart.axis.json')).toBeNull();
    expect(siblingAxisJsonPath('.pyne')).toBeNull();
  });

  test('defaultChartDocumentForPine is axis.chart.v1 with script link', () => {
    const doc = defaultChartDocumentForPine('rsi.pyne');
    expect(doc.schema).toBe(CHART_SCHEMA);
    expect(doc.scripts).toEqual([{ id: 'rsi', uri: './rsi.pyne', inputs: {} }]);
    const round = parseChartDocument(JSON.stringify(doc));
    expect(round.ok).toBe(true);
  });

  test('defaultChartDocumentForPine copies historyBars from setting', () => {
    const doc = defaultChartDocumentForPine('rsi.pyne', { historyBars: 220 });
    expect(doc.historyBars).toBe(220);
  });

  test('defaultChartDocumentForPine copies default symbol, interval, and barsPath', () => {
    const doc = defaultChartDocumentForPine('rsi.pyne', {
      symbol: ' ETH/USDT ',
      interval: '1h',
      barsPath: ' fixtures/sample-bars.csv ',
      exchange: 'coinbase',
    });
    expect(doc.symbol).toBe('ETH/USDT');
    expect(doc.interval).toBe('1h');
    expect(doc.barsPath).toBe('fixtures/sample-bars.csv');
    expect(doc.exchange).toBe('coinbase');
    const blank = defaultChartDocumentForPine('rsi.pyne', { symbol: '  ', interval: '', barsPath: '' });
    expect(blank.symbol).toBe('BTC/USDT');
    expect(blank.interval).toBe('1m');
    expect(blank.barsPath).toBe('');
  });

  test('defaultChartDocumentForPine empty name returns base defaults', () => {
    const doc = defaultChartDocumentForPine('  ');
    expect(doc.schema).toBe(CHART_SCHEMA);
    expect(doc.scripts).toEqual([]);
  });

  test('serializeSiblingChartDocument writes UTF-8 axis.chart.v1 JSON', () => {
    const bytes = serializeSiblingChartDocument('macd.pyne', { historyBars: 90 });
    expect(bytes).toBeInstanceOf(Uint8Array);
    const text = new TextDecoder().decode(bytes);
    const parsed = parseChartDocument(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.doc.scripts).toEqual([{ id: 'macd', uri: './macd.pyne', inputs: {} }]);
      expect(parsed.doc.historyBars).toBe(90);
    }
  });

  test('planSiblingChartOpen writes bytes only when sibling missing', () => {
    const create = planSiblingChartOpen({
      pinePath: '/w/rsi.pyne',
      pineFileName: 'rsi.pyne',
      siblingExists: false,
      historyBarsSetting: 64,
    });
    expect(create.ok).toBe(true);
    if (!create.ok) return;
    expect(create.siblingPath).toBe('/w/rsi.axis.json');
    expect(create.writeBytes).toBeInstanceOf(Uint8Array);
    const bytes = create.writeBytes;
    expect(bytes).toBeInstanceOf(Uint8Array);
    if (!(bytes instanceof Uint8Array)) return;
    const parsed = parseChartDocument(new TextDecoder().decode(bytes));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.doc.historyBars).toBe(64);
    const openExisting = planSiblingChartOpen({
      pinePath: '/w/rsi.pyne',
      pineFileName: 'rsi.pyne',
      siblingExists: true,
      historyBarsSetting: 64,
    });
    expect(openExisting.ok).toBe(true);
    if (openExisting.ok) {
      expect(openExisting.writeBytes).toBeNull();
    }
  });

  test('planSiblingChartOpen copies symbol, interval, and barsPath onto a new sibling', () => {
    const create = planSiblingChartOpen({
      pinePath: '/w/rsi.pyne',
      pineFileName: 'rsi.pyne',
      siblingExists: false,
      symbol: 'ETH/USDT',
      interval: '4h',
      barsPath: 'fixtures/sample-bars.csv',
      exchange: 'bybit',
    });
    expect(create.ok).toBe(true);
    if (!create.ok || !(create.writeBytes instanceof Uint8Array)) return;
    const parsed = parseChartDocument(new TextDecoder().decode(create.writeBytes));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.doc.symbol).toBe('ETH/USDT');
    expect(parsed.doc.interval).toBe('4h');
    expect(parsed.doc.barsPath).toBe('fixtures/sample-bars.csv');
    expect(parsed.doc.exchange).toBe('bybit');
  });

  test('planSiblingChartOpen rejects non-Pine paths', () => {
    const bad = planSiblingChartOpen({
      pinePath: '/w/readme.md',
      pineFileName: 'readme.md',
      siblingExists: false,
    });
    expect(bad.ok).toBe(false);
  });

  test('planSiblingChartOpen rejects empty-stem Pine (.pyne)', () => {
    const bad = planSiblingChartOpen({
      pinePath: '.pyne',
      pineFileName: '.pyne',
      siblingExists: false,
    });
    expect(bad.ok).toBe(false);
  });

  test('planSiblingChartOpen catches hostile path access', () => {
    const hostile = {
      toString() {
        throw new Error('boom');
      },
    };
    const bad = planSiblingChartOpen({
      pinePath: hostile as unknown as string,
      pineFileName: 'x.pyne',
      siblingExists: false,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error).toContain('Open Chart failed');
      expect(bad.error).toContain('boom');
    }
  });

  test('siblingPineCandidates maps axis.json stem to PYNE suffixes', () => {
    expect(siblingPineCandidates('/w/rsi.axis.json')).toEqual([
      '/w/rsi.pyne',
      '/w/rsi.pine',
      '/w/rsi.pinev5',
      '/w/rsi.pinev6',
      '/w/rsi.pinescript',
    ]);
    expect(siblingPineCandidates('/w/rsi.pyne')).toEqual([]);
    expect(siblingPineCandidates('.axis.json')).toEqual([]);
    expect(siblingPineCandidates('')).toEqual([]);
    expect(OPEN_CHART_SOURCE_TOOL).toBe('open-source');
  });

  test('chartSourceFromScripts resolves ./name.pyne and rejects traversal', () => {
    expect(
      chartSourceFromScripts([{ id: 'rsi', uri: './rsi.pyne' }], '/proj/rsi.axis.json'),
    ).toBe('/proj/rsi.pyne');
    expect(
      chartSourceFromScripts([{ uri: 'macd.pine' }], 'C:\\a\\chart.axis.json'),
    ).toBe('C:\\a\\macd.pine');
    expect(chartSourceFromScripts(null, '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([null, 1, { uri: '' }], '/w/x.axis.json')).toBeNull();
    expect(
      chartSourceFromScripts([{ uri: 'https://evil.example/x.pyne' }], '/w/x.axis.json'),
    ).toBeNull();
    expect(chartSourceFromScripts([{ uri: '../secret.pyne' }], '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([{ uri: 'sub/x.pyne' }], '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([{ uri: 'readme.md' }], '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([{ uri: './' }], '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([[{ uri: 'rsi.pyne' }]], '/w/x.axis.json')).toBeNull();
    expect(chartSourceFromScripts([{ uri: 'rsi.pyne' }], 'rsi.axis.json')).toBe(
      'rsi.pyne',
    );
  });

  test('resolveChartSourcePath prefers scripts uri then .pyne candidate', () => {
    expect(
      resolveChartSourcePath('/w/macd.axis.json', [{ uri: './macd.pine' }]),
    ).toBe('/w/macd.pine');
    expect(resolveChartSourcePath('/w/rsi.axis.json')).toBe('/w/rsi.pyne');
    expect(resolveChartSourcePath('/w/readme.md')).toBeNull();
  });
});

describe('chartPathForPine / planChartOpen (location setting)', () => {
  test('config parsing: defaults to tmp, honors file', () => {
    expect(chartSaveLocationFromConfig(undefined)).toBe('tmp');
    expect(chartSaveLocationFromConfig('nonsense')).toBe('tmp');
    expect(chartSaveLocationFromConfig('tmp')).toBe('tmp');
    expect(chartSaveLocationFromConfig('file')).toBe('file');
    expect(chartSaveLocationFromConfig('sibling')).toBe('file');
  });

  test('tmp paths are deterministic, sanitized, and live under <tmp>/axis-charts/<hash>', () => {
    const a = chartPathForPine('/home/u/proj/My Strategy v2.pyne', 'tmp', '/tmp');
    expect(a).toMatch(/^\/tmp\/axis-charts\/[0-9a-f]{10}\/my-strategy-v2\.axis\.json$/i);
    const b = chartPathForPine('/home/u/proj/My Strategy v2.pyne', 'tmp', '/tmp');
    expect(b).toBe(a);
    // Same filename, different directory → different hash directory (no collision)
    const c = chartPathForPine('/home/u/other/My Strategy v2.pyne', 'tmp', '/tmp');
    expect(c).not.toBe(a);
    // Non-Pine input is rejected in both modes
    expect(chartPathForPine('/home/u/proj/readme.md', 'tmp', '/tmp')).toBeNull();
    expect(chartPathForPine('/home/u/proj/readme.md', 'file')).toBeNull();
  });

  test('legacy tmp charts are reused, new charts use the readable path', () => {
    const pine = '/home/u/proj/My Strategy v2.pyne';
    const next = chartPathForPine(pine, 'tmp', '/tmp');
    const legacy = legacyChartPathForPine(pine, '/tmp');
    expect(legacy).toBe(
      `/tmp/axis-charts/My-Strategy-v2-${chartTmpHash(pine)}.axis.json`,
    );
    expect(resolveChartPathForPine(pine, 'tmp', '/tmp', () => false)).toBe(next);
    expect(resolveChartPathForPine(pine, 'tmp', '/tmp', (path) => path === next)).toBe(next);
    expect(resolveChartPathForPine(pine, 'tmp', '/tmp', (path) => path === legacy)).toBe(legacy);
    expect(resolveChartPathForPine(pine, 'file', undefined, () => false)).toBe(
      siblingAxisJsonPath(pine),
    );
  });

  test('tmp file name is filesystem-safe for hostile stems', () => {
    const name = chartTmpFileName('..\\weird/../evil name?.pyne', '/x/evil.pyne');
    expect(name).not.toContain('/');
    expect(name).not.toContain('\\');
    expect(name).not.toContain('..');
    expect(name.endsWith('.axis.json')).toBe(true);
  });

  test('file mode matches legacy sibling behavior', () => {
    const filePath = chartPathForPine('/proj/rsi.pyne', 'file');
    expect(filePath).toBe(siblingAxisJsonPath('/proj/rsi.pyne'));
  });

  test('planChartOpen tmp mode embeds sourceFile; file mode does not', () => {
    const tmpPlan = planChartOpen({
      pinePath: '/proj/rsi.pyne',
      pineFileName: 'rsi.pyne',
      chartExists: false,
      tmpDir: '/tmp',
    });
    if (!tmpPlan.ok) throw new Error(tmpPlan.error);
    expect(tmpPlan.chartPath.startsWith('/tmp/axis-charts/')).toBe(true);
    expect(tmpPlan.writeBytes).toBeDefined();
    const tmpText = new TextDecoder().decode(tmpPlan.writeBytes);
    const tmpDoc = parseChartDocument(tmpText);
    expect(tmpDoc.ok).toBe(true);
    if (tmpDoc.ok) expect(tmpDoc.doc.sourceFile).toBe('/proj/rsi.pyne');

    const legacyPlan = planChartOpen({
      pinePath: '/proj/rsi.pyne',
      pineFileName: 'rsi.pyne',
      chartExists: false,
      chartPath: '/tmp/axis-charts/legacy/rsi.axis.json',
    });
    if (!legacyPlan.ok) throw new Error(legacyPlan.error);
    expect(legacyPlan.chartPath).toBe('/tmp/axis-charts/legacy/rsi.axis.json');

    const filePlan = planChartOpen({
      pinePath: '/proj/rsi.pyne',
      pineFileName: 'rsi.pyne',
      chartExists: false,
      location: 'file',
    });
    if (!filePlan.ok) throw new Error(filePlan.error);
    expect(filePlan.chartPath).toBe('/proj/rsi.axis.json');
    expect(filePlan.writeBytes).toBeDefined();
    const fileText = new TextDecoder().decode(filePlan.writeBytes);
    const fileDoc = parseChartDocument(fileText);
    expect(fileDoc.ok).toBe(true);
    if (fileDoc.ok) expect(fileDoc.doc.sourceFile).toBe('');

    const withDefaults = planChartOpen({
      pinePath: '/proj/rsi.pyne',
      pineFileName: 'rsi.pyne',
      chartExists: false,
      location: 'file',
      symbol: 'ETH/USDT',
      interval: '15m',
      barsPath: 'a/bars.csv',
      exchange: 'coinbase',
    });
    if (!withDefaults.ok || !(withDefaults.writeBytes instanceof Uint8Array)) {
      throw new Error('expected new chart bytes');
    }
    const copied = parseChartDocument(new TextDecoder().decode(withDefaults.writeBytes));
    expect(copied.ok).toBe(true);
    if (copied.ok) {
      expect(copied.doc.symbol).toBe('ETH/USDT');
      expect(copied.doc.interval).toBe('15m');
      expect(copied.doc.barsPath).toBe('a/bars.csv');
      expect(copied.doc.exchange).toBe('coinbase');
      expect(copied.doc.sourceFile).toBe('');
    }

    const existsPlan = planChartOpen({
      pinePath: '/proj/rsi.pyne',
      pineFileName: 'rsi.pyne',
      chartExists: true,
      location: 'file',
    });
    if (!existsPlan.ok) throw new Error(existsPlan.error);
    expect(existsPlan.writeBytes).toBeNull();
  });

  test('chartSourceFromScripts honors baseDir (tmp charts resolve next to their Pine file)', () => {
    expect(
      chartSourceFromScripts([{ id: 'a', uri: './rsi.pyne' }], '/tmp/axis-charts/x.axis.json', '/proj/src'),
    ).toBe('/proj/src/rsi.pyne');
    // default behavior unchanged without baseDir
    expect(chartSourceFromScripts([{ id: 'a', uri: './rsi.pyne' }], '/proj/src/x.axis.json')).toBe(
      '/proj/src/rsi.pyne',
    );
    // baseDir cannot escape via traversal
    expect(
      chartSourceFromScripts([{ id: 'a', uri: '../outside.pyne' }], '/tmp/x.axis.json', '/proj'),
    ).toBeNull();
  });
});

describe('dirOfPath + planChartOpen edges', () => {
  test('dirOfPath returns the parent dir and handles root-ish input', () => {
    expect(dirOfPath('/a/b/c.txt')).toBe('/a/b');
    expect(dirOfPath('/a/b.txt')).toBe('/a');
    expect(dirOfPath('file.txt')).toBe('');
  });

  test('planChartOpen rejects non-Pine input and survives serialization explosions', () => {
    const notPine = planChartOpen({
      pinePath: '/tmp/readme.md',
      pineFileName: 'readme.md',
      chartExists: false,
    });
    expect(notPine.ok).toBe(false);
    const boom = planChartOpen({
      pinePath: '/tmp/x.pyne',
      pineFileName: {
        toString() {
          throw new Error('boom');
        },
      } as unknown as string,
      chartExists: false,
    });
    expect(boom.ok).toBe(false);
    if (!boom.ok) expect(boom.error).toContain('boom');
  });
});
