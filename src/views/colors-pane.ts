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
 * Colors webview. HTML is set when the view resolves. Later script edits and
 * editor switches are posted as scan messages so the working-color draft
 * survives keystrokes. Replace goes through TextEditor.edit (one undo stop).
 */

import { randomBytes } from 'node:crypto';
import type { Disposable, TextDocument, TextEditor, WebviewView, WebviewViewProvider } from 'vscode';
import { Range, window, workspace } from 'vscode';
import { renderColorsPaneHtml } from '../host/run-panes';
import {
  formatReplacement,
  hitsForKey,
  isPineColorsSource,
  planColorEdits,
  readColorPaneRequest,
  scanPineColors,
  uniqueColorChips,
  type ColorEditSpan,
  type ColorPaneRequest,
  type PineColorHit,
} from '../pine/color-scan';

const SCAN_DEBOUNCE_MS = 80;

function documentPath(doc: TextDocument): string {
  return doc.uri.fsPath || doc.uri.path || '';
}

function activePineEditor(): TextEditor | undefined {
  const editor = window.activeTextEditor;
  if (!editor) return undefined;
  if (!isPineColorsSource(editor.document.languageId, documentPath(editor.document))) return undefined;
  return editor;
}

function editorForUri(uri: string): TextEditor | undefined {
  const active = window.activeTextEditor;
  if (active && active.document.uri.toString() === uri) return active;
  return window.visibleTextEditors.find((editor) => editor.document.uri.toString() === uri);
}

class ColorsPaneProvider implements WebviewViewProvider {
  private view: WebviewView | undefined;
  private boundUri = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly subscriptions: Disposable[] = [];

  resolveWebviewView(view: WebviewView): void {
    this.clearSubscriptions();
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      enableCommandUris: [],
      localResourceRoots: [],
    };
    this.paint();
    this.subscriptions.push(
      view.webview.onDidReceiveMessage((message: unknown) => {
        void this.onMessage(message);
      }),
      window.onDidChangeActiveTextEditor(() => this.schedule()),
      workspace.onDidChangeTextDocument((event) => {
        const editor = activePineEditor();
        if (!editor) {
          if (this.boundUri) this.schedule();
          return;
        }
        if (event.document.uri.toString() === editor.document.uri.toString()) this.schedule();
      }),
      view.onDidDispose(() => {
        if (this.view === view) this.view = undefined;
        this.clearSubscriptions();
      }),
    );
  }

  private paint(): void {
    const view = this.view;
    if (!view) return;
    const editor = activePineEditor();
    const source = editor ? editor.document.getText() : '';
    const uri = editor ? editor.document.uri.toString() : '';
    this.boundUri = uri;
    try {
      view.webview.html = renderColorsPaneHtml(randomBytes(16).toString('hex'), source, uri);
    } catch {
      // The view may already be gone.
    }
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.postScan();
    }, SCAN_DEBOUNCE_MS);
  }

  private postScan(): void {
    const view = this.view;
    if (!view) return;
    const editor = activePineEditor();
    const uri = editor ? editor.document.uri.toString() : '';
    const hits = editor ? scanPineColors(editor.document.getText()) : [];
    this.boundUri = uri;
    void view.webview.postMessage({
      type: 'scan',
      uri,
      hits,
      chips: uniqueColorChips(hits),
    });
  }

  private postStatus(text: string): void {
    const view = this.view;
    if (!view) return;
    void view.webview.postMessage({ type: 'status', text });
  }

  private async onMessage(message: unknown): Promise<void> {
    const request = readColorPaneRequest(message);
    if (!request) return;
    if (!this.boundUri || request.uri !== this.boundUri) {
      this.postStatus('Open a Pine script to edit colors');
      return;
    }
    const editor = editorForUri(request.uri);
    if (!editor || !isPineColorsSource(editor.document.languageId, documentPath(editor.document))) {
      this.postStatus('Open a Pine script to edit colors');
      return;
    }
    if (request.type === 'jump') {
      this.jump(editor, request);
      return;
    }
    await this.replace(editor, request);
  }

  private jump(editor: TextEditor, request: Extract<ColorPaneRequest, { type: 'jump' }>): void {
    const text = editor.document.getText();
    let from = request.from;
    let to = request.to;
    if (text.slice(from, to) !== request.expected) {
      const nearest = nearestHit(
        scanPineColors(text).filter((hit) => hit.text === request.expected),
        request.from,
      );
      if (!nearest) {
        this.postStatus('Color moved — list refreshed');
        this.postScan();
        return;
      }
      from = nearest.from;
      to = nearest.to;
    }
    const start = editor.document.positionAt(from);
    const end = editor.document.positionAt(to);
    void window.showTextDocument(editor.document, {
      selection: new Range(start, end),
      preview: false,
      preserveFocus: false,
    });
  }

  private async replace(
    editor: TextEditor,
    request: Extract<ColorPaneRequest, { type: 'replace' | 'replaceAll' }>,
  ): Promise<void> {
    const text = editor.document.getText();
    const hits = hitsForKey(scanPineColors(text), request.key);
    const spans = spansFor(text, hits, request);
    if (!spans) {
      this.postStatus('Color moved — list refreshed');
      this.postScan();
      return;
    }
    const replacement = formatReplacement(request.r, request.g, request.b, request.transp, request.style);
    const plan = planColorEdits(text, spans, replacement);
    if (!plan.ok) {
      this.postStatus('Color moved — list refreshed');
      this.postScan();
      return;
    }
    const line = editor.document.positionAt(plan.edits[0]?.from ?? 0).line + 1;
    const count = plan.edits.length;
    let applied = false;
    try {
      applied = await editor.edit((builder) => {
        for (const edit of plan.edits) {
          builder.replace(
            new Range(editor.document.positionAt(edit.from), editor.document.positionAt(edit.to)),
            edit.text,
          );
        }
      });
    } catch {
      applied = false;
    }
    if (!applied) {
      this.postStatus('Edit failed');
      return;
    }
    this.postStatus(request.type === 'replaceAll' ? `Replaced ${count}` : `Replaced L${line}`);
    this.schedule();
  }

  private clearSubscriptions(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const subscription of this.subscriptions.splice(0)) {
      try {
        subscription.dispose();
      } catch {
        // The host may already have dropped the listener.
      }
    }
  }
}

function nearestHit(hits: readonly PineColorHit[], from: number): PineColorHit | undefined {
  return [...hits].sort((a, b) => Math.abs(a.from - from) - Math.abs(b.from - from))[0];
}

function spansFor(
  text: string,
  hits: readonly PineColorHit[],
  request: Extract<ColorPaneRequest, { type: 'replace' | 'replaceAll' }>,
): ColorEditSpan[] | null {
  if (request.type === 'replaceAll') {
    if (!hits.length) return null;
    return hits.map((hit) => ({ from: hit.from, to: hit.to, expected: hit.text }));
  }
  const exact = hits.find(
    (hit) => hit.from === request.from && hit.to === request.to && hit.text === request.expected,
  );
  if (exact) return [{ from: exact.from, to: exact.to, expected: exact.text }];
  if (text.slice(request.from, request.to) === request.expected) {
    return [{ from: request.from, to: request.to, expected: request.expected }];
  }
  const nearest = nearestHit(hits, request.from);
  if (!nearest) return null;
  return [{ from: nearest.from, to: nearest.to, expected: nearest.text }];
}

/** Register the Colors view. Disposed with the extension context. */
export function registerColorsPane(viewId: string): Disposable {
  return window.registerWebviewViewProvider(viewId, new ColorsPaneProvider());
}
