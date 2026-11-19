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
 * What a desk flowchart choice writes. No VS Code imports.
 * Href ids come from the tables below, never from snapshot text.
 */

export const DESK_SELECT_COMMAND = 'axis.desk.select';
export const DESK_PICK_DATA_COMMAND = 'axis.pickData';
export const DESK_ENGINE_SETUP_COMMAND = 'axis.engine.setup';
export const DESK_SET_PRO_KEY_COMMAND = 'axis.secrets.setProKey';

/** Command argument. `mock` is the Sample node id; the argument is `sample`. */
export const DESK_SELECT_IDS = [
  'sample',
  'coinbase',
  'bybit',
  'csv',
  'server',
  'local',
  'pyodide',
  'pro',
] as const;

export type DeskSelectId = (typeof DESK_SELECT_IDS)[number];

const DESK_SELECT_ID_SET: ReadonlySet<string> = new Set(DESK_SELECT_IDS);

export function isDeskSelectId(id: string): id is DeskSelectId {
  return DESK_SELECT_ID_SET.has(id);
}

export type DeskSelectWrite = {
  section: 'axis.chart' | 'axis.datafeed' | 'axis.engine';
  key: 'useMockBars' | 'exchange' | 'mode';
  value: boolean | 'coinbase' | 'bybit' | 'server' | 'local' | 'pyodide';
};

export type DeskSelectCommand =
  | typeof DESK_PICK_DATA_COMMAND
  | typeof DESK_ENGINE_SETUP_COMMAND
  | typeof DESK_SET_PRO_KEY_COMMAND;

export type DeskSelectPlan = {
  writes: readonly DeskSelectWrite[];
  command?: DeskSelectCommand;
};

export type DeskSelectContext = {
  localProvisioned: boolean;
  allowPyodide: boolean;
  /** Engine after `auto` resolves. Not the raw mode string. */
  resolvedEngine: 'server' | 'local' | 'pyodide';
};

const NONE: DeskSelectPlan = { writes: [] };

/**
 * One choice. Unknown ids, a gated Pyodide, and a no-op shape write nothing.
 * CSV, unprovisioned Local, and Pro run an existing command instead of a silent flag.
 */
export function planDeskSelect(id: string, ctx: DeskSelectContext): DeskSelectPlan {
  if (!isDeskSelectId(id)) return NONE;
  switch (id) {
    case 'sample':
      return { writes: [{ section: 'axis.chart', key: 'useMockBars', value: true }] };
    case 'coinbase':
      return {
        writes: [
          { section: 'axis.chart', key: 'useMockBars', value: false },
          { section: 'axis.datafeed', key: 'exchange', value: 'coinbase' },
        ],
      };
    case 'bybit':
      return {
        writes: [
          { section: 'axis.chart', key: 'useMockBars', value: false },
          { section: 'axis.datafeed', key: 'exchange', value: 'bybit' },
        ],
      };
    case 'server':
      return { writes: [{ section: 'axis.engine', key: 'mode', value: 'server' }] };
    case 'local':
      if (ctx.localProvisioned !== true) {
        return { writes: [], command: DESK_ENGINE_SETUP_COMMAND };
      }
      return { writes: [{ section: 'axis.engine', key: 'mode', value: 'local' }] };
    case 'pyodide':
      if (ctx.allowPyodide !== true) return NONE;
      return { writes: [{ section: 'axis.engine', key: 'mode', value: 'pyodide' }] };
    case 'csv':
      return { writes: [], command: DESK_PICK_DATA_COMMAND };
    case 'pro':
      return {
        writes:
          ctx.resolvedEngine === 'server'
            ? []
            : [{ section: 'axis.engine', key: 'mode', value: 'server' }],
        command: DESK_SET_PRO_KEY_COMMAND,
      };
  }
}

/** Accept the spread command arg, or the one-element JSON array if the host did not spread it. */
export function deskSelectArg(choice: unknown): string {
  if (typeof choice === 'string') return choice;
  if (Array.isArray(choice) && choice.length === 1 && typeof choice[0] === 'string') {
    return choice[0];
  }
  return '';
}

/** `command:axis.desk.select?` plus a JSON array of one closed id. */
export function deskSelectHref(id: DeskSelectId): string {
  return `command:${DESK_SELECT_COMMAND}?${encodeURIComponent(JSON.stringify([id]))}`;
}

/**
 * Node id on the flowchart → href. Keys are the renderer's own ids.
 * Sample's node id is `mock`; the command argument is `sample`.
 */
const FLOW_NODE_IDS = {
  csv: 'csv',
  mock: 'sample',
  coinbase: 'coinbase',
  bybit: 'bybit',
  server: 'server',
  local: 'local',
  pro: 'pro',
  pyodide: 'pyodide',
} as const;

type FlowNodeId = keyof typeof FLOW_NODE_IDS;

const FLOW_NODE_ID_SET: ReadonlySet<string> = new Set(Object.keys(FLOW_NODE_IDS));

export type DeskNodeLinkFacts = {
  localProvisioned: boolean;
  allowPyodide: boolean;
};

function isFlowNodeId(nodeId: string): nodeId is FlowNodeId {
  return FLOW_NODE_ID_SET.has(nodeId);
}

/** Undefined means the node is not a link (Edge, gated Pyodide, or an unknown id). */
export function deskNodeHref(nodeId: string, facts: DeskNodeLinkFacts): string | undefined {
  if (!isFlowNodeId(nodeId)) return undefined;
  const id = FLOW_NODE_IDS[nodeId];
  if (id === 'csv') return `command:${DESK_PICK_DATA_COMMAND}`;
  if (id === 'pyodide' && facts.allowPyodide !== true) return undefined;
  if (id === 'local' && facts.localProvisioned !== true) {
    return `command:${DESK_ENGINE_SETUP_COMMAND}`;
  }
  return deskSelectHref(id);
}
