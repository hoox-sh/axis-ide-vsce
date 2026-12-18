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
 * Per-line profiler decorations for Pine editors (TradingView / AXIS parity).
 *
 * A compact `%` chip at the start of each profiled line (VS Code has no
 * gutter-decoration API, so the chip is an inline `before` decoration at
 * column 0), a hot-line accent for the top three lines, and a hover card
 * (ms / execs / share). The profile comes from the engine `/run` response
 * when `axis.profiler.enabled` is on and the request sends `profiler: true`.
 *
 * Runs reveal the chart tab, so the script editor may be hidden when the
 * profile arrives. The module keeps the profile and paints as soon as the
 * document is visible again; any edit to the document invalidates it.
 */

import {
  DecorationRangeBehavior,
  MarkdownString,
  OverviewRulerLane,
  Range,
  ThemeColor,
  window,
  workspace,
  type DecorationOptions,
  type Disposable,
  type ExtensionContext,
  type TextEditor,
  type TextEditorDecorationType,
  type Uri,
} from 'vscode';
import {
  formatPct,
  hottestLines,
  normalizeRunProfile,
  profileLineMap,
  runTotalMs,
  type RunProfile,
} from '../host/line-profile';

let chipType: TextEditorDecorationType | undefined;
let hotLineType: TextEditorDecorationType | undefined;
let coolLineType: TextEditorDecorationType | undefined;

interface ProfilerState {
  profile?: RunProfile;
  docUri?: string;
  version?: number;
}

const state: ProfilerState = {};

function ensureDecorationTypes(): void {
  chipType ??= window.createTextEditorDecorationType({
    rangeBehavior: DecorationRangeBehavior.ClosedClosed,
    before: {
      margin: '0 0.55em 0 0',
      fontStyle: 'normal',
      fontWeight: '500',
      textDecoration: 'none',
    },
  });
  hotLineType ??= window.createTextEditorDecorationType({
    isWholeLine: true,
    rangeBehavior: DecorationRangeBehavior.ClosedClosed,
    backgroundColor: 'rgba(255, 180, 84, 0.07)',
    overviewRulerColor: 'rgba(255, 180, 84, 0.75)',
    overviewRulerLane: OverviewRulerLane.Right,
  });
  coolLineType ??= window.createTextEditorDecorationType({
    isWholeLine: true,
    rangeBehavior: DecorationRangeBehavior.ClosedClosed,
    backgroundColor: 'rgba(139, 156, 255, 0.05)',
    overviewRulerColor: 'rgba(139, 156, 255, 0.55)',
    overviewRulerLane: OverviewRulerLane.Right,
  });
}

function clearEditor(editor: TextEditor | undefined): void {
  if (!editor) return;
  if (chipType) editor.setDecorations(chipType, []);
  if (hotLineType) editor.setDecorations(hotLineType, []);
  if (coolLineType) editor.setDecorations(coolLineType, []);
}

function hoverFor(
  lineNo: number,
  stat: { ms: number; execs: number; pct: number },
): MarkdownString {
  const lines = [
    '**AXIS profiler**',
    '',
    `**line ${lineNo}** — ${stat.ms.toFixed(1)} ms · ${Math.trunc(stat.execs)} execs · ${stat.pct.toFixed(1)}%`,
  ];
  const context: string[] = [];
  if (state.profile?.totalMs != null) {
    context.push(`${state.profile.totalMs.toFixed(1)} ms run`);
  }
  if (state.profile?.bars != null) {
    context.push(`${state.profile.bars} ${state.profile.bars === 1 ? 'bar' : 'bars'}`);
  }
  if (state.profile?.mode) {
    context.push(state.profile.mode);
  }
  if (context.length) {
    lines.push('', context.join(' · '));
  }
  const phases = Object.entries(state.profile?.phases ?? {})
    .filter(([, ms]) => ms > 0)
    .map(([key, ms]) => `${key.replace(/_ms$/, '')} ${ms.toFixed(1)} ms`)
    .join(' · ');
  if (phases) {
    lines.push('', phases);
  }
  const md = new MarkdownString(lines.join('\n'), true);
  md.isTrusted = false;
  md.supportHtml = false;
  return md;
}

