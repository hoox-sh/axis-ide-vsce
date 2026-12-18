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
 * Resolve the Pine script text backing a chart document.
 * Read uses an mtime cache so handshake repaints do not re-read unchanged files.
 * Never throws — callers treat `undefined` as "source unavailable".
 */

import { readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

import type { AxisChartDocV1 } from '../editors/chart-document';
import {
  chartSourceFromScripts,
  isPineFilePath,
  resolveChartSourcePath,
  siblingPineCandidates,
} from './open-chart';

export interface ScriptSource {
  /** Absolute or workspace-relative path the text was read from. */
  path: string;
  text: string;
}

const cache = new Map<string, { mtimeMs: number; text: string }>();

/** Test hook: drop every cached entry. */
export function clearScriptSourceCacheForTests(): void {
  cache.clear();
}

/** Read `path`, caching by mtime. Returns undefined when unreadable. */
export function readScriptSourceCached(path: string): string | undefined {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return undefined;
    const hit = cache.get(path);
    if (hit && hit.mtimeMs === stat.mtimeMs) return hit.text;
    const text = readFileSync(path, 'utf8');
    cache.set(path, { mtimeMs: stat.mtimeMs, text });
    return text;
  } catch {
    return undefined;
  }
}

/**
 * Candidate script paths for a chart doc, in priority order:
 *   1. `scripts[].uri` resolved against the chart dir (or the temp source dir),
 *   2. `doc.sourceFile` (tmp-located charts pin the Pine file),
 *   3. sibling suffix candidates of the chart file (`rsi.axis.json` → `rsi.pyne`…).
 */
export function scriptSourceCandidates(
  doc: AxisChartDocV1,
  chartPath: string | undefined,
): string[] {
  const candidates: string[] = [];
  const sourceFile = doc.sourceFile?.trim() ?? '';
  const safeSourceFile = sourceFile && isPineFilePath(sourceFile) ? sourceFile : '';
  const baseDir = safeSourceFile ? dirname(safeSourceFile) : undefined;
  if (chartPath) {
    const linked = resolveChartSourcePath(chartPath, doc.scripts, baseDir);
    if (linked) candidates.push(linked);
  } else if (safeSourceFile) {
    const linked = chartSourceFromScripts(doc.scripts, safeSourceFile, baseDir);
    if (linked) candidates.push(linked);
  }
  if (safeSourceFile) candidates.push(safeSourceFile);
  if (chartPath) candidates.push(...siblingPineCandidates(chartPath));
  const seen = new Set<string>();
  return candidates.filter((path) => {
    if (!isPineFilePath(path)) return false;
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}

/**
 * First readable script for the chart, or undefined when none resolves.
 * Disk reads are cached by mtime; a changed file is picked up on next call.
 */
export function resolveChartScriptSource(
  doc: AxisChartDocV1,
  chartPath: string | undefined,
): ScriptSource | undefined {
  for (const path of scriptSourceCandidates(doc, chartPath)) {
    const text = readScriptSourceCached(path);
    if (text !== undefined) return { path, text };
  }
  return undefined;
}
