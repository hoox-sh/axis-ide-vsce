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
import { DESK_ACTIONS } from '../host/desk';
import {
  acceptImageName,
  LAYOUT_CHOICES,
  layoutChoiceResult,
  parseStatus,
  planPostPaths,
  planPostWrites,
  safeRelativeParts,
  slugFromTitle,
  statusSidecarText,
} from './layout';

const IMAGE = 'chart.png';

function paths(mode: string, version: number) {
  return planPostPaths({ mode, slug: 'my-post', version, imageName: IMAGE });
}

describe('planPostPaths', () => {
  test('root, media, post, and per-post for version 1 and version 2', () => {
    for (const version of [1, 2]) {
      const root = paths('root', version);
      const media = paths('media', version);
      const post = paths('post', version);
      const perPost = paths('per-post', version);
      expect(root.ok && root.plan).toMatchObject({
        postFile: `my-post.v${version}.tvpost`,
        statusFile: `my-post.v${version}.status.json`,
        imageFile: `my-post.v${version}-chart.png`,
        postStatusFile: null,
      });
      expect(media.ok && media.plan).toMatchObject({
        postFile: `my-post.v${version}.tvpost`,
        statusFile: `my-post.v${version}.status.json`,
        imageFile: `media/my-post.v${version}-chart.png`,
        postStatusFile: null,
      });
      expect(post.ok && post.plan).toMatchObject({
        postFile: `post/my-post.v${version}.tvpost`,
        statusFile: `post/my-post.v${version}.status.json`,
        imageFile: `post/media/my-post.v${version}-chart.png`,
        postStatusFile: null,
      });
      expect(perPost.ok && perPost.plan).toMatchObject({
        postFile: `posts/my-post/v${version}/post.tvpost`,
        statusFile: `posts/my-post/v${version}/post.status.json`,
        imageFile: `posts/my-post/v${version}/media/chart.png`,
        postStatusFile: `posts/my-post/status.json`,
      });
      for (const planned of [root, media, post, perPost]) {
        expect(planned.ok && planned.plan.newVersionStatus).toEqual({ status: 'draft', version });
        if (!planned.ok) continue;
        expect(planned.plan.postFile).not.toContain('draft');
        expect(planned.plan.statusFile.endsWith('.status.json')).toBe(true);
      }
    }
  });

  test('a .. slug is rejected, and so are absolute paths and image paths', () => {
    expect(planPostPaths({ mode: 'root', slug: '..', version: 1, imageName: IMAGE }).ok).toBe(false);
    expect(slugFromTitle('..').ok).toBe(false);
    expect(planPostPaths({ mode: 'root', slug: '/my-post', version: 1, imageName: IMAGE }).ok).toBe(false);
    expect(planPostPaths({ mode: 'root', slug: '../my-post', version: 1, imageName: IMAGE }).ok).toBe(false);
    expect(planPostPaths({ mode: 'media', slug: 'my-post', version: 1, imageName: '../chart.png' }).ok).toBe(
      false,
    );
    expect(planPostPaths({ mode: 'media', slug: 'my-post', version: 1, imageName: 'media/chart.png' }).ok).toBe(
      false,
    );
    expect(planPostPaths({ mode: 'root', slug: 'my-post', version: 0, imageName: IMAGE }).ok).toBe(false);
    expect(slugFromTitle('My Post')).toEqual({ ok: true, slug: 'my-post' });
  });

  test('dialog choices stay in order with per-post last and not preselected by the planner', () => {
    expect(LAYOUT_CHOICES.map((choice) => choice.id)).toEqual(['root', 'media', 'post', 'per-post']);
    expect(LAYOUT_CHOICES[3]?.label).toContain('Recommended');
  });
});

