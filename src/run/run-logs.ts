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
 * Normalize engine `log.*` output for the chart webview.
 *
 * The pynescript runtime exports the Pine `log.*` buffer as
 * `[{ level, message }]` on every run result (`_export_pine_logs`). Engine
 * transports (`mapEngineResponse`) cap the array at 200 lines of ≤2000 chars;
 * this module normalizes levels/messages into a stable wire shape shared by
 * `chart.full` payloads and the webview state. Never throws.
 */

import { isPlainObject } from '../shared/guards';
import { scrubSecrets } from './scrub';

/** One normalized log line. `bar`/`time` are present only if an engine sends them. */
export interface RunLogLine {
  level: 'info' | 'warn' | 'error';
  message: string;
  /** 0-based bar index, when the engine reports one. */
  bar?: number;
  /** Epoch ms of the bar, when the engine reports one. */
  time?: number;
}

/** Hard cap on lines forwarded to the webview (mirrors the engine cap). */
export const MAX_LOG_LINES = 200;
/** Hard cap on message length after normalization. */
export const MAX_LOG_MESSAGE = 500;

function normalizeLevel(raw: unknown): RunLogLine['level'] {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'error' || s === 'err' || s === 'fatal' || s === 'critical') return 'error';
  if (s === 'warn' || s === 'warning') return 'warn';
  return 'info';
}

function finiteNumber(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function normalizeLine(item: unknown): RunLogLine | undefined {
  if (typeof item === 'string') {
    const message = item.trim().slice(0, MAX_LOG_MESSAGE);
    return message ? { level: 'info', message: scrubSecrets(message) } : undefined;
  }
  if (!isPlainObject(item)) return undefined;
  const rawMessage = item.message ?? item.msg ?? item.text;
  const message = String(rawMessage ?? '').trim().slice(0, MAX_LOG_MESSAGE);
  if (!message) return undefined;
  const line: RunLogLine = {
    level: normalizeLevel(item.level ?? item.severity),
    message: scrubSecrets(message),
  };
  const bar = finiteNumber(item.bar ?? item.bar_index ?? item.barIndex);
  if (bar !== undefined) line.bar = bar;
  const time = finiteNumber(item.time ?? item.bar_time ?? item.barTime ?? item.ts);
  if (time !== undefined) line.time = time;
  return line;
}

/**
 * Normalize a raw engine `logs` value. Returns `undefined` when the input is
 * not an array (engine sent nothing); returns `[]` when the engine reported
 * an empty run (an empty array is meaningful — it clears stale webview state).
 */
export function normalizeRunLogs(raw: unknown): RunLogLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: RunLogLine[] = [];
  for (const item of raw) {
    if (out.length >= MAX_LOG_LINES) break;
    const line = normalizeLine(item);
    if (line) out.push(line);
  }
  return out;
}
