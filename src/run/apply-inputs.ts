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
 * Plan a `chart.applyInputs` submission against the declarations parsed from
 * the current Pine source.
 *
 * The webview posts `{ inputs: [{ id, value }] }` keyed by declaration id
 * (`input-<index>[-<varName>]`). The host re-validates every value against
 * the declaration it was parsed from — never trusting the webview — then
 * rewrites the stored map to the id-keyed shape and derives the engine-facing
 * title→value map.
 *
 * Failure is total: when any submitted value fails validation the caller must
 * not persist anything and must not run. Unknown ids are dropped with a
 * warning (the script changed under the user); duplicate titles resolve to the
 * first declaration, also with a warning.
 */

import {
  migrateStoredInputs,
  translateStoredInputs,
} from '../editors/chart-document';
import { declarePineInputs, type PineInputDecl } from './pine-inputs';

const MAX_STRING_LENGTH = 40_960;
const SESSION_RE = /^([01]\d|2[0-3])[0-5]\d-([01]\d|2[0-3])[0-5]\d$/;

export interface PlanInputApplyArgs {
  /** Pine source text for the chart's script. */
  script: string;
  /** Submitted entries exactly as they arrived on the wire (already shape-checked). */
  submitted: ReadonlyArray<{ id: string; value: unknown }>;
  /** Current `scripts[0].inputs` map (id-keyed current format or legacy title keys). */
  stored: Record<string, unknown> | undefined;
}

export type PlanInputApplyResult =
  | {
      ok: true;
      /** Id-keyed map to persist to `scripts[0].inputs`. */
      storedMap: Record<string, unknown>;
      /** Title→value map for the engine (`titleMap`). First declaration wins on duplicate titles. */
      titleMap: Record<string, unknown>;
      warnings: string[];
    }
  | { ok: false; message: string };

function optionMatches(options: readonly string[], value: unknown): boolean {
  const text = value === null || value === undefined ? '' : String(value);
  return options.some((option) => String(option) === text);
}

