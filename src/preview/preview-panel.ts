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
 * Post preview webview panels (spec §5). Read-only, no scripts, no
 * local resources, no command links. The host pushes complete static
 * documents; the webview has no executable content at all.
 *
 * Markdown-preview parity: one panel per source document. A panel stays
 * bound to the document it was opened for, so switching editors or creating
 * another post never re-points an existing preview at a different source.
 * Opening the same document again reuses its panel; opening a different
 * document creates a second preview.
 *
 * This is the only `vscode`-importing module in src/preview. All decisions
 * are delegated to pure helpers (preview-source, preview-html, bbcode).
 */

import { randomBytes } from 'node:crypto';
import {
  Disposable,
  RelativePattern,
  Uri,
  ViewColumn,
  window,
  workspace,
  type TextDocument,
  type TextEditor,
  type WebviewPanel,
} from 'vscode';
import { logDebug, logError } from '../host/logger';
import { renderBbcode } from './render';
import { renderPreviewDocument } from './preview-html';
import {
  baseName,
  createDebouncer,
  previewPanelTitle,
  resolvePreviewSource,
  shouldRefreshOnFileEvent,
  splitWatchTarget,
  type Debounced,
  type PreviewSource,
} from './preview-source';

type BoundKind = PreviewSource['kind'];

interface BoundSource {
  kind: BoundKind;
  uriString: string;
  fileName: string;
  badge: string;
  /** Last text handed to the renderer (whole file or selection). */
  lastText: string;
}

interface PreviewEntry {
  panel: WebviewPanel;
  bound: BoundSource;
  /** Watcher for externally-triggered changes to the bound file (not editor edits). */
  fileWatcher: Disposable | undefined;
  refresh: Debounced;
}

const DEBOUNCE_MS = 250;
const PREVIEW_PANEL_TYPE = 'axis.post.preview';

/** One read-only Post preview panel per source document URI (debounced refresh). */
export class PreviewPanel {
  /** One preview per source document URI. */
  private readonly entries = new Map<string, PreviewEntry>();
  private disposed = false;
  private readonly subscriptions: Disposable[] = [];

  constructor() {
    this.subscriptions.push(
      workspace.onDidChangeTextDocument((event) => {
        const entry = this.entries.get(event.document.uri.toString());
        if (entry) entry.refresh();
      }),
      workspace.onDidOpenTextDocument((doc) => {
        const entry = this.entries.get(doc.uri.toString());
        if (entry) entry.refresh();
      }),
      window.onDidChangeTextEditorSelection((event) => {
        const entry = this.entries.get(event.textEditor.document.uri.toString());
        if (entry?.bound.kind === 'selection') entry.refresh();
      }),
      workspace.onDidCloseTextDocument((doc) => {
        // Keep the last rendered content (Markdown-preview style); a later
        // reopen of the same URI renders from the live document again.
        const entry = this.entries.get(doc.uri.toString());
        if (entry) entry.refresh();
      }),
      // The preview webview is script-free (spec §5, docs/csp-matrix.md), so
      // it persists no webview state and a window reload cannot restore its
      // content. Registering a serializer still matters: without one VS Code
      // shows a "lost state" error tab after reload; with one the stale
      // preview tab closes itself cleanly and the preview commands reopen it.
      window.registerWebviewPanelSerializer(PREVIEW_PANEL_TYPE, {
        deserializeWebviewPanel(panel: WebviewPanel): Thenable<void> {
          panel.dispose();
          return Promise.resolve();
        },
      }),
    );
  }

