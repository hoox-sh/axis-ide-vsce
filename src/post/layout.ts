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
 * Post save layout. Pure: no `vscode` import.
 * Paths are workspace-relative POSIX. Status is never part of a file name.
 * A new version's sidecar is always `draft`.
 */

export const POST_LAYOUT_MODES = ['root', 'media', 'post', 'per-post'] as const;
export type PostLayoutMode = (typeof POST_LAYOUT_MODES)[number];

export const POST_STATUSES = ['draft', 'review', 'published', 'archived'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_LAYOUT_SETTING = 'axis.post.layout';

export const LAYOUT_DIALOG_TITLE = 'Where should posts be saved?';
export const LAYOUT_DIALOG_BODY =
  'This choice is kept for this workspace. It does not move posts you already saved.';

/** Visible radio labels, in dialog order. `per-post` is recommended and not pre-selected. */
export const LAYOUT_CHOICES: readonly { id: PostLayoutMode; label: string }[] = [
  { id: 'root', label: 'Workspace root. The post and its images sit in the project root.' },
  { id: 'media', label: 'Media folder. The post sits in the project root. Images sit in media/.' },
  {
    id: 'post',
    label: 'Post folder. The post and images sit under post/ (post/<file>.tvpost, post/media/).',
  },
  {
    id: 'per-post',
    label:
      'One folder per post. posts/<slug>/v<N>/post.tvpost and posts/<slug>/v<N>/media/. Recommended: this is the versioned layout.',
  },
];

const SLUG_RE = /^[a-z0-9-]+$/;
const IMAGE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function parseLayout(value: unknown): PostLayoutMode | null {
  if (value === 'root' || value === 'media' || value === 'post' || value === 'per-post') return value;
  return null;
}

export function parseStatus(value: unknown): PostStatus | null {
  if (value === 'draft' || value === 'review' || value === 'published' || value === 'archived') {
    return value;
  }
  return null;
}

/** Workspace when a folder is open, otherwise Global. Cancel never calls this. */
export function layoutConfigurationTarget(hasWorkspaceFolder: boolean): 'workspace' | 'global' {
  return hasWorkspaceFolder ? 'workspace' : 'global';
}

export type LayoutChoice =
  | { ok: true; setting: null }
  | {
      ok: true;
      setting: { key: typeof POST_LAYOUT_SETTING; value: PostLayoutMode; target: 'workspace' | 'global' };
    }
  | { ok: false; error: string };

/** Confirm stores the mode. Cancel returns no setting write. */
export function layoutChoiceResult(
  action: 'confirm' | 'cancel',
  mode: unknown,
  hasWorkspaceFolder: boolean,
): LayoutChoice {
  if (action === 'cancel') return { ok: true, setting: null };
  const parsed = parseLayout(mode);
  if (!parsed) return { ok: false, error: 'Unknown layout.' };
  return {
    ok: true,
    setting: {
      key: POST_LAYOUT_SETTING,
      value: parsed,
      target: layoutConfigurationTarget(hasWorkspaceFolder),
    },
  };
}

export function slugFromTitle(title: string): { ok: true; slug: string } | { ok: false; error: string } {
  const trimmed = title.trim().toLowerCase();
  if (!trimmed) return { ok: false, error: 'Title is empty.' };
  return acceptSlug(trimmed.replace(/\s+/g, '-'));
}

export function acceptSlug(slug: string): { ok: true; slug: string } | { ok: false; error: string } {
  if (
    !slug ||
    slug.includes('..') ||
    slug.includes('/') ||
    slug.includes('\\') ||
    slug.startsWith('-') ||
    /^[a-z]:/i.test(slug)
  ) {
    return { ok: false, error: 'Slug is not safe.' };
  }
  if (!SLUG_RE.test(slug)) return { ok: false, error: 'Slug is not safe.' };
  return { ok: true, slug };
}

export function acceptImageName(name: string): { ok: true; name: string } | { ok: false; error: string } {
  const base = name.trim();
  if (!base || base === '.' || base === '..' || base.includes('..') || base.includes('/') || base.includes('\\')) {
    return { ok: false, error: 'Image file name must be a basename.' };
  }
  if (/^[a-z]:/i.test(base) || !IMAGE_RE.test(base)) {
    return { ok: false, error: 'Image file name must be a basename.' };
  }
  return { ok: true, name: base };
}

/** Reject `..`, empty segments, and absolute paths before joining onto a workspace root. */
export function safeRelativeParts(rel: string): string[] | null {
  if (!rel || rel.startsWith('/') || rel.startsWith('\\') || /^[a-z]:/i.test(rel)) return null;
  const parts = rel.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) return null;
  return parts;
}

export interface PostPathPlan {
  mode: PostLayoutMode;
  slug: string;
  version: number;
  postFile: string;
  statusFile: string;
  imageFile: string;
  /** `posts/<slug>/status.json` for `per-post`, otherwise null. */
  postStatusFile: string | null;
  /** Sidecar written when this version is created. Always draft. */
  newVersionStatus: { status: 'draft'; version: number };
}

function acceptVersion(version: number): boolean {
  return Number.isInteger(version) && version >= 1;
}

