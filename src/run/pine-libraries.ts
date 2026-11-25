// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only
//
/**
 * Pine `import` scan and library-file resolution.
 *
 * A line import is `import <namespace>/<name>/<version>` with an optional
 * `as <alias>`. Resolution is pure: no VS Code, no disk. The caller reads
 * only the candidate paths this module accepts.
 */

import { isAbsolute, join, normalize, relative, sep } from 'node:path';

/** Worker `normalize_libraries` cap. First 32 unique imports win. */
export const MAX_LIBRARY_IMPORTS = 32;

const PINE_SUFFIXES = ['.pine', '.pyne', '.pinescript'] as const;

const IDENT = '[A-Za-z_][A-Za-z0-9_]*';
const IMPORT_LINE = new RegExp(
  `^import\\s+(${IDENT})/(${IDENT})/([1-9]\\d*)(?:\\s+as\\s+${IDENT})?\\s*$`,
);

export type PineLibraryImport = {
  namespace: string;
  name: string;
  version: number;
};

export type ResolvedLibrary = {
  namespace: string;
  name: string;
  version: number;
  source: string;
};

export type LibraryPathKind = 'file' | 'folder';

export type LibraryRead = (absPath: string) => string | undefined;

export type ResolveLibrariesResult =
  | { ok: true; libraries: ResolvedLibrary[] }
  | { ok: false; error: string; missing: PineLibraryImport[] };

export const LIBRARY_FILE_NEEDS_FOLDER =
  'This script imports more than one library. Choose a folder.';

export function importLabel(imp: PineLibraryImport): string {
  return `${imp.namespace}/${imp.name}/${imp.version}`;
}

function importKey(imp: PineLibraryImport): string {
  return importLabel(imp);
}

/** Drop a trailing `//` comment. Import paths use single slashes, never `//`. */
function stripLineComment(line: string): string {
  const at = line.indexOf('//');
  if (at === -1) return line.trim();
  return line.slice(0, at).trim();
}

/**
 * Line scan. Skips blank lines and `//` comments. A comment that mentions
 * `import` does not count. Dedupes by namespace, name, and version.
 */
export function parsePineLibraryImports(script: string): PineLibraryImport[] {
  if (!script) return [];
  const seen = new Set<string>();
  const out: PineLibraryImport[] = [];
  for (const line of script.split(/\r\n|\n|\r/)) {
    if (out.length >= MAX_LIBRARY_IMPORTS) break;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;
    const match = IMPORT_LINE.exec(stripLineComment(trimmed));
    if (!match) continue;
    const namespace = match[1];
    const name = match[2];
    const version = Number(match[3]);
    if (!namespace || !name || !Number.isInteger(version)) continue;
    const imp: PineLibraryImport = { namespace, name, version };
    const key = importKey(imp);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(imp);
  }
  return out;
}

function hasPineSuffix(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return PINE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * Join `rel` under `root`. Rejects `..`, empty segments, and absolute
 * segments so a candidate cannot leave the chosen folder.
 */
export function libraryCandidatePath(root: string, rel: string): string | null {
  if (!root || !rel) return null;
  if (rel.includes('\0') || root.includes('\0')) return null;
  if (isAbsolute(rel)) return null;
  const parts = rel.split(/[/\\]+/);
  if (
    parts.length === 0 ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    return null;
  }
  if (parts.some((part) => isAbsolute(part) || /^[A-Za-z]:$/.test(part))) return null;
  const base = normalize(root);
  const full = normalize(join(base, ...parts));
  const back = relative(base, full);
  if (!back || back === '..' || back.startsWith(`..${sep}`) || isAbsolute(back)) return null;
  return full;
}

/** Search order: versioned file, then `namespace/name`, then `name`. */
export function libraryRelativeCandidates(imp: PineLibraryImport): string[] {
  const stems = [
    `${imp.namespace}/${imp.name}/${imp.version}`,
    `${imp.namespace}/${imp.name}`,
    imp.name,
  ];
  const rels: string[] = [];
  for (const stem of stems) {
    for (const suffix of PINE_SUFFIXES) rels.push(`${stem}${suffix}`);
  }
  return rels;
}

function resolvedOne(imp: PineLibraryImport, source: string): ResolvedLibrary {
  return {
    namespace: imp.namespace,
    name: imp.name,
    version: imp.version,
    source,
  };
}

function missingResult(missing: readonly PineLibraryImport[], error: string): ResolveLibrariesResult {
  return { ok: false, error, missing: [...missing] };
}

/**
 * Resolve import sources from a picked file or folder.
 * A file is allowed only when there is exactly one import.
 * A folder tries each candidate in order; the first non-empty text wins.
 */
export function resolvePineLibraries(opts: {
  imports: readonly PineLibraryImport[];
  root: string;
  kind: LibraryPathKind;
  readFile: LibraryRead;
}): ResolveLibrariesResult {
  const imports = opts.imports;
  if (imports.length === 0) return { ok: true, libraries: [] };
  if (opts.kind === 'file') {
    if (imports.length !== 1) {
      return missingResult(imports, LIBRARY_FILE_NEEDS_FOLDER);
    }
    const only = imports[0];
    if (!only) return missingResult(imports, LIBRARY_FILE_NEEDS_FOLDER);
    if (!hasPineSuffix(opts.root)) {
      return missingResult(
        imports,
        'Choose a .pine, .pyne, or .pinescript file, or a folder of libraries.',
      );
    }
    const text = opts.readFile(opts.root);
    if (typeof text !== 'string' || !text.trim()) {
      return missingResult(imports, `Could not read ${importLabel(only)}.`);
    }
    return { ok: true, libraries: [resolvedOne(only, text)] };
  }

  const libraries: ResolvedLibrary[] = [];
  const missing: PineLibraryImport[] = [];
  for (const imp of imports) {
    let source: string | undefined;
    for (const rel of libraryRelativeCandidates(imp)) {
      const abs = libraryCandidatePath(opts.root, rel);
      if (!abs) continue;
      const text = opts.readFile(abs);
      if (typeof text === 'string' && text.trim()) {
        source = text;
        break;
      }
    }
    if (source === undefined) missing.push(imp);
    else libraries.push(resolvedOne(imp, source));
  }
  if (missing.length > 0) {
    const labels = missing.map(importLabel).join(', ');
    return missingResult(
      missing,
      `Could not find ${labels}. Choose a folder that contains those libraries.`,
    );
  }
  return { ok: true, libraries };
}
