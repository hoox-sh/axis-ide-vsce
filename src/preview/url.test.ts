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
import { MAX_URL_LENGTH, sanitizeHttpsUrl } from './url';

describe('sanitizeHttpsUrl', () => {
  test('accepts a plain https URL and normalizes it', () => {
    const r = sanitizeHttpsUrl('https://example.com/a/b?c=d#e');
    expect(r).toEqual({ ok: true, href: 'https://example.com/a/b?c=d#e' });
  });

  test('accepts https with explicit port and path', () => {
    const r = sanitizeHttpsUrl('https://example.com:8443/path');
    expect(r).toEqual({ ok: true, href: 'https://example.com:8443/path' });
  });

  test('accepts scheme in any case (normalized by URL parser)', () => {
    const r = sanitizeHttpsUrl('HTTPS://EXAMPLE.com/');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.href.startsWith('https://')).toBe(true);
  });

  test('rejects http', () => {
    expect(sanitizeHttpsUrl('http://example.com').ok).toBe(false);
  });

  test('rejects javascript:, data:, vbscript:, file:, blob:, about:, vscode:, command:', () => {
    for (const raw of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.com/id',
      'about:blank',
      'vscode://file/etc',
      'command:axis.runScript',
      'mailto:a@b.com',
      'tel:+15551234567',
    ]) {
      expect(sanitizeHttpsUrl(raw).ok, raw).toBe(false);
    }
  });

  test('rejects protocol-relative URLs', () => {
    expect(sanitizeHttpsUrl('//evil.example/x').ok).toBe(false);
  });

  test('rejects URLs with credentials', () => {
    expect(sanitizeHttpsUrl('https://user:pass@evil.example/').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://user@evil.example/').ok).toBe(false);
  });

  test('rejects leading/trailing whitespace', () => {
    expect(sanitizeHttpsUrl(' https://example.com').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://example.com ').ok).toBe(false);
    expect(sanitizeHttpsUrl('\thttps://example.com').ok).toBe(false);
  });

  test('rejects backslash anywhere', () => {
    expect(sanitizeHttpsUrl('https://example.com/a\\b').ok).toBe(false);
    expect(sanitizeHttpsUrl('https:\\example.com').ok).toBe(false);
  });

  test('rejects control characters', () => {
    expect(sanitizeHttpsUrl('https://example.com/a\tb').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://example.com/a\nb').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://example.com/a\u0000b').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://example.com/a\u007fb').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://example.com/a\u0085b').ok).toBe(false);
  });

  test('rejects unparseable input', () => {
    expect(sanitizeHttpsUrl('').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://').ok).toBe(false);
    expect(sanitizeHttpsUrl('https://exa mple.com').ok).toBe(false);
    // @ts-expect-error runtime misuse
    expect(sanitizeHttpsUrl(undefined).ok).toBe(false);
  });

  test('rejects URLs longer than 2048 chars', () => {
    const long = `https://example.com/${'a'.repeat(MAX_URL_LENGTH)}`;
    const r = sanitizeHttpsUrl(long);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('too-long');
    const atLimit = `https://example.com/${'a'.repeat(MAX_URL_LENGTH - 'https://example.com/'.length)}`;
    expect(sanitizeHttpsUrl(atLimit).ok).toBe(true);
  });

  test('bidi override survives parsing but has no scheme change; still https-only', () => {
    const r = sanitizeHttpsUrl('https://example.com/\u202Egro.elpmaxe//gro.');
    // bidi chars are not control chars; URL parser accepts them in path. Result stays https with host example.com.
    expect(r.ok).toBe(true);
    if (r.ok) expect(new URL(r.href).hostname).toBe('example.com');
  });

  test('href uses the normalized URL, not the raw string', () => {
    const r = sanitizeHttpsUrl('https://EXAMPLE.com');
    expect(r).toEqual({ ok: true, href: 'https://example.com/' });
  });
});