export function planPostPaths(input: {
  mode: string;
  slug: string;
  version: number;
  imageName: string;
}): { ok: true; plan: PostPathPlan } | { ok: false; error: string } {
  const mode = parseLayout(input.mode);
  if (!mode) return { ok: false, error: 'Unknown layout.' };
  const slug = acceptSlug(input.slug);
  if (!slug.ok) return slug;
  if (!acceptVersion(input.version)) {
    return { ok: false, error: 'Version must be an integer starting at 1.' };
  }
  const image = acceptImageName(input.imageName);
  if (!image.ok) return image;
  const version = input.version;
  const name = slug.slug;
  const fileStem = `${name}.v${version}`;
  const flatImage = `${fileStem}-${image.name}`;
  let postFile: string;
  let statusFile: string;
  let imageFile: string;
  let postStatusFile: string | null = null;
  switch (mode) {
    case 'root':
      postFile = `${fileStem}.tvpost`;
      statusFile = `${fileStem}.status.json`;
      imageFile = flatImage;
      break;
    case 'media':
      postFile = `${fileStem}.tvpost`;
      statusFile = `${fileStem}.status.json`;
      imageFile = `media/${flatImage}`;
      break;
    case 'post':
      postFile = `post/${fileStem}.tvpost`;
      statusFile = `post/${fileStem}.status.json`;
      imageFile = `post/media/${flatImage}`;
      break;
    case 'per-post':
      postFile = `posts/${name}/v${version}/post.tvpost`;
      statusFile = `posts/${name}/v${version}/post.status.json`;
      imageFile = `posts/${name}/v${version}/media/${image.name}`;
      postStatusFile = `posts/${name}/status.json`;
      break;
  }
  return {
    ok: true,
    plan: {
      mode,
      slug: name,
      version,
      postFile,
      statusFile,
      imageFile,
      postStatusFile,
      newVersionStatus: { status: 'draft', version },
    },
  };
}

export function statusSidecarText(status: PostStatus, version: number): string {
  return `${JSON.stringify({ status, version })}\n`;
}

export interface PostTextWrite {
  path: string;
  text: string;
}

export interface PostWritePlan {
  slug: string;
  version: number;
  status: PostStatus;
  postFile: string;
  writes: PostTextWrite[];
  /** Set only when the caller supplied an image basename. Bytes are copied by the host. */
  imagePath: string | null;
}

export function planPostWrites(input: {
  mode: PostLayoutMode;
  title: string;
  body: string;
  version: number;
  status: PostStatus;
  kind: 'save' | 'save-version' | 'status';
  imageName: string;
}): { ok: true; plan: PostWritePlan } | { ok: false; error: string } {
  const slug = slugFromTitle(input.title);
  if (!slug.ok) return slug;
  if (!acceptVersion(input.version)) {
    return { ok: false, error: 'Version must be an integer starting at 1.' };
  }
  const version = input.kind === 'save-version' ? input.version + 1 : input.version;
  const status: PostStatus = input.kind === 'save-version' ? 'draft' : input.status;
  const imageName = input.imageName.trim();
  const paths = planPostPaths({
    mode: input.mode,
    slug: slug.slug,
    version,
    imageName: imageName || 'unused.png',
  });
  if (!paths.ok) return paths;
  const sidecar = statusSidecarText(status, version);
  const writes: PostTextWrite[] = [];
  if (input.kind !== 'status') {
    writes.push({ path: paths.plan.postFile, text: input.body });
  }
  writes.push({ path: paths.plan.statusFile, text: sidecar });
  if (paths.plan.postStatusFile) {
    writes.push({ path: paths.plan.postStatusFile, text: sidecar });
  }
  return {
    ok: true,
    plan: {
      slug: slug.slug,
      version,
      status,
      postFile: paths.plan.postFile,
      writes,
      imagePath: imageName ? paths.plan.imageFile : null,
    },
  };
}

export type PostViewMessage =
  | { type: 'ready' }
  | { type: 'preview'; body: string }
  | { type: 'save'; title: string; body: string; imageName: string }
  | { type: 'saveVersion'; title: string; body: string; imageName: string }
  | { type: 'setStatus'; status: string; title: string }
  | { type: 'layoutConfirm'; mode: string }
  | { type: 'layoutCancel' }
  | { type: 'attachImage' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function readPostViewMessage(message: unknown): PostViewMessage | null {
  if (!isRecord(message)) return null;
  switch (message.type) {
    case 'ready':
    case 'layoutCancel':
    case 'attachImage':
      return { type: message.type };
    case 'preview': {
      const body = asString(message.body);
      return body === null ? null : { type: 'preview', body };
    }
    case 'save':
    case 'saveVersion': {
      const title = asString(message.title);
      const body = asString(message.body);
      const imageName = asString(message.imageName);
      if (title === null || body === null || imageName === null) return null;
      return { type: message.type, title, body, imageName };
    }
    case 'setStatus': {
      const status = asString(message.status);
      const title = asString(message.title);
      if (status === null || title === null) return null;
      return { type: 'setStatus', status, title };
    }
    case 'layoutConfirm': {
      const mode = asString(message.mode);
      return mode === null ? null : { type: 'layoutConfirm', mode };
    }
    default:
      return null;
  }
}
