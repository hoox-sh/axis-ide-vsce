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

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, utimesSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defaultChartDocument } from '../editors/chart-document';
import {
  clearScriptSourceCacheForTests,
  readScriptSourceCached,
  resolveChartScriptSource,
  scriptSourceCandidates,
} from './script-source';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'axis-script-source-'));
  clearScriptSourceCacheForTests();
});

afterEach(() => {
  clearScriptSourceCacheForTests();
  rmSync(dir, { recursive: true, force: true });
});

const write = (name: string, text: string): string => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};

describe('readScriptSourceCached', () => {
  test('reads a file and serves the cached copy while mtime is unchanged', () => {
    const path = write('rsi.pine', '// v1\n');
    expect(readScriptSourceCached(path)).toBe('// v1\n');
    // Overwrite with same mtime: the cache must win.
    const { mtimeMs, atimeMs } = statSync(path);
    writeFileSync(path, '// v2\n');
    utimesSync(path, atimeMs / 1000, mtimeMs / 1000);
    expect(readScriptSourceCached(path)).toBe('// v1\n');
    // Bump mtime: the cache must miss and re-read.
    const later = new Date(Date.now() + 10_000);
    utimesSync(path, later, later);
    expect(readScriptSourceCached(path)).toBe('// v2\n');
  });

  test('returns undefined for a missing file and for a directory', () => {
    expect(readScriptSourceCached(join(dir, 'nope.pine'))).toBeUndefined();
    expect(readScriptSourceCached(dir)).toBeUndefined();
  });

  test('clearScriptSourceCacheForTests forces a re-read', () => {
    const path = write('macd.pine', 'a');
    expect(readScriptSourceCached(path)).toBe('a');
    writeFileSync(path, 'b');
    const { mtimeMs, atimeMs } = statSync(path);
    utimesSync(path, atimeMs / 1000, mtimeMs / 1000);
    clearScriptSourceCacheForTests();
    expect(readScriptSourceCached(path)).toBe('b');
  });
});

describe('scriptSourceCandidates', () => {
  test('prefers the linked scripts[].uri resolved against the chart dir', () => {
    const doc = {
      ...defaultChartDocument(),
      scripts: [{ uri: './rsi.pine' }],
    };
    const candidates = scriptSourceCandidates(doc, join(dir, 'rsi.axis.json'));
    expect(candidates[0]).toBe(join(dir, 'rsi.pine'));
  });

  test('resolves linked scripts against the sourceFile dir when there is no chart path', () => {
    const sourceFile = write('lib.pine', '// lib\n');
    const doc = {
      ...defaultChartDocument(),
      sourceFile,
      scripts: [{ uri: './lib.pine' }],
    };
    const candidates = scriptSourceCandidates(doc, undefined);
    expect(candidates[0]).toBe(sourceFile);
    expect(candidates).toContain(sourceFile);
  });

  test('includes sourceFile and sibling candidates, deduplicated', () => {
    const sourceFile = join(dir, 'rsi.pine');
    const doc = { ...defaultChartDocument(), sourceFile, scripts: [] };
    const candidates = scriptSourceCandidates(doc, join(dir, 'rsi.axis.json'));
    expect(candidates).toContain(sourceFile);
    expect(new Set(candidates).size).toBe(candidates.length);
    expect(candidates).toContain(join(dir, 'rsi.pyne'));
  });

  test('returns no candidates for an empty doc with no chart path', () => {
    const doc = defaultChartDocument();
    expect(scriptSourceCandidates(doc, undefined)).toEqual([]);
  });

  test('ignores a non-Pine sourceFile so a chart cannot read arbitrary files', () => {
    const doc = {
      ...defaultChartDocument(),
      sourceFile: join(dir, 'secrets.txt'),
      scripts: [{ uri: './secrets.txt' }],
    };
    const candidates = scriptSourceCandidates(doc, join(dir, 'chart.axis.json'));
    expect(candidates).toContain(join(dir, 'chart.pyne'));
    expect(candidates.some((path) => path.endsWith('secrets.txt'))).toBe(false);
    expect(scriptSourceCandidates(doc, undefined)).toEqual([]);
    expect(resolveChartScriptSource(doc, undefined)).toBeUndefined();
  });
});

describe('resolveChartScriptSource', () => {
  test('returns the first readable candidate with its text', () => {
    const path = write('rsi.pine', '// rsi\n');
    const doc = {
      ...defaultChartDocument(),
      scripts: [{ uri: './rsi.pine' }],
    };
    const resolved = resolveChartScriptSource(doc, join(dir, 'rsi.axis.json'));
    expect(resolved).toEqual({ path, text: readFileSync(path, 'utf8') });
  });

  test('returns undefined when nothing resolves', () => {
    const doc = defaultChartDocument();
    expect(resolveChartScriptSource(doc, join(dir, 'missing.axis.json'))).toBeUndefined();
  });
});
