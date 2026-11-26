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
 * Commands for `.post` / `.tvpost` files: versioned saves and status
 * sidecars, ported from the removed sidebar Post view. Save paths come from
 * the pure `planPostWrites` planner; this module only supplies the VS Code
 * glue (dialogs, workspace.fs, active editor).
 *
 * Normal Ctrl+S saves the `.post` file like any text file — these commands
 * are the only things that write into the configured save layout.
 */

import { ConfigurationTarget, Uri, window, workspace } from 'vscode';
import { logWarn } from '../host/logger';
import { errorMessage } from '../shared/guards';
import {
  LAYOUT_CHOICES,
  POST_STATUSES,
  type PostLayoutMode,
  type PostStatus,
  parseLayout,
  parseStatus,
  planPostPaths,
  planPostWrites,
  safeRelativeParts,
} from './layout';
import {
  isPostFileName,
  isSafeSlug,
  maxVersion,
  overwriteVersion,
  parseVersionDirName,
  parseVersionFileName,
  slugFromFileName,
  suggestSlug,
} from './versioning';

function baseName(p: string): string {
  const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return idx === -1 ? p : p.slice(idx + 1);
}

function workspaceRoot(): Uri | undefined {
  return workspace.workspaceFolders?.[0]?.uri;
}

function activePostDocument() {
  const editor = window.activeTextEditor;
  if (!editor) return undefined;
  const doc = editor.document;
  if (doc.languageId === 'post' || isPostFileName(baseName(doc.uri.path))) return doc;
  return undefined;
}

function readLayoutSetting(): PostLayoutMode | null {
  try {
    return parseLayout(workspace.getConfiguration('axis.post').get('layout'));
  } catch {
    // Host without a configuration registry (tests). Treat as unset.
    return null;
  }
}

async function storeLayout(mode: PostLayoutMode): Promise<boolean> {
  const target = workspaceRoot() ? ConfigurationTarget.Workspace : ConfigurationTarget.Global;
  try {
    await workspace.getConfiguration('axis.post').update('layout', mode, target);
    return true;
  } catch (error) {
    logWarn(`post layout was not stored: ${errorMessage(error)}`);
    return false;
  }
}

const LAYOUT_SHORT: Record<PostLayoutMode, string> = {
  root: 'Workspace root',
  media: 'media/ folder',
  post: 'post/ folder',
  'per-post': 'posts/<slug>/v<N>/ (recommended)',
};

/** Quick-pick the save layout; stores the choice. Returns null on cancel. */
export async function choosePostLayout(): Promise<PostLayoutMode | null> {
  const pick = await window.showQuickPick(
    LAYOUT_CHOICES.map((choice) => ({
      label: LAYOUT_SHORT[choice.id],
      description: choice.label,
      mode: choice.id,
    })),
    {
      title: 'Where should AXIS post saves go?',
      placeHolder: 'Cancel writes nothing. Changing this does not move files already written.',
    },
  );
  if (!pick) return null;
  const ok = await storeLayout(pick.mode);
  if (!ok) {
    void window.showErrorMessage('AXIS: could not store the post layout setting.');
    return null;
  }
  void window.showInformationMessage(`AXIS: post layout set to ${pick.mode}.`);
  return pick.mode;
}

/** Read the layout, asking interactively (and storing) when unset. */
async function ensureLayout(): Promise<PostLayoutMode | null> {
  const current = readLayoutSetting();
  if (current) return current;
  return choosePostLayout();
}

function layoutDir(root: Uri, mode: PostLayoutMode, slug: string): Uri {
  if (mode === 'post') return Uri.joinPath(root, 'post');
  if (mode === 'per-post') return Uri.joinPath(root, 'posts', slug);
  return root;
}

/** Existing version numbers under the chosen layout (empty when none/unreadable). */
async function findExistingVersions(
  root: Uri,
  mode: PostLayoutMode,
  slug: string,
): Promise<number[]> {
  const dir = layoutDir(root, mode, slug);
  let entries: [string, number][];
  try {
    entries = await workspace.fs.readDirectory(dir);
  } catch {
    return [];
  }
  const versions: number[] = [];
  for (const [name, type] of entries) {
    if (mode === 'per-post') {
      if (type === 2) {
        const v = parseVersionDirName(name);
        if (v !== null) versions.push(v);
      }
    } else {
      const v = parseVersionFileName(name, slug);
      if (v !== null) versions.push(v);
    }
  }
  return versions;
}

/** Read the existing sidecar status for `version`, or null when missing/invalid. */
async function readSidecarStatus(
  root: Uri,
  mode: PostLayoutMode,
  slug: string,
  version: number,
): Promise<PostStatus | null> {
  const paths = planPostPaths({ mode, slug, version, imageName: 'unused.png' });
  if (!paths.ok) return null;
  const parts = safeRelativeParts(paths.plan.statusFile);
  if (!parts) return null;
  try {
    const bytes = await workspace.fs.readFile(Uri.joinPath(root, ...parts));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parseStatus((parsed as { status?: unknown }).status);
  } catch {
    return null;
  }
}

