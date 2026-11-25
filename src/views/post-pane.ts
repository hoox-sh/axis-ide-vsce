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
 * Post sidebar (`axis.post`). The webview edits BBCode and previews it.
 * Disk writes go through the pure planner. No network and no publish step.
 */

import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import type { Disposable, WebviewView, WebviewViewProvider } from 'vscode';
import { ConfigurationTarget, Uri, window, workspace } from 'vscode';
import { logWarn } from '../host/logger';
import {
  type PostLayoutMode,
  type PostStatus,
  type PostViewMessage,
  acceptImageName,
  layoutChoiceResult,
  parseLayout,
  parseStatus,
  planPostWrites,
  readPostViewMessage,
  safeRelativeParts,
  slugFromTitle,
} from '../post/layout';
import { previewPostBody, renderPostHtml } from '../post/post-html';
import { errorMessage } from '../shared/guards';

export const POST_VIEW_ID = 'axis.post';
export const POST_SHOW_COMMAND = 'axis.post.show';
export const POST_LAYOUT_COMMAND = 'axis.post.chooseLayout';

const IMAGE_FILTERS = { Images: ['png', 'jpg', 'jpeg', 'gif', 'webp'] };

interface PostPaneHandle {
  dispose(): void;
  openLayoutDialog(): void;
}

function readLayout(): PostLayoutMode | null {
  try {
    return parseLayout(workspace.getConfiguration('axis.post').get('layout'));
  } catch {
    // Host without a configuration registry (tests). Treat as unset.
    return null;
  }
}

function workspaceRoot(): Uri | undefined {
  return workspace.workspaceFolders?.[0]?.uri;
}

class PostPaneProvider implements WebviewViewProvider {
  private view: WebviewView | undefined;
  private version = 1;
  private status: PostStatus = 'draft';
  private lastSlug = '';
  private imageUri: Uri | undefined;
  private pendingLayout = false;
  private layoutCancelled = false;
  private readonly subscriptions: Disposable[] = [];

