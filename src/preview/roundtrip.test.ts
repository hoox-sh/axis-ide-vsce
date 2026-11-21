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
 * Round-trip: render each fixture and compare the *visible text* (tags
 * stripped, entities decoded, whitespace normalized, `<pre>` newlines
 * preserved) against the hand-verified `.visible.txt` next to it. This
 * catches dropped or duplicated content.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderBbcode } from './render';

const FIXTURE_DIR = join(import.meta.dir, 'fixtures');

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function extractVisibleText(html: string): string {
  const text = decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|blockquote|pre|figure|figcaption|span|div|ul|ol|summary|details)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
  return `${lines.join('\n')}\n`;
}

const fixtures = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith('.tvpost'))
  .sort();

describe('round-trip: BBCode → HTML → visible text', () => {
  for (const fixture of fixtures) {
    test(fixture, () => {
      const source = readFileSync(join(FIXTURE_DIR, fixture), 'utf8');
      const expected = readFileSync(join(FIXTURE_DIR, `${fixture}.visible.txt`), 'utf8');
      const { html } = renderBbcode(source);
      expect(extractVisibleText(html)).toBe(expected);
    });
  }
});