describe('planPostWrites', () => {
  test('a new version sidecar is draft and status-only does not rewrite the post', () => {
    const created = planPostWrites({
      mode: 'per-post',
      title: 'My Post',
      body: 'hello',
      version: 1,
      status: 'published',
      kind: 'save-version',
      imageName: '',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.plan.version).toBe(2);
    expect(created.plan.status).toBe('draft');
    expect(created.plan.imagePath).toBeNull();
    const sidecar = created.plan.writes.find((write) => write.path.endsWith('post.status.json'));
    expect(JSON.parse(sidecar?.text ?? '')).toEqual({ status: 'draft', version: 2 });
    expect(JSON.parse(statusSidecarText('draft', 2))).toEqual({ status: 'draft', version: 2 });
    expect(created.plan.writes.some((write) => write.path === 'posts/my-post/status.json')).toBe(true);
    expect(created.plan.writes.some((write) => write.path.endsWith('.tvpost'))).toBe(true);

    const statusOnly = planPostWrites({
      mode: 'root',
      title: 'My Post',
      body: 'ignored',
      version: 2,
      status: 'review',
      kind: 'status',
      imageName: IMAGE,
    });
    expect(statusOnly.ok).toBe(true);
    if (!statusOnly.ok) return;
    expect(statusOnly.plan.writes.map((write) => write.path)).toEqual(['my-post.v2.status.json']);
    expect(JSON.parse(statusOnly.plan.writes[0]?.text ?? '')).toEqual({ status: 'review', version: 2 });
    expect(statusOnly.plan.imagePath).toBe('my-post.v2-chart.png');
  });
});

describe('layout choice', () => {
  test('cancel writes no setting; confirm stores workspace or global', () => {
    expect(layoutChoiceResult('cancel', 'per-post', true)).toEqual({ ok: true, setting: null });
    expect(layoutChoiceResult('confirm', 'per-post', true)).toEqual({
      ok: true,
      setting: { key: 'axis.post.layout', value: 'per-post', target: 'workspace' },
    });
    expect(layoutChoiceResult('confirm', 'root', false)).toEqual({
      ok: true,
      setting: { key: 'axis.post.layout', value: 'root', target: 'global' },
    });
    expect(layoutChoiceResult('confirm', '..', true).ok).toBe(false);
  });
});

describe('desk Panes', () => {
  test('no longer includes Post (the Post sidebar was removed)', () => {
    const panes = DESK_ACTIONS.find((group) => group.id === 'panes');
    expect(panes?.actions.some((action) => action.command === 'axis.post.show')).toBe(false);
  });
});

describe('parseStatus', () => {
  test('accepts the four known statuses and rejects anything else', () => {
    expect(parseStatus('draft')).toBe('draft');
    expect(parseStatus('review')).toBe('review');
    expect(parseStatus('published')).toBe('published');
    expect(parseStatus('archived')).toBe('archived');
    expect(parseStatus('Draft')).toBeNull();
    expect(parseStatus('')).toBeNull();
    expect(parseStatus(7)).toBeNull();
    expect(parseStatus(null)).toBeNull();
  });
});

describe('acceptImageName', () => {
  test('rejects drive letters and characters outside the image name class', () => {
    expect(acceptImageName('C:evil.png').ok).toBe(false);
    expect(acceptImageName('bad name!.png').ok).toBe(false);
    expect(acceptImageName('..').ok).toBe(false);
    expect(acceptImageName('../x.png').ok).toBe(false);
    expect(acceptImageName('plain.png')).toEqual({ ok: true, name: 'plain.png' });
  });
});

describe('safeRelativeParts', () => {
  test('rejects absolute paths, drive letters, empty segments and traversal', () => {
    expect(safeRelativeParts('/abs/path')).toBeNull();
    expect(safeRelativeParts('\\\\server\\share')).toBeNull();
    expect(safeRelativeParts('C:/abs')).toBeNull();
    expect(safeRelativeParts('')).toBeNull();
    expect(safeRelativeParts('a//b')).toBeNull();
    expect(safeRelativeParts('a/./b')).toBeNull();
    expect(safeRelativeParts('a/../b')).toBeNull();
    expect(safeRelativeParts('a\\b')).toBeNull();
    expect(safeRelativeParts('posts/my-post/v1/post.tvpost')).toEqual([
      'posts',
      'my-post',
      'v1',
      'post.tvpost',
    ]);
  });
});

describe('planPostWrites validation', () => {
  test('save-version with zero existing versions writes v1', () => {
    const first = planPostWrites({
      mode: 'root',
      title: 'My Post',
      body: 'body',
      version: 0,
      status: 'draft',
      kind: 'save-version',
      imageName: '',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.plan.version).toBe(1);
    expect(first.plan.status).toBe('draft');
    expect(first.plan.postFile).toBe('my-post.v1.tvpost');
  });

  test('save-version rejects a bump that lands below 1', () => {
    const bad = planPostWrites({
      mode: 'root',
      title: 'My Post',
      body: 'body',
      version: -1,
      status: 'draft',
      kind: 'save-version',
      imageName: '',
    });
    expect(bad.ok).toBe(false);
  });

  test('rejects a non-integer or zero version before planning', () => {
    const base = {
      mode: 'root' as const,
      title: 'My Post',
      body: 'body',
      status: 'draft' as const,
      kind: 'save' as const,
      imageName: '',
    };
    expect(planPostWrites({ ...base, version: 0 }).ok).toBe(false);
    expect(planPostWrites({ ...base, version: 1.5 }).ok).toBe(false);
  });
});