  resolveWebviewView(view: WebviewView): void {
    this.clearSubscriptions();
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      enableCommandUris: [],
      localResourceRoots: [],
    };
    const layout = readLayout();
    const openLayout = this.pendingLayout || (layout === null && !this.layoutCancelled);
    this.pendingLayout = false;
    try {
      view.webview.html = renderPostHtml(randomBytes(16).toString('hex'), { layout, openLayout });
    } catch {
      // The view may already be gone.
    }
    this.subscriptions.push(
      view.webview.onDidReceiveMessage((message: unknown) => {
        void this.onMessage(message);
      }),
      view.onDidDispose(() => {
        if (this.view === view) this.view = undefined;
        this.clearSubscriptions();
      }),
    );
  }

  openLayoutDialog(): void {
    this.pendingLayout = true;
    this.post({ type: 'showLayout' });
    if (this.view?.visible) this.pendingLayout = false;
  }

  dispose(): void {
    this.clearSubscriptions();
    this.view = undefined;
  }

  private post(message: object): void {
    const view = this.view;
    if (!view) return;
    void view.webview.postMessage(message);
  }

  private postState(notice: string): void {
    this.post({
      type: 'state',
      layout: readLayout(),
      version: this.version,
      status: this.status,
      notice,
    });
  }

  private async onMessage(message: unknown): Promise<void> {
    const request = readPostViewMessage(message);
    if (!request) return;
    switch (request.type) {
      case 'ready':
        this.postState('');
        return;
      case 'preview':
        this.postPreview(request.body);
        return;
      case 'layoutCancel':
        this.onLayoutCancel();
        return;
      case 'layoutConfirm':
        await this.onLayoutConfirm(request.mode);
        return;
      case 'attachImage':
        await this.attachImage();
        return;
      case 'setStatus':
        await this.writeStatus(request);
        return;
      case 'save':
        await this.writeBody(request, 'save');
        return;
      case 'saveVersion':
        await this.writeBody(request, 'save-version');
        return;
      default:
        return;
    }
  }

  private postPreview(body: string): void {
    const preview = previewPostBody(body);
    this.post({ type: 'preview', html: preview.html, warnings: preview.warnings });
  }

  private onLayoutCancel(): void {
    this.layoutCancelled = true;
    this.pendingLayout = false;
    const layout = readLayout();
    this.postState(layout ? 'Layout unchanged.' : 'Save stays off until you choose a layout.');
  }

  private async onLayoutConfirm(mode: string): Promise<void> {
    const decision = layoutChoiceResult(
      'confirm',
      mode,
      (workspace.workspaceFolders?.length ?? 0) > 0,
    );
    if (!decision.ok || !decision.setting) {
      this.postState(decision.ok ? 'Layout unchanged.' : decision.error);
      return;
    }
    const target =
      decision.setting.target === 'workspace' ? ConfigurationTarget.Workspace : ConfigurationTarget.Global;
    try {
      await workspace.getConfiguration('axis.post').update('layout', decision.setting.value, target);
    } catch (error) {
      logWarn(`post layout was not stored: ${errorMessage(error)}`);
      this.postState('Could not store the layout.');
      return;
    }
    this.layoutCancelled = false;
    this.pendingLayout = false;
    this.postState('Layout saved. Posts already on disk stay where they are.');
  }

  private async attachImage(): Promise<void> {
    let picked: Uri[] | undefined;
    try {
      picked = await window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        openLabel: 'Attach image',
        filters: IMAGE_FILTERS,
      });
    } catch (error) {
      logWarn(`post image picker failed: ${errorMessage(error)}`);
      this.postState('Could not attach an image.');
      return;
    }
    const uri = picked?.[0];
    if (!uri) return;
    const name = basename(uri.fsPath || uri.path);
    if (!acceptImageName(name).ok) {
      this.postState('Image file name must be a basename.');
      return;
    }
    this.imageUri = uri;
    this.post({ type: 'image', name });
  }

  private async writeStatus(request: Extract<PostViewMessage, { type: 'setStatus' }>): Promise<void> {
    const status = parseStatus(request.status);
    if (!status) {
      this.postState('Status must be draft, review, published, or archived.');
      return;
    }
    const layout = readLayout();
    if (!layout) {
      this.openLayoutDialog();
      this.postState('Choose where posts are saved before saving.');
      return;
    }
    if (!workspaceRoot()) {
      this.postState('Open a folder before saving a post.');
      return;
    }
    const slug = slugFromTitle(request.title);
    if (!slug.ok) {
      this.postState(slug.error);
      return;
    }
    if (this.lastSlug && this.lastSlug !== slug.slug) {
      this.postState('Save the post before setting status on a new title.');
      return;
    }
    await this.commitWrites({
      layout,
      title: request.title,
      body: '',
      version: this.version,
      status,
      kind: 'status',
      imageName: '',
      notice: `Status updated to ${status}.`,
    });
  }

  private async writeBody(
    request: Extract<PostViewMessage, { type: 'save' | 'saveVersion' }>,
    kind: 'save' | 'save-version',
  ): Promise<void> {
    const layout = readLayout();
    if (!layout) {
      this.openLayoutDialog();
      this.postState('Choose where posts are saved before saving.');
      return;
    }
    if (!workspaceRoot()) {
      this.postState('Open a folder before saving a post.');
      return;
    }
    const slug = slugFromTitle(request.title);
    if (!slug.ok) {
      this.postState(slug.error);
      return;
    }
    let version = this.version;
    let status = this.status;
    let writeKind = kind;
    if (this.lastSlug && slug.slug !== this.lastSlug) {
      version = 1;
      status = 'draft';
      writeKind = 'save';
    }
    const renamed = this.lastSlug !== '' && this.lastSlug !== slug.slug;
    await this.commitWrites({
      layout,
      title: request.title,
      body: request.body,
      version,
      status,
      kind: writeKind,
      imageName: request.imageName,
      notice: '',
      renamed,
    });
  }

  private async commitWrites(input: {
    layout: PostLayoutMode;
    title: string;
    body: string;
    version: number;
    status: PostStatus;
    kind: 'save' | 'save-version' | 'status';
    imageName: string;
    notice: string;
    renamed?: boolean;
  }): Promise<void> {
    const planned = planPostWrites({
      mode: input.layout,
      title: input.title,
      body: input.body,
      version: input.version,
      status: input.status,
      kind: input.kind,
      imageName: input.imageName,
    });
    if (!planned.ok) {
      this.postState(planned.error);
      return;
    }
    const root = workspaceRoot();
    if (!root) {
      this.postState('Open a folder before saving a post.');
      return;
    }
    try {
      for (const write of planned.plan.writes) {
        await writeWorkspaceText(root, write.path, write.text);
      }
      if (planned.plan.imagePath) {
        if (!this.imageUri) {
          this.remember(planned.plan, input.kind);
          const saved = input.kind === 'status' ? input.notice : `Saved ${planned.plan.postFile}.`;
          const renamedNote = input.renamed ? ' A new title starts at version 1.' : '';
          this.postState(`${saved}${renamedNote} No image file attached, so the image was not written.`.trim());
          return;
        }
        await copyWorkspaceFile(root, planned.plan.imagePath, this.imageUri);
      }
    } catch (error) {
      logWarn(`post save failed: ${errorMessage(error)}`);
      this.postState('Could not save the post.');
      return;
    }
    this.remember(planned.plan, input.kind);
    if (input.kind === 'status') {
      this.postState(input.notice);
      return;
    }
    const renamed = input.renamed ? ' A new title starts at version 1.' : '';
    this.postState(`Saved ${planned.plan.postFile}.${renamed}`);
  }

  private remember(
    plan: { version: number; status: PostStatus; slug: string },
    kind: 'save' | 'save-version' | 'status',
  ): void {
    this.version = plan.version;
    this.status = plan.status;
    if (kind !== 'status') this.lastSlug = plan.slug;
  }

  private clearSubscriptions(): void {
    for (const subscription of this.subscriptions.splice(0)) {
      try {
        subscription.dispose();
      } catch {
        // The host may already have dropped the listener.
      }
    }
  }
}

async function writeWorkspaceText(root: Uri, rel: string, text: string): Promise<void> {
  const parts = safeRelativeParts(rel);
  if (!parts) throw new Error('unsafe path');
  if (parts.length > 1) {
    await workspace.fs.createDirectory(Uri.joinPath(root, ...parts.slice(0, -1)));
  }
  await workspace.fs.writeFile(Uri.joinPath(root, ...parts), new TextEncoder().encode(text));
}

async function copyWorkspaceFile(root: Uri, rel: string, source: Uri): Promise<void> {
  const parts = safeRelativeParts(rel);
  if (!parts) throw new Error('unsafe path');
  if (parts.length > 1) {
    await workspace.fs.createDirectory(Uri.joinPath(root, ...parts.slice(0, -1)));
  }
  await workspace.fs.copy(source, Uri.joinPath(root, ...parts), { overwrite: true });
}

export function registerPostPane(): PostPaneHandle {
  const provider = new PostPaneProvider();
  const registration = window.registerWebviewViewProvider(POST_VIEW_ID, provider, {
    webviewOptions: { retainContextWhenHidden: true },
  });
  return {
    dispose() {
      registration.dispose();
      provider.dispose();
    },
    openLayoutDialog() {
      provider.openLayoutDialog();
    },
  };
}
