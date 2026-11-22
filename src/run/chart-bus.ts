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
 * Minimal host→chart notify bus so RunOrchestrator / live fan-out can paint
 * open panels without importing the custom editor module (keeps unit tests
 * vscode-free).
 *
 * `seriesKey` lets the editor filter panels so a run for one chart does not
 * overwrite another open `*.axis.json` webview.
 *
 * Last successful `chart.full` per seriesKey is retained so a panel that
 * opens / re-handshakes after a run can replay the paint (retainContextWhenHidden
 * is false — hide→show would otherwise wipe run overlays back to mock-only).
 *
 * Live `chart.delta` fans out the same way; deltas are not retained for replay
 * (gap → chart.requestReload / host resume remints a fresh full).
 */

import type {
  ChartDebugCursorPayload,
  ChartDeltaPayload,
  ChartFullPayload,
  HostRunStatusPayload,
} from '../protocol';

export type ChartFullNotify = {
  type: 'chart.full';
  payload: ChartFullPayload;
  seriesKey: string;
};

export type ChartDeltaNotify = {
  type: 'chart.delta';
  payload: ChartDeltaPayload;
  seriesKey: string;
};

export type ChartNotifyMessage =
  | ChartFullNotify
  | ChartDeltaNotify
  | { type: 'host.run.status'; payload: HostRunStatusPayload; seriesKey?: string }
  | { type: 'chart.debugCursor'; payload: ChartDebugCursorPayload; seriesKey?: string };

export type ChartNotifyHandler = (message: ChartNotifyMessage) => void;

const listeners = new Set<ChartNotifyHandler>();
/** Last chart.full per seriesKey (run paint replay). Oldest insertion is evicted past the cap. */
const lastFullBySeries = new Map<string, ChartFullNotify>();
/** Switching symbols must not retain every full bar array for the session. */
const MAX_LAST_FULLS = 32;

/** Subscribe; returns disposer. Never throws. */
export function subscribeChartNotify(handler: ChartNotifyHandler): { dispose(): void } {
  listeners.add(handler);
  return {
    dispose() {
      listeners.delete(handler);
    },
  };
}

/** Fan-out to all subscribers. Remembers last chart.full per seriesKey. */
export function notifyChart(message: ChartNotifyMessage): void {
  if (message.type === 'chart.full' && message.seriesKey) {
    // Re-insert so an updated key is newest and is not the next eviction.
    if (lastFullBySeries.has(message.seriesKey)) lastFullBySeries.delete(message.seriesKey);
    lastFullBySeries.set(message.seriesKey, message);
    while (lastFullBySeries.size > MAX_LAST_FULLS) {
      const oldest = lastFullBySeries.keys().next().value;
      if (oldest === undefined) break;
      lastFullBySeries.delete(oldest);
    }
  }
  for (const handler of [...listeners]) {
    try {
      handler(message);
    } catch {
      // listener may be disposing
    }
  }
}

/**
 * Last run `chart.full` for a seriesKey, if any.
 * Used by the chart editor after handshake to replay paint.
 */
export function getLastChartFull(seriesKey: string): ChartFullNotify | undefined {
  const key = String(seriesKey ?? '');
  if (!key) return undefined;
  return lastFullBySeries.get(key);
}

/** All retained chart.full paints (for scrubbed LM status summaries). */
export function listLastChartFulls(): readonly ChartFullNotify[] {
  return [...lastFullBySeries.values()];
}

/** Test helper — clear listeners + last-full cache. */
export function resetChartBusForTests(): void {
  listeners.clear();
  lastFullBySeries.clear();
}
