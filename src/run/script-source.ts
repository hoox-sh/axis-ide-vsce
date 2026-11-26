// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Choose which Pine script text a run should execute.
 *
 * Two sources exist:
 * - `explicit` — bound to a specific caller (the `.axis.json` chart that asked
 *   for the run). Presence is authoritative: when `explicit` is provided the
 *   active editor is never consulted, because with a custom editor focused
 *   `window.activeTextEditor` is undefined (or an unrelated file) and the run
 *   must still target THIS chart's script.
 * - `active` — the focused text editor, used by the command-palette path.
 *
 * Never throws. Whitespace-only text is treated as missing.
 */

export interface RunScriptCandidate {
  /** Script text. */
  text: string;
  /** Filesystem path when the source is file-backed; omitted/empty for buffers. */
  path?: string;
}

export interface ChooseRunScriptInput {
  /** Chart-bound source. Presence is authoritative — no fall-through to `active`. */
  explicit?: RunScriptCandidate;
  /** Active-editor source. Used only when `explicit` is absent. */
  active?: RunScriptCandidate;
}

export interface ChosenRunScript {
  /** Script text to hand to the engine. */
  script: string;
  /** Filesystem path, or '' when the source has no path. */
  pinePath: string;
}

function normalize(candidate: RunScriptCandidate | undefined): ChosenRunScript | undefined {
  if (!candidate || typeof candidate !== 'object') return undefined;
  const text = typeof candidate.text === 'string' ? candidate.text : '';
  if (text.trim().length === 0) return undefined;
  const path = typeof candidate.path === 'string' ? candidate.path.trim() : '';
  return { script: text, pinePath: path };
}

/**
 * Resolve the run source. Explicit (chart-bound) wins outright; when it is
 * present but unusable the result is `undefined` — never a silent fall-through
 * to whatever editor happens to have focus.
 */
export function chooseRunScript(input: ChooseRunScriptInput): ChosenRunScript | undefined {
  if (input.explicit !== undefined) {
    return normalize(input.explicit);
  }
  return normalize(input.active);
}

export type MissingRunScriptKind = 'no-pine' | 'empty-pine' | 'chart-no-script';

/**
 * Explain why {@link chooseRunScript} returned undefined. Pure so the command
 * layer can show a specific message without re-testing editor state.
 *
 * - `chart-no-script`: the chart's bound source was supplied but is unusable.
 * - `empty-pine`: a Pine editor is active, but its buffer is blank.
 * - `no-pine`: there was no Pine editor at all.
 * - `undefined`: a usable source exists (the caller should not have asked).
 */
export function classifyMissingRunScript(
  input: ChooseRunScriptInput,
): MissingRunScriptKind | undefined {
  if (chooseRunScript(input) !== undefined) return undefined;
  if (input.explicit !== undefined) return 'chart-no-script';
  if (input.active === undefined) return 'no-pine';
  const text = typeof input.active.text === 'string' ? input.active.text : '';
  return text.trim().length === 0 ? 'empty-pine' : 'no-pine';
}