/** Declaration whose own `defval` is not among its `options` (webview marks the row read-only). */
function isInvalidDeclaration(decl: PineInputDecl): boolean {
  const options =
    Array.isArray(decl.options) && decl.options.length > 0 ? decl.options : undefined;
  if (!options || decl.defval === undefined) return false;
  return !optionMatches(options, decl.defval);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function rangeError(decl: PineInputDecl, n: number): string | null {
  if (decl.min !== undefined && n < decl.min) return `must be at least ${decl.min}`;
  if (decl.max !== undefined && n > decl.max) return `must be at most ${decl.max}`;
  if (decl.step !== undefined && decl.step > 0) {
    const base = decl.min ?? 0;
    const ratio = (n - base) / decl.step;
    if (Math.abs(ratio - Math.round(ratio)) > 1e-9) {
      return `must use steps of ${decl.step} from ${base}`;
    }
  }
  return null;
}

/** Mirror of the webview rules (`state.ts validateInput`). Returns an error message or null. */
export function validateInputValue(decl: PineInputDecl, value: unknown): string | null {
  const label = decl.title || decl.varName || decl.id;
  const type = decl.type.toLowerCase();
  const options =
    Array.isArray(decl.options) && decl.options.length > 0 ? decl.options : undefined;

  if (isInvalidDeclaration(decl)) {
    return `"${label}" is not editable: its default value is not among its options`;
  }
  if (options && type !== 'bool' && type !== 'boolean') {
    return optionMatches(options, value)
      ? null
      : `"${label}" must be one of: ${options.join(', ')}`;
  }
  switch (type) {
    case 'int':
    case 'integer': {
      const n = toFiniteNumber(value);
      if (n === null) return `"${label}" must be a number`;
      if (!Number.isInteger(n)) return `"${label}" must be a whole number`;
      const range = rangeError(decl, n);
      return range ? `"${label}" ${range}` : null;
    }
    case 'float':
    case 'double':
    case 'number':
    case 'price': {
      const n = toFiniteNumber(value);
      if (n === null) return `"${label}" must be a number`;
      const range = rangeError(decl, n);
      return range ? `"${label}" ${range}` : null;
    }
    case 'string':
    case 'text_area': {
      const text =
        typeof value === 'string'
          ? value
          : typeof value === 'number' || typeof value === 'boolean'
            ? String(value)
            : null;
      if (text === null) return `"${label}" must be text`;
      if (text.length > MAX_STRING_LENGTH) {
        return `"${label}" exceeds ${MAX_STRING_LENGTH} characters`;
      }
      return null;
    }
    case 'session': {
      const text = typeof value === 'string' ? value.trim() : '';
      return SESSION_RE.test(text) ? null : `"${label}" must match hhmm-hhmm (for example 0600-1700)`;
    }
    case 'time':
      return toFiniteNumber(value) === null ? `"${label}" must be a valid time` : null;
    case 'bool':
    case 'boolean': {
      if (typeof value === 'boolean') return null;
      if (value === 'true' || value === 'false') return null;
      return `"${label}" must be true or false`;
    }
    default: {
      if (value === null || value === undefined) return null;
      const t = typeof value;
      if (t === 'string' || t === 'number' || t === 'boolean') return null;
      return `"${label}" must be a string, number, or boolean`;
    }
  }
}

/** Canonicalize a validated value for persistence / the engine. */
export function canonicalizeInputValue(decl: PineInputDecl, value: unknown): unknown {
  const type = decl.type.toLowerCase();
  if (type === 'bool' || type === 'boolean') {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  }
  if (type === 'int' || type === 'integer' || type === 'time') {
    const n = toFiniteNumber(value);
    return n === null ? value : Math.trunc(n);
  }
  if (type === 'float' || type === 'double' || type === 'number' || type === 'price') {
    const n = toFiniteNumber(value);
    return n === null ? value : n;
  }
  if (type === 'string' || type === 'text_area') {
    if (typeof value === 'string') return value;
    if (value === null || value === undefined) return '';
    return String(value);
  }
  if (type === 'session') {
    return typeof value === 'string' ? value.trim() : value;
  }
  if (
    type === 'source' ||
    type === 'timeframe' ||
    type === 'symbol' ||
    type === 'color' ||
    type === 'colour' ||
    type === 'enum' ||
    type === 'options'
  ) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  }
  return value;
}

/**
 * Validate + plan an apply. Pure: no I/O, no logging (warnings are returned).
 */
export function planInputApply(args: PlanInputApplyArgs): PlanInputApplyResult {
  const { script, submitted, stored } = args;
  const warnings: string[] = [];
  const decls = declarePineInputs(script);
  const byId = new Map(decls.map((decl) => [decl.id, decl]));

  // Keep the last value per id; flag duplicates instead of silently picking one.
  const submittedMap = new Map<string, unknown>();
  for (const entry of submitted) {
    if (!byId.has(entry.id)) {
      warnings.push(`ignoring unknown input id "${entry.id}"`);
      continue;
    }
    if (submittedMap.has(entry.id)) {
      warnings.push(`duplicate submission for input "${entry.id}"; the last value wins`);
    }
    submittedMap.set(entry.id, entry.value);
  }

  // Validate in declaration order for stable, deterministic error messages.
  for (const decl of decls) {
    if (!submittedMap.has(decl.id)) continue;
    const problem = validateInputValue(decl, submittedMap.get(decl.id));
    if (problem) return { ok: false, message: problem };
  }

  const submittedRecord: Record<string, unknown> = {};
  for (const [id, value] of submittedMap) {
    const decl = byId.get(id);
    submittedRecord[id] = decl ? canonicalizeInputValue(decl, value) : value;
  }

  const storedMap = migrateStoredInputs(stored, decls, submittedRecord);
  const titleMap = translateStoredInputs(storedMap, decls, (message) => {
    warnings.push(message);
  });
  // An anonymous declaration (no title) cannot be addressed by the engine;
  // drop it from the title map rather than broadcast one value to every blank title.
  if (Object.hasOwn(titleMap, '')) {
    delete titleMap[''];
    warnings.push('dropping value for an input without a title; the engine requires a title');
  }

  return { ok: true, storedMap, titleMap, warnings };
}
