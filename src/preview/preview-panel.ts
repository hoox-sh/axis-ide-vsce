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
 * Post preview webview panel (spec §5). Read-only, no scripts, no
 * local resources, no command links. The host pushes complete static
 * documents; the webview has no executable content at all.
 *
 * This is the only `vscode`-importing module in src/preview. All decisions
 * are delegated to pure helpers (preview-source, preview-html, bbcode).
 */

import { randomBytes } from 'node:crypto';
import { Disposable, RelativePattern, Uri, ViewColumn, window, workspace, type WebviewPanel } from 'vscode';
import { logDebug, logError } from '../host/logger';
import { renderBbcode } from './render';
import { renderPreviewDocument } from './preview-html';
import { baseName, createDebouncer, resolvePreviewSource, shouldRefreshOnFileEvent, splitWatchTarget } from './preview-source';
import { PREVIEW_PANEL_TITLE } from './theme';

type BoundKind = 'selection' | 'file' | 'empty';

interface BoundSource {
  kind: BoundKind;
  uriString: string;
  fileName: string;
  badge: string;
  /** Last non-empty selection text (selection sources only). */
  lastText: string;
}

const DEBOUNCE_MS = 250;

export class PreviewPanel {
  private panel: WebviewPanel | undefined;
  private bound: BoundSource | null = null;
  private disposed = false;
  private readonly subscriptions: Disposable[] = [];
  /** Watcher for externally-triggered changes to the bound file (not editor edits). */
  private fileWatcher: Disposable | undefined;
  private readonly refresh: ReturnType<typeof createDebouncer>;

  constructor() {
    this.refresh = createDebouncer(() => this.render(), DEBOUNCE_MS);
  }

  /**
   * Reveal the preview. Pass `ViewColumn.Beside` (default) to open beside the
   * editor, or `ViewColumn.Active` to replace the active editor column
   * (Markdown-preview style).
   */
  reveal(column: ViewColumn = ViewColumn.Beside): void {
    if (this.disposed) return;
    if (this.panel) {
      this.panel.reveal(column);
      this.bindFromActiveEditor();
      this.render();
      return;
    }
    this.bindFromActiveEditor();
    const title = this.bound?.fileName ? `${PREVIEW_PANEL_TITLE} — ${this.bound.fileName}` : PREVIEW_PANEL_TITLE;
    const panel = window.createWebviewPanel(
      'axis.post.preview',
      title,
      column,
      {
        enableScripts: false,
        enableCommandUris: false,
        localResourceRoots: [],
        retainContextWhenHidden: false,
      },
    );
    this.panel = panel;
    this.subscriptions.push(
      panel.onDidDispose(() => {
        this.panel = undefined;
        this.bound = null;
        this.fileWatcher?.dispose();
        this.fileWatcher = undefined;
      }),
      panel.onDidChangeViewState((e) => {
        if (e.webviewPanel.visible) this.render();
      }),
      workspace.onDidChangeTextDocument((e) => {
        if (this.bound && e.document.uri.toString() === this.bound.uriString) {
          this.refresh();
        }
      }),
      window.onDidChangeTextEditorSelection((e) => {
        if (this.bound?.kind === 'selection' && e.textEditor.document.uri.toString() === this.bound.uriString) {
          this.refresh();
        }
      }),
    );
    this.render();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.refresh.cancel();
    this.fileWatcher?.dispose();
    this.fileWatcher = undefined;
    for (const sub of this.subscriptions.splice(0)) sub.dispose();
    this.panel?.dispose();
    this.panel = undefined;
    this.bound = null;
  }

