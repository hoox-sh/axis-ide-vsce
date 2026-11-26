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
 * Pure source-resolution and debounce helpers for the preview panel
 * (spec §5.2, §5.4). No vscode imports; the panel supplies the live
 * editor state.
 */

import { PREVIEW_PANEL_TITLE } from './theme';

export type PreviewSource =
  | { kind: 'selection'; badge: 'Selection'; text: string; fileName: string }
  | { kind: 'file'; badge: '.post' | '.tvpost' | 'Whole file'; text: string; fileName: string }
  | { kind: 'empty' };

export interface PreviewSourceInput {
  /** Base name of the active document, e.g. `notes.tvpost`. '' when none. */
  fileName?: string;
  /** Current selection text (may be empty/whitespace). */
  selection?: string;
  /** Full text of the active document. */
  text?: string;
  /**
   * Editor language id of the active document, when known. Untitled `post`
   * documents have no `.post` file name, so the language id is what routes
   * them to the whole-file path.
   */
  languageId?: string;
}

/** Base name without directories or drive prefixes. */
export function baseName(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

/**
 * Panel title for a preview. Markdown uses `Preview <file name>`; untitled or
 * unnamed documents fall back to the generic panel title.
 */
export function previewPanelTitle(fileName: string): string {
  const name = baseName(fileName).trim();
  return name ? `Preview ${name}` : PREVIEW_PANEL_TITLE;
}

/**
 * Resolution order (spec §5.2):
 * 1. Non-empty selection wins (badge "Selection").
 * 2. `.post` / `.tvpost` file → whole document (badge ".post" / ".tvpost").
 * 3. `.txt` / `.md` file → whole document (badge "Whole file").
 * 4. Untitled `post` language documents (no `.post` name to sniff) → whole
 *    document (badge ".post").
 * 5. Anything else (or no editor) → empty state.
 */
export function resolvePreviewSource(input: PreviewSourceInput): PreviewSource {
  const selection = input.selection ?? '';
  const name = input.fileName ? baseName(input.fileName) : '';
  const text = input.text ?? '';
  if (selection.trim().length > 0) {
    return { kind: 'selection', badge: 'Selection', text: selection, fileName: name };
  }
  const lower = name.toLowerCase();
  if (lower.endsWith('.post')) {
    return { kind: 'file', badge: '.post', text, fileName: name };
  }
  if (lower.endsWith('.tvpost')) {
    return { kind: 'file', badge: '.tvpost', text, fileName: name };
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return { kind: 'file', badge: 'Whole file', text, fileName: name };
  }
  if (input.languageId === 'post') {
    return { kind: 'file', badge: '.post', text, fileName: name };
  }
  return { kind: 'empty' };
}

/**
 * Split a URI path into directory + base name for building a file-system
 * watcher pattern (posix-style, as used by `Uri.path`). Returns null when the
 * path has no usable base (e.g. root or untitled).
 */
export function splitWatchTarget(uriPath: string): { dir: string; base: string } | null {
  const normalized = uriPath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx === -1) return null;
  const base = normalized.slice(idx + 1);
  if (!base) return null;
  const dir = normalized.slice(0, idx) || '/';
  return { dir, base };
}

/**
 * True when a file-system event for `changedUriString` concerns the document
 * the preview is bound to. Kept pure so the watcher wiring in the panel has a
 * tested decision point; the panel owns the actual watcher lifecycle.
 */
export function shouldRefreshOnFileEvent(
  boundUriString: string | undefined,
  changedUriString: string,
): boolean {
  return !!boundUriString && boundUriString === changedUriString;
}

export interface Debounced {
  (): void;
  cancel(): void;
  pending(): boolean;
}

export interface DebounceTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const defaultTimers: DebounceTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Trailing-edge debounce used for the 250 ms live re-render (spec §5.4).
 * Timers are injectable so tests can drive fake clocks.
 */
export function createDebouncer(
  fn: () => void,
  waitMs: number,
  timers: DebounceTimers = defaultTimers,
): Debounced {
  let handle: unknown = undefined;
  let scheduled = false;
  const debounced = (() => {
    if (scheduled) timers.clear(handle);
    scheduled = true;
    handle = timers.set(() => {
      scheduled = false;
      handle = undefined;
      fn();
    }, waitMs);
  }) as Debounced;
  debounced.cancel = () => {
    if (scheduled) timers.clear(handle);
    scheduled = false;
    handle = undefined;
  };
  debounced.pending = () => scheduled;
  return debounced;
}
