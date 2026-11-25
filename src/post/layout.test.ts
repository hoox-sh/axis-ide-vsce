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
  LAYOUT_CHOICES,
  layoutChoiceResult,
  planPostPaths,
  planPostWrites,
  readPostViewMessage,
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

describe('post view messages', () => {
  test('reads known messages and drops anything else', () => {
    expect(readPostViewMessage({ type: 'layoutCancel' })).toEqual({ type: 'layoutCancel' });
    expect(readPostViewMessage({ type: 'save', title: 'A', body: 'B', imageName: '' })).toEqual({
      type: 'save',
      title: 'A',
      body: 'B',
      imageName: '',
    });
    expect(readPostViewMessage({ type: 'save', title: 'A' })).toBeNull();
    expect(readPostViewMessage(null)).toBeNull();
  });
});

describe('desk Panes', () => {
  test('includes Post', () => {
    const panes = DESK_ACTIONS.find((group) => group.id === 'panes');
    expect(panes?.actions).toContainEqual({ label: 'Post', command: 'axis.post.show' });
  });
});