  /** Re-resolve the preview source from the currently active editor. */
  private bindFromActiveEditor(): void {
    // Rebind from scratch: drop any file watcher for the previous binding.
    this.fileWatcher?.dispose();
    this.fileWatcher = undefined;
    const editor = window.activeTextEditor;
    if (!editor) {
      this.bound = { kind: 'empty', uriString: '', fileName: '', badge: '', lastText: '' };
      return;
    }
    const doc = editor.document;
    const fileName = baseName(doc.uri.path);
    const resolved = resolvePreviewSource({
      fileName,
      selection: doc.getText(editor.selection),
      text: doc.getText(),
      languageId: doc.languageId,
    });
    if (resolved.kind === 'empty') {
      this.bound = { kind: 'empty', uriString: doc.uri.toString(), fileName, badge: '', lastText: '' };
      return;
    }
    this.bound = {
      kind: resolved.kind,
      uriString: doc.uri.toString(),
      fileName: resolved.fileName,
      badge: resolved.badge,
      lastText: resolved.text,
    };
    this.bindFileWatcher();
  }

  /**
   * Watch the bound file for external changes (editor auto-revert does not
   * reliably reach `onDidChangeTextDocument`, e.g. files outside the
   * workspace or watcher exclusions). Editor edits still flow through
   * `onDidChangeTextDocument`; both debounce into the same 250 ms refresh.
   * Only file-scheme documents are watchable; empty and selection-bound
   * sources are skipped, matching the existing empty-state rules.
   */
  private bindFileWatcher(): void {
    this.fileWatcher?.dispose();
    this.fileWatcher = undefined;
    const bound = this.bound;
    if (!bound || bound.kind !== 'file') return;
    let parsed: Uri;
    try {
      parsed = Uri.parse(bound.uriString);
    } catch (error) {
      logDebug(`preview: cannot parse bound uri: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (parsed.scheme !== 'file') return;
    const target = splitWatchTarget(parsed.path);
    if (!target) return;
    const parent = Uri.from({ scheme: parsed.scheme, authority: parsed.authority, path: target.dir });
    const watcher = workspace.createFileSystemWatcher(new RelativePattern(parent, target.base));
    const onEvent = (changed: Uri): void => {
      if (shouldRefreshOnFileEvent(bound.uriString, changed.toString())) this.refresh();
    };
    this.fileWatcher = Disposable.from(
      watcher,
      watcher.onDidChange(onEvent),
      watcher.onDidCreate(onEvent),
      watcher.onDidDelete(onEvent),
    );
  }

  private render(): void {
    const panel = this.panel;
    if (!panel) return;
    const bound = this.bound;
    const nonce = randomBytes(16).toString('hex');
    try {
      if (!bound || bound.kind === 'empty') {
        panel.webview.html = renderPreviewDocument({
          content: { kind: 'empty' },
          sourceBadge: '—',
          sourceName: '',
          warnings: [],
          nonce,
        });
        return;
      }
      const doc = workspace.textDocuments.find((d) => d.uri.toString() === bound.uriString);
      if (!doc) {
        panel.webview.html = renderPreviewDocument({
          content: { kind: 'error', message: 'Source closed. Run AXIS: Preview Post again.' },
          sourceBadge: bound.badge,
          sourceName: bound.fileName,
          warnings: [],
          nonce,
        });
        return;
      }
      let text: string;
      if (bound.kind === 'selection') {
        const editor = window.activeTextEditor;
        const live =
          editor && editor.document.uri.toString() === bound.uriString
            ? editor.document.getText(editor.selection)
            : '';
        if (live.trim().length > 0) bound.lastText = live;
        text = bound.lastText;
      } else {
        text = doc.getText();
      }
      const { html, warnings } = renderBbcode(text);
      panel.webview.html = renderPreviewDocument({
        content: { kind: 'post', html },
        sourceBadge: bound.badge,
        sourceName: bound.fileName,
        warnings,
        nonce,
      });
    } catch (error) {
      logError(`preview render failed: ${error instanceof Error ? error.message : String(error)}`);
      try {
        panel.webview.html = renderPreviewDocument({
          content: { kind: 'error' },
          sourceBadge: bound?.badge ?? '—',
          sourceName: bound?.fileName ?? '',
          warnings: [],
          nonce,
        });
      } catch (inner) {
        logDebug(`preview fallback failed: ${inner instanceof Error ? inner.message : String(inner)}`);
      }
    }
  }
}

