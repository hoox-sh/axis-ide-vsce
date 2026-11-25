// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import {
  LIBRARY_FILE_NEEDS_FOLDER,
  MAX_LIBRARY_IMPORTS,
  libraryCandidatePath,
  libraryRelativeCandidates,
  parsePineLibraryImports,
  resolvePineLibraries,
} from './pine-libraries';

const TWO_IMPORTS = `//@version=6
indicator("t")

import PublishingTradingView/MyLibrary/1
// import Fake/Nope/1
import OtherUser/Helper/2 as Helper

plot(close)
`;

describe('parsePineLibraryImports', () => {
  test('two imports and one comment import yield two imports', () => {
    expect(parsePineLibraryImports(TWO_IMPORTS)).toEqual([
      { namespace: 'PublishingTradingView', name: 'MyLibrary', version: 1 },
      { namespace: 'OtherUser', name: 'Helper', version: 2 },
    ]);
  });

  test('skips blanks, version 0, and dedupes namespace/name/version', () => {
    const script = [
      '',
      'import Ns/Lib/1',
      'import Ns/Lib/1 as Other',
      'import Ns/Lib/0',
      'import 1Bad/Lib/1',
      'import Ns/Lib/1 // second mention',
    ].join('\n');
    expect(parsePineLibraryImports(script)).toEqual([
      { namespace: 'Ns', name: 'Lib', version: 1 },
    ]);
    expect(parsePineLibraryImports('')).toEqual([]);
  });

  test('a trailing comment does not hide a real import', () => {
    expect(parsePineLibraryImports('import Ns/Lib/3 as L // import Fake/Nope/1')).toEqual([
      { namespace: 'Ns', name: 'Lib', version: 3 },
    ]);
  });

  test('caps at 32 unique imports', () => {
    const lines: string[] = [];
    for (let i = 1; i <= MAX_LIBRARY_IMPORTS + 1; i++) lines.push(`import Ns/Lib${i}/1`);
    const found = parsePineLibraryImports(lines.join('\n'));
    expect(found).toHaveLength(MAX_LIBRARY_IMPORTS);
    expect(found[0]).toEqual({ namespace: 'Ns', name: 'Lib1', version: 1 });
    expect(found[MAX_LIBRARY_IMPORTS - 1]).toEqual({
      namespace: 'Ns',
      name: `Lib${MAX_LIBRARY_IMPORTS}`,
      version: 1,
    });
    expect(found.some((imp) => imp.name === `Lib${MAX_LIBRARY_IMPORTS + 1}`)).toBe(false);
  });
});

describe('resolvePineLibraries', () => {
  test('folder resolution finds ns/Name/1.pine before Name.pine', () => {
    const versioned = libraryCandidatePath('/libs', 'ns/Name/1.pine');
    const flat = libraryCandidatePath('/libs', 'Name.pine');
    expect(versioned).toBeTruthy();
    expect(flat).toBeTruthy();
    const order = libraryRelativeCandidates({ namespace: 'ns', name: 'Name', version: 1 });
    expect(order.indexOf('ns/Name/1.pine')).toBeLessThan(order.indexOf('Name.pine'));
    const reads: string[] = [];
    const result = resolvePineLibraries({
      imports: [{ namespace: 'ns', name: 'Name', version: 1 }],
      root: '/libs',
      kind: 'folder',
      readFile: (abs) => {
        reads.push(abs);
        if (abs === versioned) return 'versioned';
        if (abs === flat) return 'flat';
        return undefined;
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.libraries[0]?.source).toBe('versioned');
    expect(reads[0]).toBe(versioned);
    expect(reads).not.toContain(flat);
  });

  test('a .. candidate is rejected', () => {
    expect(libraryCandidatePath('/libs', '../secret.pine')).toBeNull();
    expect(libraryCandidatePath('/libs', 'ns/../../secret.pine')).toBeNull();
    expect(libraryCandidatePath('/libs', '/etc/passwd')).toBeNull();
    expect(libraryCandidatePath('/libs', 'ns/Name/1.pine')).toBe('/libs/ns/Name/1.pine');
    const reads: string[] = [];
    const result = resolvePineLibraries({
      imports: [{ namespace: 'ns', name: 'Name', version: 1 }],
      root: '/libs',
      kind: 'folder',
      readFile: (abs) => {
        reads.push(abs);
        return undefined;
      },
    });
    expect(result.ok).toBe(false);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((abs) => !abs.split(/[/\\]/).includes('..'))).toBe(true);
    expect(reads.every((abs) => abs.startsWith('/libs/'))).toBe(true);
  });

  test('a file pick with two imports is rejected', () => {
    let reads = 0;
    const result = resolvePineLibraries({
      imports: [
        { namespace: 'A', name: 'One', version: 1 },
        { namespace: 'B', name: 'Two', version: 1 },
      ],
      root: '/tmp/One.pine',
      kind: 'file',
      readFile: () => {
        reads += 1;
        return 'export x = 1\n';
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(LIBRARY_FILE_NEEDS_FOLDER);
    expect(reads).toBe(0);
  });

  test('a file pick with one import returns that file as the source', () => {
    const source = '//@version=6\nexport f() => close\n';
    const result = resolvePineLibraries({
      imports: [{ namespace: 'A', name: 'One', version: 1 }],
      root: '/tmp/One.pine',
      kind: 'file',
      readFile: (abs) => (abs === '/tmp/One.pine' ? source : undefined),
    });
    expect(result).toEqual({
      ok: true,
      libraries: [{ namespace: 'A', name: 'One', version: 1, source }],
    });
  });

  test('a non-pine file and an empty file are not used', () => {
    const bad = resolvePineLibraries({
      imports: [{ namespace: 'A', name: 'One', version: 1 }],
      root: '/tmp/One.txt',
      kind: 'file',
      readFile: () => 'export x = 1\n',
    });
    expect(bad.ok).toBe(false);
    const empty = resolvePineLibraries({
      imports: [{ namespace: 'A', name: 'One', version: 1 }],
      root: '/tmp/One.pyne',
      kind: 'file',
      readFile: () => '  \n',
    });
    expect(empty.ok).toBe(false);
    expect(resolvePineLibraries({
      imports: [],
      root: '/libs',
      kind: 'folder',
      readFile: () => 'no',
    })).toEqual({ ok: true, libraries: [] });
  });
});