  /**
   * Reveal the preview for `document`, creating it when needed.
   * Pass `ViewColumn.Active` for "Open Preview" (same column) or
   * `ViewColumn.Beside` for "Open Preview to the Side" (Markdown style).
   * A non-empty `selectionText` previews the selection instead of the file.
   */
  reveal(
    document: TextDocument,
    column: ViewColumn = ViewColumn.Beside,
    selectionText?: string,
  ): void {
    if (this.disposed) return;
    const key = document.uri.toString();
    const existing = this.entries.get(key);
    if (existing) {
      existing.panel.reveal(column);
      this.bindEntry(existing, document, selectionText);
      this.renderEntry(key);
      return;
    }

    const bound = this.resolveBound(document, selectionText);
    const refresh = createDebouncer(() => this.renderEntry(key), DEBOUNCE_MS);
    const panel = window.createWebviewPanel(
      PREVIEW_PANEL_TYPE,
      previewPanelTitle(bound.fileName),
      column,
      {
        enableScripts: false,
        enableCommandUris: false,
        enableFindWidget: true,
        localResourceRoots: [],
        retainContextWhenHidden: false,
      },
    );
    const entry: PreviewEntry = { panel, bound, fileWatcher: undefined, refresh };
    this.entries.set(key, entry);
    panel.onDidDispose(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      entry.refresh.cancel();
      entry.fileWatcher?.dispose();
      entry.fileWatcher = undefined;
    });
    panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.visible) entry.refresh();
    });
    this.bindFileWatcher(entry);
    this.renderEntry(key);
  }

  /**
   * Reveal a preview for the active document. Commands use this path; the
   * document is resolved before the panel is revealed so focus changes caused
   * by revealing a webview cannot retarget the preview. An explicit `uri` from
   * an editor-title command wins over the active editor.
   */
  revealActive(column: ViewColumn = ViewColumn.Beside, uri?: Uri): void {
    if (this.disposed) return;
    const requested = uri
      ? workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString())
      : undefined;
    if (requested) {
      const editor = window.visibleTextEditors.find(
        (candidate) => candidate.document.uri.toString() === requested.uri.toString(),
      );
      const selection =
        editor && editor === window.activeTextEditor
          ? requested.getText(editor.selection)
          : '';
      this.reveal(requested, column, selection);
      return;
    }
    const editor = this.pickActiveEditor();
    if (!editor) {
      void window.showInformationMessage(
        'AXIS: Open a .post, .tvpost, .txt, or .md file to preview it.',
      );
      return;
    }
    this.reveal(
      editor.document,
      column,
      editor === window.activeTextEditor ? editor.document.getText(editor.selection) : '',
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const sub of this.subscriptions.splice(0)) sub.dispose();
    for (const entry of [...this.entries.values()]) {
      entry.refresh.cancel();
      entry.fileWatcher?.dispose();
      entry.fileWatcher = undefined;
      entry.panel.dispose();
    }
    this.entries.clear();
  }

  /**
   * Prefer the active editor when it can be previewed; otherwise fall back to
   * a visible post/previewable editor. This keeps the command useful when a
   * webview (the preview itself) has focus and `activeTextEditor` is undefined.
   */
  private pickActiveEditor(): TextEditor | undefined {
    const active = window.activeTextEditor;
    if (
      active &&
      this.isPreviewable(active.document, active.document.getText(active.selection))
    ) {
      return active;
    }
    const candidates = [active, ...window.visibleTextEditors].filter(
      (editor): editor is TextEditor => editor !== undefined,
    );
    const previewable = candidates.find((editor) => this.isPreviewable(editor.document));
    return previewable ?? active ?? candidates[0];
  }

  private isPreviewable(document: TextDocument, selection = ''): boolean {
    return (
      resolvePreviewSource({
        fileName: baseName(document.uri.path),
        selection,
        text: document.getText(),
        languageId: document.languageId,
      }).kind !== 'empty'
    );
  }

  private resolveBound(document: TextDocument, selectionText?: string): BoundSource {
    const fileName = baseName(document.uri.path);
    const resolved = resolvePreviewSource({
      fileName,
      selection: selectionText ?? '',
      text: document.getText(),
      languageId: document.languageId,
    });
    if (resolved.kind === 'empty') {
      return {
        kind: 'empty',
        uriString: document.uri.toString(),
        fileName,
        badge: '',
        lastText: '',
      };
    }
    return {
      kind: resolved.kind,
      uriString: document.uri.toString(),
      fileName: resolved.fileName,
      badge: resolved.badge,
      lastText: resolved.text,
    };
  }

  private bindEntry(
    entry: PreviewEntry,
    document: TextDocument,
    selectionText?: string,
  ): void {
    entry.fileWatcher?.dispose();
    entry.fileWatcher = undefined;
    entry.bound = this.resolveBound(document, selectionText);
    entry.panel.title = previewPanelTitle(entry.bound.fileName);
    this.bindFileWatcher(entry);
  }

  /**
   * Watch the bound file for external changes (editor auto-revert does not
   * reliably reach `onDidChangeTextDocument`, e.g. files outside the
   * workspace or watcher exclusions). Editor edits still flow through
   * `onDidChangeTextDocument`; both debounce into the same 250 ms refresh.
   * Only file-scheme documents are watchable; empty and selection-bound
   * sources are skipped, matching the existing empty-state rules.
   */
  private bindFileWatcher(entry: PreviewEntry): void {
    entry.fileWatcher?.dispose();
    entry.fileWatcher = undefined;
    const bound = entry.bound;
    if (bound.kind !== 'file') return;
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
      if (shouldRefreshOnFileEvent(bound.uriString, changed.toString())) entry.refresh();
    };
    entry.fileWatcher = Disposable.from(
      watcher,
      watcher.onDidChange(onEvent),
      watcher.onDidCreate(onEvent),
      watcher.onDidDelete(onEvent),
    );
  }

  private renderEntry(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    const { panel, bound } = entry;
    const nonce = randomBytes(16).toString('hex');
    try {
      if (bound.kind === 'empty') {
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
      let text: string;
      if (bound.kind === 'selection') {
        const live = this.liveSelection(bound.uriString);
        if (live !== undefined && live.trim().length > 0) bound.lastText = live;
        text = bound.lastText;
      } else if (doc) {
        text = doc.getText();
        bound.lastText = text;
      } else {
        // Source closed: keep the last rendered snapshot (Markdown-preview style).
        text = bound.lastText;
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
          sourceBadge: bound.badge || '—',
          sourceName: bound.fileName,
          warnings: [],
          nonce,
        });
      } catch (inner) {
        logDebug(`preview fallback failed: ${inner instanceof Error ? inner.message : String(inner)}`);
      }
    }
  }

  /** Live selection for the bound document, or undefined when it has no editor. */
  private liveSelection(uriString: string): string | undefined {
    const editor =
      window.activeTextEditor?.document.uri.toString() === uriString
        ? window.activeTextEditor
        : window.visibleTextEditors.find((e) => e.document.uri.toString() === uriString);
    return editor?.document.getText(editor.selection);
  }
}
