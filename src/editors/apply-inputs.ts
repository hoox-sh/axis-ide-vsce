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
 * Thin executor for `chart.applyInputs`: validate against the live script and
 * either persist the id-keyed map + hand the title→value map to the run, or
 * refuse without touching the document.
 *
 * vscode-free so it stays unit-testable — the caller resolves the script text
 * (active editor, else disk via `readChartScriptSource`) and injects effects.
 */

import { planInputApply } from '../run/apply-inputs';
import { storedInputsMap, writeScriptInputs, type AxisChartDocV1 } from './chart-document';

export interface ApplyInputsTarget {
  readonly documentData: AxisChartDocV1;
  update(next: AxisChartDocV1): void;
}

export interface ApplyInputsEffects {
  /** Script text for the chart's Pine source; undefined when unresolvable. */
  script: string | undefined;
  showError(message: string): void;
  logWarn?(message: string): void;
}

export type ApplyInputsResult =
  | { ok: true; titleMap: Record<string, unknown>; warnings: string[] }
  | { ok: false };

/**
 * Validate + persist. On any failure the document is left untouched and
 * `showError` receives a single user-facing message.
 */
export function applyChartInputs(
  target: ApplyInputsTarget,
  submitted: ReadonlyArray<{ id: string; value: unknown }>,
  effects: ApplyInputsEffects,
): ApplyInputsResult {
  if (effects.script === undefined) {
    effects.showError(
      'AXIS: cannot apply inputs — the Pine source for this chart could not be read.',
    );
    return { ok: false };
  }
  const plan = planInputApply({
    script: effects.script,
    submitted,
    stored: storedInputsMap(target.documentData),
  });
  if (!plan.ok) {
    effects.showError(`AXIS: ${plan.message}`);
    return { ok: false };
  }
  const warn = effects.logWarn;
  if (warn) {
    for (const warning of plan.warnings) warn(`chart inputs: ${warning}`);
  }
  target.update(writeScriptInputs(target.documentData, plan.storedMap));
  return { ok: true, titleMap: plan.titleMap, warnings: plan.warnings };
}
