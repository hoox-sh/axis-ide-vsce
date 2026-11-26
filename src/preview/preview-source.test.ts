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
  baseName,
  createDebouncer,
  previewPanelTitle,
  resolvePreviewSource,
  shouldRefreshOnFileEvent,
  splitWatchTarget,
} from './preview-source';

describe('resolvePreviewSource', () => {
  test('selection wins over everything', () => {
    const out = resolvePreviewSource({ fileName: 'notes.tvpost', selection: '[b]hi[/b]', text: 'full' });
    expect(out).toEqual({ kind: 'selection', badge: 'Selection', text: '[b]hi[/b]', fileName: 'notes.tvpost' });
  });

  test('selection wins over the untitled post language id', () => {
    const out = resolvePreviewSource({
      fileName: 'Untitled-1',
      languageId: 'post',
      selection: '[b]hi[/b]',
      text: 'full',
    });
    expect(out).toEqual({ kind: 'selection', badge: 'Selection', text: '[b]hi[/b]', fileName: 'Untitled-1' });
  });

  test('untitled post document resolves to whole file with .post badge', () => {
    const out = resolvePreviewSource({ fileName: 'Untitled-1', languageId: 'post', text: 'doc' });
    expect(out).toEqual({ kind: 'file', badge: '.post', text: 'doc', fileName: 'Untitled-1' });
  });

  test('untitled post with no fileName at all still resolves via language id', () => {
    const out = resolvePreviewSource({ languageId: 'post', text: 'doc' });
    expect(out).toEqual({ kind: 'file', badge: '.post', text: 'doc', fileName: '' });
  });

  test('non-post untitled document stays empty', () => {
    expect(resolvePreviewSource({ fileName: 'Untitled-1', languageId: 'pine', text: 'code' })).toEqual({
      kind: 'empty',
    });
    expect(resolvePreviewSource({ languageId: 'markdown', text: 'doc' })).toEqual({ kind: 'empty' });
  });

  test('whitespace-only selection falls through to the file', () => {
    const out = resolvePreviewSource({ fileName: 'notes.tvpost', selection: '   \n ', text: 'full' });
    expect(out).toEqual({ kind: 'file', badge: '.tvpost', text: 'full', fileName: 'notes.tvpost' });
  });

  test('.post file previews whole document', () => {
    const out = resolvePreviewSource({ fileName: '/home/a/draft.post', text: 'doc' });
    expect(out).toEqual({ kind: 'file', badge: '.post', text: 'doc', fileName: 'draft.post' });
  });

  test('.POST extension is case-insensitive', () => {
    const out = resolvePreviewSource({ fileName: 'draft.POST', text: 'doc' });
    expect(out).toEqual({ kind: 'file', badge: '.post', text: 'doc', fileName: 'draft.POST' });
  });

  test('.tvpost file previews whole document', () => {
    const out = resolvePreviewSource({ fileName: 'C:\\posts\\draft.tvpost', text: 'doc' });
    expect(out).toEqual({ kind: 'file', badge: '.tvpost', text: 'doc', fileName: 'draft.tvpost' });
  });

  test('.txt and .md files preview whole document with Whole file badge', () => {
    expect(resolvePreviewSource({ fileName: 'a.txt', text: 't' })).toMatchObject({
      kind: 'file',
      badge: 'Whole file',
    });
    expect(resolvePreviewSource({ fileName: 'a.MD', text: 't' })).toMatchObject({
      kind: 'file',
      badge: 'Whole file',
    });
  });

  test('.pine without selection is empty state', () => {
    expect(resolvePreviewSource({ fileName: 'script.pine', text: 'code' })).toEqual({ kind: 'empty' });
  });

  test('no editor at all is empty state', () => {
    expect(resolvePreviewSource({})).toEqual({ kind: 'empty' });
  });

  test('selection without a document keeps an empty file name', () => {
    const out = resolvePreviewSource({ selection: 'x' });
    expect(out).toEqual({ kind: 'selection', badge: 'Selection', text: 'x', fileName: '' });
  });
});

