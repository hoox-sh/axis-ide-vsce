// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Confirm gate for Pine `input.*` declarations carrying `confirm=true`.
 *
 * The plain Run path (no `opts.inputs`) must not silently execute a script
 * whose author asked the user to confirm one or more inputs before the first
 * run. `buildConfirmGatePlan` is the pure decision: which declarations
 * require confirmation, and what effective value each carries. The caller
 * (extension host) owns the modal and the abort; this module never blocks,
 * throws, or touches the UI.
 *
 * Effective value resolution mirrors the engine payload:
 * `values[title] ?? defval` — the persisted/live override wins, the declared
 * default is the fallback.
 */

import type { PineInputDecl } from './pine-inputs';

export interface ConfirmGateRow {
  title: string;
  value: string;
}

export interface ConfirmGatePlan {
  /** True when at least one declaration carries `confirm: true`. */
  required: boolean;
  /** One row per confirm-gated declaration, in declaration order. */
  rows: ConfirmGateRow[];
}

function formatConfirmGateValue(value: unknown): string {
  if (value === undefined || value === null) return '(not set)';
  if (typeof value === 'string') return value === '' ? '(empty)' : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

export function buildConfirmGatePlan(
  decls: ReadonlyArray<PineInputDecl>,
  effectiveValues?: Record<string, unknown> | null,
): ConfirmGatePlan {
  const values = effectiveValues ?? {};
  const rows: ConfirmGateRow[] = [];
  for (const decl of decls) {
    if (decl.confirm !== true) continue;
    const effective = values[decl.title] ?? decl.defval;
    rows.push({ title: decl.title, value: formatConfirmGateValue(effective) });
  }
  return { required: rows.length > 0, rows };
}
