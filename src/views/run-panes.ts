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
 * Standalone AXIS panes in the bottom panel (`axisPanel`): Strategy Report,
 * Logs, Glyphs, and Colors. Each pane is a WebviewView that repaints from the
 * host-side run-results store; the chart webview is not involved.
 *
 * Glyphs carry one nonce'd inline script (filter + insert-at-cursor). Colors
 * keeps its copy script and posts scan updates so a working-color draft survives
 * keystrokes. Strategy/Logs are script-free; their actions (Copy CSV, Clear,
 * Inspect trade) are `command:` links allowlisted via `enableCommandUris`.
 */

import { randomBytes } from 'node:crypto';
import type { Disposable, WebviewView, WebviewViewProvider } from 'vscode';
import { env, Selection, window } from 'vscode';
import { parseGlyphInsertMessage, type GlyphInsertRequest } from '../host/glyph-pane-message';
import {
  renderColorsPaneHtml,
  renderGlyphsPaneHtml,
  renderLogsPaneHtml,
  renderStrategyPaneHtml,
} from '../host/run-panes';
import { getLatestRunResults, startRunResultsStore, subscribeRunResults } from '../run/run-results';
import { registerColorsPane } from './colors-pane';

export const STRATEGY_VIEW_ID = 'axis.strategy';
export const LOGS_VIEW_ID = 'axis.logs';
export const GLYPHS_VIEW_ID = 'axis.glyphs';
export const COLORS_VIEW_ID = 'axis.colors';

export const AXIS_PANEL_CONTAINER = 'axisPanel';
/** Same id as AXIS_PANEL_CONTAINER. The activity-bar container `axisPanes` is not contributed. */
export const AXIS_PANES_CONTAINER = AXIS_PANEL_CONTAINER;

export const RUN_PANE_VIEW_IDS = [STRATEGY_VIEW_ID, LOGS_VIEW_ID, GLYPHS_VIEW_ID, COLORS_VIEW_ID] as const;
export type RunPaneKind = 'strategy' | 'logs' | 'glyphs' | 'colors';

const ENABLE_SCRIPTS: Record<RunPaneKind, boolean> = {
  strategy: false,
  logs: false,
  glyphs: true,
  colors: true,
};

const COMMAND_URIS: Record<RunPaneKind, readonly string[]> = {
  strategy: ['axis.strategy.copyCsv', 'axis.inspectTrade'],
  logs: ['axis.logs.clear'],
  glyphs: [],
  colors: [],
};

function renderPane(kind: RunPaneKind, nonce: string): string {
  switch (kind) {
    case 'strategy':
      return renderStrategyPaneHtml(getLatestRunResults().strategy, nonce);
    case 'logs':
      return renderLogsPaneHtml(getLatestRunResults().logs, nonce);
    case 'glyphs':
      return renderGlyphsPaneHtml(nonce);
    case 'colors':
      return renderColorsPaneHtml(nonce);
  }
}

class RunPaneProvider implements WebviewViewProvider {
  private view: WebviewView | undefined;
  private unsubscribe: (() => void) | undefined;
  private messageSub: Disposable | undefined;
  /** Serialize rapid glyph clicks so each reads the previous insert's cursor. */
  private insertQueue: Promise<void> = Promise.resolve();

  constructor(private readonly kind: RunPaneKind) {}

  resolveWebviewView(view: WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: ENABLE_SCRIPTS[this.kind],
      enableCommandUris: [...COMMAND_URIS[this.kind]],
      localResourceRoots: [],
    };
    this.messageSub?.dispose();
    this.messageSub = undefined;
    const messageSub =
      this.kind === 'glyphs'
        ? view.webview.onDidReceiveMessage((raw) => {
            const request = parseGlyphInsertMessage(raw);
            if (!request) return;
            this.insertQueue = this.insertQueue
              .then(() => this.insertGlyph(request))
              .catch(() => undefined);
          })
        : undefined;
    this.messageSub = messageSub;
    this.paint();
    // Live panes follow the run store. Colors posts scans from its own provider.
    if (this.kind === 'strategy' || this.kind === 'logs') {
      this.unsubscribe?.();
      const sub = subscribeRunResults(() => this.paint());
      this.unsubscribe = () => sub.dispose();
    }
    view.onDidDispose(() => {
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      messageSub?.dispose();
      if (this.messageSub === messageSub) this.messageSub = undefined;
      if (this.view === view) this.view = undefined;
    });
  }

  /**
   * Insert at the visible active editor cursor; replace every selection. When
   * there is no writable visible editor, copy to the clipboard instead so the
   * pane still works with the chart/terminal focused.
   */
  private async insertGlyph(request: GlyphInsertRequest): Promise<void> {
    let inserted = false;
    const editor = window.activeTextEditor;
    if (editor && window.visibleTextEditors.includes(editor)) {
      try {
        const selections = [...editor.selections];
        const ok = await editor.edit((edit) => {
          for (const selection of selections) edit.replace(selection, request.text);
        });
        if (ok) {
          inserted = true;
          try {
            editor.selections = selections.map((selection) => {
              const position = selection.start.translate(0, request.text.length);
              return new Selection(position, position);
            });
            editor.revealRange(editor.selection);
          } catch {
            // Text landed; only the cursor/scroll update failed.
          }
        }
      } catch {
        inserted = false;
      }
    }
    let copied = false;
    if (!inserted) {
      try {
        await env.clipboard.writeText(request.text);
        copied = true;
      } catch {
        copied = false;
      }
    }
    try {
      await this.view?.webview.postMessage({
        type: 'glyph.result',
        inserted,
        copied,
        label: request.label,
      });
    } catch {
      // View may be gone.
    }
  }

  private paint(): void {
    const view = this.view;
    if (!view) return;
    try {
      view.webview.html = renderPane(this.kind, randomBytes(16).toString('hex'));
    } catch {
      // View may already be gone.
    }
  }
}

/** Register the four pane views. Disposed with the extension context. */
export function registerRunPanes(): Disposable[] {
  const kinds: Array<[RunPaneKind, string]> = [
    ['strategy', STRATEGY_VIEW_ID],
    ['logs', LOGS_VIEW_ID],
    ['glyphs', GLYPHS_VIEW_ID],
  ];
  // Start the run-results store at activation so runs that finish before a
  // pane is first opened are retained for when it is.
  startRunResultsStore();
  return [
    ...kinds.map(([kind, id]) => window.registerWebviewViewProvider(id, new RunPaneProvider(kind))),
    registerColorsPane(COLORS_VIEW_ID),
  ];
}
