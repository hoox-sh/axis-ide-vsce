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

/** Maximum slug length (file name safety). */
export const MAX_SLUG_LENGTH = 80;

/** A safe slug: lowercase alphanumerics, single dashes between segments. */
export const SAFE_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** True when `slug` is safe to embed in a file name. */
export function isSafeSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= MAX_SLUG_LENGTH && SAFE_SLUG_RE.test(slug);
}

/**
 * Derive a safe slug suggestion from free text (e.g. the first non-empty
 * line of an untitled post, markdown heading markers stripped).
 * Returns null when nothing slug-able remains.
 */
export function suggestSlug(text: string): string | null {
  const firstLine =
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';
  const withoutHeading = firstLine.replace(/^#{1,6}\s+/, '');
  let slug = withoutHeading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length > MAX_SLUG_LENGTH) {
    slug = slug.slice(0, MAX_SLUG_LENGTH).replace(/-+$/g, '');
  }
  return slug.length > 0 ? slug : null;
}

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
  // `my-post.v1.tvpost` belongs to the same post as `my-post.tvpost`; do not
  // turn the version suffix into part of the slug.
  const withoutVersion = stem.replace(/\.v[1-9][0-9]*$/i, '');
  const slug = withoutVersion
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug.length === 0 || slug.length > MAX_SLUG_LENGTH) return null;
  return slug;
}

/**
 * Derive a slug from a full post path. Recognizes the per-post layout
 * `posts/<slug>/v<N>/post.tvpost`; otherwise falls back to the file base name.
 */
export function slugFromPostPath(path: string): string | null {
  const normalized = String(path ?? '').replace(/\\/g, '/');
  const perPost = /(?:^|\/)posts\/([^/]+)\/v[1-9][0-9]*\/post\.tvpost$/i.exec(normalized);
  if (perPost?.[1]) {
    const slug = perPost[1].toLowerCase();
    return isSafeSlug(slug) ? slug : null;
  }
  const slash = normalized.lastIndexOf('/');
  const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  return slugFromFileName(base);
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
