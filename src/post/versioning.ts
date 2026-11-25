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

/**
 * Pure helpers for the file-backed Post save flow (`.post` / `.tvpost`).
 * The VS Code glue lives in `post-commands.ts`; everything here is unit-tested.
 */

export const POST_FILE_EXTENSIONS = ['.post', '.tvpost'] as const;

export function isPostFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return POST_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Strip a trailing .post/.tvpost (case-insensitive). Returns null if none. */
export function postFileStem(name: string): string | null {
  const lower = name.toLowerCase();
  for (const ext of POST_FILE_EXTENSIONS) {
    if (lower.endsWith(ext)) return name.slice(0, name.length - ext.length);
  }
  return null;
}

/**
 * Derive a safe slug from a post file's base name.
 * Lowercase, any run of non [a-z0-9] becomes a single dash, leading/trailing
 * dashes trimmed. Returns null when nothing safe remains.
 */
export function slugFromFileName(baseName: string): string | null {
  const stem = postFileStem(baseName) ?? baseName;
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug.length === 0 || slug.length > 80) return null;
  return slug;
}

/** Parse `<slug>.v<N>.tvpost` (N ≥ 1). Returns N or null. */
export function parseVersionFileName(name: string, slug: string): number | null {
  const m = new RegExp(`^${escapeRe(slug)}\\.v([1-9][0-9]*)\\.tvpost$`).exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

/** Parse a `v<N>` directory name (per-post layout). Returns N or null. */
export function parseVersionDirName(name: string): number | null {
  const m = /^v([1-9][0-9]*)$/.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Highest version in the list, or 0 when empty. */
export function maxVersion(versions: number[]): number {
  let max = 0;
  for (const v of versions) if (Number.isInteger(v) && v > max) max = v;
  return max;
}

/** Overwrite target: highest existing version, else 1. */
export function overwriteVersion(versions: number[]): number {
  return Math.max(1, maxVersion(versions));
}