async function writeText(root: Uri, rel: string, text: string): Promise<void> {
  const parts = safeRelativeParts(rel);
  if (!parts) throw new Error('unsafe path');
  if (parts.length > 1) {
    await workspace.fs.createDirectory(Uri.joinPath(root, ...parts.slice(0, -1)));
  }
  await workspace.fs.writeFile(Uri.joinPath(root, ...parts), new TextEncoder().encode(text));
}

/**
 * Resolve the slug for a versioned save. Untitled post documents have no
 * file name to derive one from, so prompt for one (validated as a safe
 * slug, pre-filled with a suggestion from the first line). Normal files
 * keep their name-derived slug and never prompt.
 */
async function resolveSlug(doc: { isUntitled: boolean; uri: Uri; getText(): string }): Promise<string | null> {
  if (!doc.isUntitled) {
    const slug = slugFromFileName(baseName(doc.uri.path));
    if (!slug) {
      void window.showErrorMessage('AXIS: the file name does not produce a safe post slug.');
      return null;
    }
    return slug;
  }
  const suggested = suggestSlug(doc.getText()) ?? '';
  const input = await window.showInputBox({
    title: 'Save post version',
    prompt: 'Slug for the file name: lowercase letters, digits and single dashes (e.g. my-launch-post).',
    value: suggested,
    ignoreFocusOut: true,
    validateInput: (value) =>
      isSafeSlug(value.trim())
        ? undefined
        : 'Use lowercase letters, digits and single dashes only (max 80 chars, e.g. my-launch-post).',
  });
  if (input === undefined) return null; // cancelled — write nothing
  return input.trim();
}

/** `AXIS: Save Post Version` — snapshot the buffer as the next versioned post. */
export async function savePostVersion(): Promise<void> {
  const doc = activePostDocument();
  if (!doc) {
    void window.showInformationMessage('AXIS: open a .post or .tvpost file first.');
    return;
  }
  const root = workspaceRoot();
  if (!root) {
    void window.showErrorMessage('AXIS: open a folder before saving a post version.');
    return;
  }
  const wasUntitled = doc.isUntitled;
  const slug = await resolveSlug(doc);
  if (!slug) return;
  const layout = await ensureLayout();
  if (!layout) return;
  const versions = await findExistingVersions(root, layout, slug);
  // planPostWrites bumps `version` by one for kind 'save-version'; hand it the
  // highest existing version (0 when none) so the first save is v1.
  const planned = planPostWrites({
    mode: layout,
    title: slug,
    body: doc.getText(),
    version: maxVersion(versions),
    status: 'draft',
    kind: 'save-version',
    imageName: '',
  });
  if (!planned.ok) {
    void window.showErrorMessage(`AXIS: ${planned.error}`);
    return;
  }
  try {
    for (const write of planned.plan.writes) await writeText(root, write.path, write.text);
  } catch (error) {
    logWarn(`post version save failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not write the post files.');
    return;
  }
  if (wasUntitled) {
    // The untitled buffer cannot be rebound to the new files; it stays open
    // and unchanged. The versioned files are the saved artifact.
    void window.showInformationMessage(
      `AXIS: saved ${planned.plan.postFile} (v${planned.plan.version}). The untitled editor is still open — close it when done.`,
    );
    return;
  }
  await doc.save();
  void window.showInformationMessage(`AXIS: saved ${planned.plan.postFile} (v${planned.plan.version}).`);
}

/** `AXIS: Set Post Status` — rewrite the status sidecar of the current version. */
export async function setPostStatus(): Promise<void> {
  const doc = activePostDocument();
  if (!doc) {
    void window.showInformationMessage('AXIS: open a .post or .tvpost file first.');
    return;
  }
  const root = workspaceRoot();
  if (!root) {
    void window.showErrorMessage('AXIS: open a folder before setting a post status.');
    return;
  }
  const slug = slugFromFileName(baseName(doc.uri.path));
  if (!slug) {
    void window.showErrorMessage('AXIS: the file name does not produce a safe post slug.');
    return;
  }
  const layout = await ensureLayout();
  if (!layout) return;
  const pick = await window.showQuickPick([...POST_STATUSES], {
    title: 'Post status',
    placeHolder: 'Status is stored in the sidecar next to the post, not in the file name.',
  });
  if (!pick) return;
  const status = parseStatus(pick);
  if (!status) return;
  const versions = await findExistingVersions(root, layout, slug);
  const version = overwriteVersion(versions);
  const planned = planPostWrites({
    mode: layout,
    title: slug,
    body: '',
    version,
    status,
    kind: 'status',
    imageName: '',
  });
  if (!planned.ok) {
    void window.showErrorMessage(`AXIS: ${planned.error}`);
    return;
  }
  try {
    for (const write of planned.plan.writes) await writeText(root, write.path, write.text);
  } catch (error) {
    logWarn(`post status write failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not write the post status sidecar.');
    return;
  }
  void window.showInformationMessage(`AXIS: post status set to ${status} (v${version}).`);
}

