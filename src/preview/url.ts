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
 * URL policy for the post preview (spec §3.4).
 *
 * A URL is accepted only if every invariant holds:
 * - parses with `new URL(raw)`
 * - protocol is exactly `https:`
 * - host is non-empty
 * - no username or password
 * - no control characters, backslashes, or leading/trailing whitespace
 * - not protocol-relative (`//…`) before parsing
 * - length ≤ 2048
 *
 * The normalized `url.href` is returned on success. Anything else is
 * rejected; the caller renders the label plus " (invalid link)" as text.
 * Never call this with HTML escaping in mind — escaping happens in the
 * renderer after validation.
 */

export const MAX_URL_LENGTH = 2048;

export type SanitizeUrlResult =
  | { ok: true; href: string }
  | { ok: false; reason: 'too-long' | 'invalid' };


/** Validate a raw URL candidate against the §3.4 policy. */
export function sanitizeHttpsUrl(raw: string): SanitizeUrlResult {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid' };
  // Leading/trailing whitespace (incl. control whitespace) is not allowed.
  if (raw !== raw.trim()) return { ok: false, reason: 'invalid' };
  if (raw.length === 0) return { ok: false, reason: 'invalid' };
  if (raw.length > MAX_URL_LENGTH) return { ok: false, reason: 'too-long' };
  // Not protocol-relative before parsing.
  if (raw.startsWith('//')) return { ok: false, reason: 'invalid' };
  // No backslashes or control characters anywhere.
  if (raw.includes('\\')) return { ok: false, reason: 'invalid' };
  // Check every code point for control characters (C0, DEL, C1).
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return { ok: false, reason: 'invalid' };
    }
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'invalid' };
  if (!url.hostname) return { ok: false, reason: 'invalid' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'invalid' };
  return { ok: true, href: url.href };
}
