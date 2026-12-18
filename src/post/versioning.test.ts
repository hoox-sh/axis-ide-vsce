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
import {
  isPostFileName,
  isSafeSlug,
  maxVersion,
  overwriteVersion,
  parseVersionDirName,
  parseVersionFileName,
  postFileStem,
  slugFromFileName,
  slugFromPostPath,
  suggestSlug,
} from './versioning';

describe('isPostFileName', () => {
  test('accepts .post and .tvpost case-insensitively', () => {
    expect(isPostFileName('a.post')).toBe(true);
    expect(isPostFileName('a.tvpost')).toBe(true);
    expect(isPostFileName('A.POST')).toBe(true);
    expect(isPostFileName('A.TVPOST')).toBe(true);
  });

  test('rejects other names', () => {
    expect(isPostFileName('a.txt')).toBe(false);
    expect(isPostFileName('post')).toBe(false);
    expect(isPostFileName('a.post.bak')).toBe(false);
  });
});

describe('postFileStem', () => {
  test('strips the extension, preserving case', () => {
    expect(postFileStem('My Post.post')).toBe('My Post');
    expect(postFileStem('My Post.TVPOST')).toBe('My Post');
  });

  test('returns null without a post extension', () => {
    expect(postFileStem('notes.md')).toBeNull();
  });
});

describe('slugFromFileName', () => {
  test('slugifies the stem', () => {
    expect(slugFromFileName('My Cool Post.post')).toBe('my-cool-post');
    expect(slugFromFileName('weird__name!!.tvpost')).toBe('weird-name');
    expect(slugFromFileName('--lead--trail--.post')).toBe('lead-trail');
  });

  test('works on bare base names without extension', () => {
    expect(slugFromFileName('Plain Name')).toBe('plain-name');
  });

  test('rejects empty and overlong slugs', () => {
    expect(slugFromFileName('!!!.post')).toBeNull();
    expect(slugFromFileName(`${'a'.repeat(81)}.post`)).toBeNull();
    expect(slugFromFileName(`${'a'.repeat(80)}.post`)).toBe('a'.repeat(80));
  });

  test('version suffixes do not become part of the slug', () => {
    expect(slugFromFileName('my-post.v1.tvpost')).toBe('my-post');
    expect(slugFromFileName('my-post.v12.post')).toBe('my-post');
  });
});

describe('slugFromPostPath', () => {
  test('recognizes per-post layout paths', () => {
    expect(slugFromPostPath('posts/my-post/v2/post.tvpost')).toBe('my-post');
    expect(slugFromPostPath('C:\\work\\posts\\my-post\\v1\\post.tvpost')).toBe('my-post');
    expect(slugFromPostPath('posts/My Post/v1/post.tvpost')).toBeNull();
  });

  test('falls back to the file base name for flat layouts', () => {
    expect(slugFromPostPath('my-post.v1.tvpost')).toBe('my-post');
    expect(slugFromPostPath('dir/plain.post')).toBe('plain');
  });
});

describe('parseVersionFileName', () => {
  test('parses <slug>.v<N>.tvpost for N >= 1', () => {
    expect(parseVersionFileName('post.v1.tvpost', 'post')).toBe(1);
    expect(parseVersionFileName('post.v12.tvpost', 'post')).toBe(12);
  });

  test('rejects v0, junk, wrong slug and wrong shape', () => {
    expect(parseVersionFileName('post.v0.tvpost', 'post')).toBeNull();
    expect(parseVersionFileName('post.v1.post', 'post')).toBeNull();
    expect(parseVersionFileName('other.v1.tvpost', 'post')).toBeNull();
    expect(parseVersionFileName('post.v1x.tvpost', 'post')).toBeNull();
    expect(parseVersionFileName('postv1.tvpost', 'post')).toBeNull();
  });

  test('escapes regex metacharacters in the slug', () => {
    expect(parseVersionFileName('a.b.v2.tvpost', 'a.b')).toBe(2);
    expect(parseVersionFileName('axb.v2.tvpost', 'a.b')).toBeNull();
  });

  test('rejects unsafe integers', () => {
    expect(parseVersionFileName(`post.v${Number.MAX_SAFE_INTEGER}0.tvpost`, 'post')).toBeNull();
  });
});

describe('parseVersionDirName', () => {
  test('parses v<N> for N >= 1', () => {
    expect(parseVersionDirName('v1')).toBe(1);
    expect(parseVersionDirName('v23')).toBe(23);
  });

  test('rejects v0, non-numeric and partial names', () => {
    expect(parseVersionDirName('v0')).toBeNull();
    expect(parseVersionDirName('v')).toBeNull();
    expect(parseVersionDirName('v1x')).toBeNull();
    expect(parseVersionDirName('1')).toBeNull();
  });
});

describe('version arithmetic', () => {
  test('maxVersion returns 0 for empty or invalid lists', () => {
    expect(maxVersion([])).toBe(0);
    expect(maxVersion([0, -1, Number.NaN, 3.5 as unknown as number])).toBe(0);
    expect(maxVersion([2, 7, 4])).toBe(7);
  });

  test('overwriteVersion targets the highest existing version, else 1', () => {
    expect(overwriteVersion([])).toBe(1);
    expect(overwriteVersion([2, 9])).toBe(9);
  });

});

describe('isSafeSlug', () => {
  test('accepts lowercase slugs with single dashes', () => {
    expect(isSafeSlug('my-launch-post')).toBe(true);
    expect(isSafeSlug('a')).toBe(true);
    expect(isSafeSlug('post-123')).toBe(true);
    expect(isSafeSlug('a'.repeat(80))).toBe(true);
  });

  test('rejects empty, uppercase, spaces, underscores and edge dashes', () => {
    expect(isSafeSlug('')).toBe(false);
    expect(isSafeSlug('My-Post')).toBe(false);
    expect(isSafeSlug('my post')).toBe(false);
    expect(isSafeSlug('my_post')).toBe(false);
    expect(isSafeSlug('-my-post')).toBe(false);
    expect(isSafeSlug('my-post-')).toBe(false);
    expect(isSafeSlug('my--post')).toBe(false);
    expect(isSafeSlug('my.post')).toBe(false);
    expect(isSafeSlug('a'.repeat(81))).toBe(false);
  });
});

describe('suggestSlug', () => {
  test('derives a slug from a plain first line', () => {
    expect(suggestSlug('My Launch Post\nbody')).toBe('my-launch-post');
  });

  test('strips markdown heading markers from the first line', () => {
    expect(suggestSlug('## Why charts matter!\n\nmore')).toBe('why-charts-matter');
  });

  test('skips blank lines', () => {
    expect(suggestSlug('\n\n  \nActual Title Here\nrest')).toBe('actual-title-here');
  });

  test('truncates overlong candidates at a word boundary', () => {
    const long = `${'word '.repeat(30)}end`;
    const slug = suggestSlug(long);
    expect(slug).not.toBeNull();
    expect(slug!.length).toBeLessThanOrEqual(80);
    expect(slug).not.toMatch(/-$/);
    expect(isSafeSlug(slug!)).toBe(true);
  });

  test('returns null when nothing slug-able remains', () => {
    expect(suggestSlug('!!!\n***')).toBeNull();
    expect(suggestSlug('')).toBeNull();
  });
});