describe('baseName', () => {
  test('handles posix and windows paths', () => {
    expect(baseName('/a/b/c.tvpost')).toBe('c.tvpost');
    expect(baseName('C:\\a\\b\\c.tvpost')).toBe('c.tvpost');
    expect(baseName('c.tvpost')).toBe('c.tvpost');
  });
});

describe('previewPanelTitle', () => {
  test('uses the Markdown-style Preview <file> title', () => {
    expect(previewPanelTitle('/posts/draft.tvpost')).toBe('Preview draft.tvpost');
    expect(previewPanelTitle('C:\\posts\\draft.post')).toBe('Preview draft.post');
  });

  test('falls back to the generic title without a file name', () => {
    expect(previewPanelTitle('')).toBe('Preview Post');
    expect(previewPanelTitle('   ')).toBe('Preview Post');
  });
});

describe('createDebouncer', () => {
  function fakeTimers() {
    let now = 0;
    const queue = new Map<number, () => void>();
    let id = 0;
    return {
      timers: {
        set(cb: () => void, _ms: number) {
          const handle = ++id;
          queue.set(handle, cb);
          return handle;
        },
        clear(handle: unknown) {
          queue.delete(handle as number);
        },
      },
      flush() {
        const pending = [...queue.values()];
        queue.clear();
        for (const cb of pending) cb();
      },
      pendingCount: () => queue.size,
    };
  }

  test('trailing edge only: multiple calls coalesce', () => {
    const { timers, flush, pendingCount } = fakeTimers();
    let calls = 0;
    const debounced = createDebouncer(() => { calls++; }, 250, timers);
    debounced();
    debounced();
    debounced();
    expect(calls).toBe(0);
    expect(pendingCount()).toBe(1);
    flush();
    expect(calls).toBe(1);
  });

  test('cancel drops the pending call', () => {
    const { timers, flush, pendingCount } = fakeTimers();
    let calls = 0;
    const debounced = createDebouncer(() => { calls++; }, 250, timers);
    debounced();
    debounced.cancel();
    expect(pendingCount()).toBe(0);
    flush();
    expect(calls).toBe(0);
  });

  test('pending() reports scheduled state', () => {
    const { timers, flush } = fakeTimers();
    const debounced = createDebouncer(() => undefined, 250, timers);
    expect(debounced.pending()).toBe(false);
    debounced();
    expect(debounced.pending()).toBe(true);
    flush();
    expect(debounced.pending()).toBe(false);
  });
});

describe('splitWatchTarget', () => {
  test('splits a posix path into dir and base', () => {
    expect(splitWatchTarget('/home/me/posts/draft.post')).toEqual({
      dir: '/home/me/posts',
      base: 'draft.post',
    });
  });

  test('handles workspace-root files', () => {
    expect(splitWatchTarget('/draft.tvpost')).toEqual({ dir: '/', base: 'draft.tvpost' });
  });

  test('handles Windows-style paths', () => {
    expect(splitWatchTarget('C:\\posts\\draft.post')).toEqual({ dir: 'C:/posts', base: 'draft.post' });
  });

  test('returns null for root, empty, and basename-less paths', () => {
    expect(splitWatchTarget('/')).toBeNull();
    expect(splitWatchTarget('')).toBeNull();
    expect(splitWatchTarget('/home/me/trailing/')).toBeNull();
  });
});

describe('shouldRefreshOnFileEvent', () => {
  const bound = 'file:///home/me/posts/draft.post';

  test('matches the bound document', () => {
    expect(shouldRefreshOnFileEvent(bound, bound)).toBe(true);
  });

  test('ignores other files and an unbound panel', () => {
    expect(shouldRefreshOnFileEvent(bound, 'file:///home/me/posts/other.post')).toBe(false);
    expect(shouldRefreshOnFileEvent(undefined, bound)).toBe(false);
    expect(shouldRefreshOnFileEvent(undefined, 'file:///x')).toBe(false);
  });
});