/** Render the active profile into *editor*. Returns the number of painted lines. */
function render(editor: TextEditor): number {
  if (!state.profile || !chipType || !hotLineType || !coolLineType) {
    return 0;
  }
  const map = profileLineMap(state.profile);
  if (map.size === 0) {
    clearEditor(editor);
    return 0;
  }
  const hot = hottestLines(state.profile);
  const chips: DecorationOptions[] = [];
  const hotLines: DecorationOptions[] = [];
  const coolLines: DecorationOptions[] = [];
  const doc = editor.document;

  for (const [lineNo, stat] of map) {
    if (lineNo < 1 || lineNo > doc.lineCount) continue;
    if (!(stat.ms > 0 || stat.execs > 0 || stat.pct > 0)) continue;
    const line = doc.lineAt(lineNo - 1);
    // `TextLine.lineNumber` is already 0-based (lineNo - 1).
    const range = new Range(line.lineNumber, 0, line.lineNumber, 0);
    const isHot = hot.has(lineNo);
    const hover = hoverFor(lineNo, stat);
    chips.push({
      range,
      hoverMessage: hover,
      renderOptions: {
        before: {
          contentText: `${formatPct(stat.pct)} `,
          color: isHot
            ? new ThemeColor('editorWarning.foreground')
            : new ThemeColor('editorCodeLens.foreground'),
          backgroundColor: isHot
            ? 'rgba(255, 180, 84, 0.24)'
            : 'rgba(139, 156, 255, 0.18)',
          fontWeight: isHot ? '600' : '400',
        },
      },
    });
    (isHot ? hotLines : coolLines).push({ range, hoverMessage: hover });
  }

  editor.setDecorations(chipType, chips);
  editor.setDecorations(hotLineType, hotLines);
  editor.setDecorations(coolLineType, coolLines);
  return chips.length;
}

/** Paint the stored profile into the visible editor for its document, if any. */
function renderVisible(): void {
  if (!state.profile || !state.docUri) return;
  const editor = window.visibleTextEditors.find(
    (candidate) => candidate.document.uri.toString() === state.docUri,
  );
  if (!editor) return;
  if (state.version !== undefined && editor.document.version !== state.version) return;
  render(editor);
}

export interface LineProfiler {
  /**
   * Store a `/run` payload and paint it when the document is visible.
   * Returns the number of profiled lines (0 when the payload had none).
   */
  apply(uri: Uri, raw: unknown, expectedVersion?: number): number;
  /** Remove the profile and every rendered decoration. */
  clear(showMessage?: boolean): void;
}

/** Register the profiler: document edits invalidate it, visibility repaints it. */
export function registerLineProfiler(context: ExtensionContext): LineProfiler {
  ensureDecorationTypes();

  const clearState = (showMessage: boolean): void => {
    if (state.docUri) {
      for (const editor of window.visibleTextEditors) {
        if (editor.document.uri.toString() === state.docUri) clearEditor(editor);
      }
    }
    state.profile = undefined;
    state.docUri = undefined;
    state.version = undefined;
    if (showMessage) {
      void window.showInformationMessage('AXIS line profile cleared.');
    }
  };

  const subscriptions: Disposable[] = [
    window.onDidChangeVisibleTextEditors(() => renderVisible()),
    window.onDidChangeActiveTextEditor(() => renderVisible()),
    workspace.onDidChangeTextDocument((event) => {
      if (!state.docUri || event.document.uri.toString() !== state.docUri) return;
      // Any edit invalidates the recorded line numbers.
      clearState(false);
    }),
  ];
  context.subscriptions.push(...subscriptions);

  return {
    apply(uri, raw, expectedVersion) {
      const profile = normalizeRunProfile(raw, runTotalMs(raw));
      if (!profile || profile.lines.length === 0) {
        clearState(false);
        return 0;
      }
      state.profile = profile;
      state.docUri = uri.toString();
      state.version = expectedVersion;
      renderVisible();
      return profile.lines.length;
    },
    clear(showMessage = true) {
      clearState(showMessage);
    },
  };
}
