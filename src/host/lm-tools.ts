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
 * Pure helpers for Copilot `languageModelTools`: inventory, confirmation
 * policy, scrubbed snapshots, config patches, and agent knowledge excerpts.
 * Registration lives in `src/lm/register.ts` (VS Code API).
 */

import { buildConfirmGatePlan } from '../run/confirm-gate';
import { LOCAL_ENGINE_DEFAULT_COMMAND } from '../run/local-engine';
import { declarePineInputs } from '../run/pine-inputs';
import { LOCAL_ENGINE_PACKAGE } from '../run/provision';
import { scrubSecrets } from '../run/scrub';
import { classifyLmCsvBarsPath } from './csv-bars';
import {
  DEFAULT_VENUE_EXCHANGE,
  isVenueExchangeId,
  type VenueExchangeId,
} from './venue-exchange';
import type { DataSourceId } from './data-pick';
import type { EngineMode } from './engine-choice';

/**
 * Pick Data fields written onto the chart doc.
 * `exchange` is set only for a venue pick (coinbase / bybit). Sample and CSV omit it.
 */
export function dataPickDocFields(input: {
  symbol: string;
  interval: string;
  barsPath: string;
  venuePick?: string;
}): { symbol: string; interval: string; barsPath: string; exchange?: string } {
  const fields: { symbol: string; interval: string; barsPath: string; exchange?: string } = {
    symbol: input.symbol,
    interval: input.interval,
    barsPath: input.barsPath,
  };
  if (input.venuePick) fields.exchange = input.venuePick;
  return fields;
}

/**
 * Shared Run / Compare confirm decision. `choice` is the modal result
 * (`Run` or anything else). When the script has no `confirm=true` input,
 * the run is allowed and nothing is posted until the caller continues.
 * A required gate allows the engine call only when the choice is exactly `Run`.
 */
export function confirmChoiceAllowsRun(
  script: string,
  inputs: Record<string, unknown> | undefined | null,
  choice: string | undefined,
): boolean {
  const gate = buildConfirmGatePlan(declarePineInputs(script), inputs ?? undefined);
  if (!gate.required) return true;
  return choice === 'Run';
}

/** Packaged knowledge file owned by Docs (oo-spec-1). Ecosystem pack stays first. */
export const AGENT_KNOWLEDGE_REL_PATH = 'media/agent/axis-ecosystem.md';

/** Selectable knowledge packs served by `axis_agent_knowledge`. */
export type AgentKnowledgePackId = 'ecosystem' | 'pine-v6-oop';

export type AgentKnowledgePack = {
  id: AgentKnowledgePackId;
  title: string;
  relPath: string;
};

export const AGENT_KNOWLEDGE_PACKS: readonly AgentKnowledgePack[] = [
  {
    id: 'ecosystem',
    title: 'AXIS / HOOX ecosystem + IDE surface',
    relPath: AGENT_KNOWLEDGE_REL_PATH,
  },
  {
    id: 'pine-v6-oop',
    title: 'Pine Script v6 indicator & strategy writing (OOP)',
    relPath: 'media/agent/pine-v6-oop.md',
  },
];

/** Default excerpt size for `axis_agent_knowledge`. */
export const AGENT_KNOWLEDGE_MAX_CHARS = 6_000;

export const LM_TOOL_NAMES = [
  'axis_run_script',
  'axis_compare_engines',
  'axis_stop_run',
  'axis_show_run_output',
  'axis_open_chart',
  'axis_pick_data',
  'axis_set_config',
  'axis_get_status',
  'axis_inspect_trade',
  'axis_engine_control',
  'axis_secrets_prompt',
  'axis_desk',
  'axis_agent_knowledge',
] as const;

export type LmToolName = (typeof LM_TOOL_NAMES)[number];

export type LmToolContribute = {
  name: LmToolName;
  displayName: string;
  modelDescription: string;
  toolReferenceName: string;
  canBeReferencedInPrompt: boolean;
  tags: string[];
  inputSchema: Record<string, unknown>;
  userDescription?: string;
};

/** Settings keys the agent may set via `axis_set_config` (product surface only). */
export const LM_SETTABLE_KEYS = [
  'axis.engine.mode',
  'axis.engine.endpoint',
  'axis.engine.allowRemoteEndpoint',
  'axis.engine.allowPyodide',
  'axis.engine.local.command',
  'axis.engine.local.python',
  'axis.engine.local.package',
  'axis.engine.local.allowDownload',
  'axis.chart.useMockBars',
  'axis.chart.historyBars',
  'axis.datafeed.exchange',
  'axis.statusbar.enabled',
  'axis.profiler.enabled',
] as const;

export type LmSettableKey = (typeof LM_SETTABLE_KEYS)[number];

/** Contributed `axis.chart.historyBars` maximum; LM values above it clamp. */
export const LM_HISTORY_BARS_MAX = 20_000;

/** LM `historyBars`: integer clamped to 1..`LM_HISTORY_BARS_MAX`. */
export function clampLmHistoryBars(raw: number): number {
  return Math.min(Math.max(1, Math.floor(raw)), LM_HISTORY_BARS_MAX);
}

export type LmConfigPatch = {
  section: string;
  key: string;
  value: unknown;
  /** Prefer Global; application-scoped keys must not use Workspace. */
  target: 'global' | 'workspace' | 'application';
};

export type LmConfirmSpec = {
  title: string;
  message: string;
};

export type LmPrepareDecision = {
  invocationMessage: string;
  confirmation?: LmConfirmSpec;
  /** Set when invoke will refuse (no confirm-and-patch). */
  error?: string;
};

/** package.json `axis.engine.local.command` default. Copilot may only restore this. */
export const LM_LOCAL_COMMAND_DEFAULT = LOCAL_ENGINE_DEFAULT_COMMAND;

/** package.json `axis.engine.local.python` default. Copilot may only restore this. */
export const LM_LOCAL_PYTHON_DEFAULT = 'python3';

/** package.json `axis.engine.local.package` default. Copilot may only restore this. */
export const LM_LOCAL_PACKAGE_DEFAULT = LOCAL_ENGINE_PACKAGE;

/**
 * Copilot may restore the pathless package.json default only (trimmed exact match).
 * Absolute/relative paths, extra args, empty-after-trim, and other binaries are
 * refused so auto-approve cannot spawn them (LLM06). Settings / axis.engine.setup stay open.
 */
export function isLmAllowedLocalSpawnValue(raw: unknown, defaultValue: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/\s/.test(trimmed)) return false;
  const posix = trimmed.replace(/\\/g, '/');
  if (posix.startsWith('/') || posix.startsWith('~') || /^[A-Za-z]:\//.test(posix)) {
    return false;
  }
  if (posix.includes('/')) return false;
  return posix === defaultValue;
}

function lmLocalSpawnRefusal(
  field: 'localCommand' | 'localPython' | 'localPackage',
  setting: string,
  defaultValue: string,
): { ok: false; error: string } {
  return {
    ok: false,
    error: `${field} must be the package default (${defaultValue}). Change ${setting} in Settings.`,
  };
}

/** Guard used by `registerAxisLanguageModelTools`. Missing inventory names throw. */
export function assertLmToolsRegistered(
  registered: Iterable<string>,
  required: readonly string[] = LM_TOOL_NAMES,
): void {
  const have = new Set(registered);
  for (const name of required) {
    if (!have.has(name)) {
      throw new Error(`AXIS LM tool missing registration: ${name}`);
    }
  }
}

export type LmPrepareOpts = {
  /** Workspace / chart dirs used to classify Copilot CSV `barsPath`. */
  barsRoots?: readonly string[];
};

const EMPTY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

/** Contribute inventory — keep in sync with `package.json` languageModelTools. */
export const LM_TOOL_CONTRIBUTES: readonly LmToolContribute[] = [
  {
    name: 'axis_run_script',
    displayName: 'AXIS Run Script',
    modelDescription:
      'Run the active Pine/PYNE buffer through AXIS IDE orchestration. Returns a scrubbed run summary (ids/status only — never secrets or full plot arrays).',
    toolReferenceName: 'axis_run_script',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'pyne', 'run'],
    userDescription: 'Run the active Pine script on the AXIS chart.',
    inputSchema: {
      type: 'object',
      properties: {
        focus: {
          type: 'boolean',
          default: true,
          description: 'When true, surface errors to the user (Run Script). When false, silent.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'axis_compare_engines',
    displayName: 'AXIS Compare Engines',
    modelDescription:
      'Run the same active Pine/PYNE script on two engines with the same bars (default hosted vs pyodide; else hosted vs local). Returns a scrubbed divergence summary (counts + first N points; never secrets or full plot arrays) and paints disagreement markers on the chart.',
    toolReferenceName: 'axis_compare_engines',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'pyne', 'run', 'compare'],
    userDescription: 'Compare the active script across two AXIS engines and mark divergences on the chart.',
    inputSchema: EMPTY_SCHEMA,
  },
  {
    name: 'axis_stop_run',
    displayName: 'AXIS Stop Run',
    modelDescription: 'Abort the in-flight AXIS run (same as axis.stopRun / Ctrl+Enter while running).',
    toolReferenceName: 'axis_stop_run',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'run'],
    inputSchema: EMPTY_SCHEMA,
  },
  {
    name: 'axis_show_run_output',
    displayName: 'AXIS Show Run Output',
    modelDescription: 'Reveal the AXIS Run output channel.',
    toolReferenceName: 'axis_show_run_output',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'run'],
    inputSchema: EMPTY_SCHEMA,
  },
  {
    name: 'axis_open_chart',
    displayName: 'AXIS Open Chart',
    modelDescription:
      'Open or focus the *.axis.json chart for the active Pine buffer (reuse-one-tab; never default Beside; location follows the axis.chart.location setting).',
    toolReferenceName: 'axis_open_chart',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'chart'],
    inputSchema: EMPTY_SCHEMA,
  },
  {
    name: 'axis_pick_data',
    displayName: 'AXIS Pick Data',
    modelDescription:
      'Pick or set chart bars. Omit fields to open the interactive Pick Data UI. Pass symbol/interval/source/exchange/barsPath to apply without prompts. source: mock|csv|coinbase|bybit. exchange: coinbase|bybit.',
    toolReferenceName: 'axis_pick_data',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'data'],
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Pair-form symbol, e.g. BTC/USDT' },
        interval: {
          type: 'string',
          enum: ['1m', '5m', '15m', '1h', '4h', '1d'],
        },
        source: { type: 'string', enum: ['mock', 'csv', 'coinbase', 'bybit'] },
        exchange: { type: 'string', enum: ['coinbase', 'bybit'] },
        barsPath: {
          type: 'string',
          description:
            'CSV path relative to the workspace (source=csv). Empty clears. Absolute or out-of-workspace paths require confirmation.',
        },
        interactive: {
          type: 'boolean',
          description: 'Force the interactive Pick Data UI even when fields are set.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'axis_set_config',
    displayName: 'AXIS Set Config',
    modelDescription:
      'Update AXIS settings the product already exposes (engine mode/endpoint, mock bars, Coinbase or Bybit, statusbar, profiler). localCommand, localPython, and localPackage may only restore package.json defaults (pyne-backend, python3, hoox-pyne-backend); custom spawn values belong in Settings. Never accepts API keys — use axis_secrets_prompt. Returns the applied patch.',
    toolReferenceName: 'axis_set_config',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'settings'],
    inputSchema: {
      type: 'object',
      properties: {
        engineMode: { type: 'string', enum: ['auto', 'server', 'local', 'pyodide'] },
        engineEndpoint: { type: 'string' },
        allowRemoteEndpoint: { type: 'boolean' },
        allowPyodide: { type: 'boolean' },
        localCommand: {
          type: 'string',
          description:
            'Must be the package default pyne-backend. Custom commands belong in Settings.',
        },
        localPython: {
          type: 'string',
          description:
            'Must be the package default python3. Custom interpreters belong in Settings.',
        },
        localPackage: {
          type: 'string',
          description:
            'Must be the package default hoox-pyne-backend. Custom specs belong in Settings.',
        },
        localAllowDownload: { type: 'boolean' },
        useMockBars: { type: 'boolean' },
        historyBars: { type: 'number' },
        datafeedExchange: { type: 'string', enum: ['coinbase', 'bybit'] },
        statusbarEnabled: { type: 'boolean' },
        profilerEnabled: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'axis_get_status',
    displayName: 'AXIS Get Status',
    modelDescription:
      'Scrubbed snapshot: settings, secrets presence (set/missing only), engine status, and last-run summary (counts only — no plot arrays or key material).',
    toolReferenceName: 'axis_get_status',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'status'],
    inputSchema: {
      type: 'object',
      properties: {
        include: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['settings', 'secrets', 'engine', 'lastRun'],
          },
          description: 'Sections to include. Default: all.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'axis_inspect_trade',
    displayName: 'AXIS Inspect Trade',
    modelDescription:
      'Return a scrubbed snapshot of the last strategy-table trade selection (bar index/time, trade summary, capped series values with null=na, static lookahead flags). Never secrets or full plot arrays. Optional seek=true re-seeks the axis-bar session (confirm).',
    toolReferenceName: 'axis_inspect_trade',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'chart', 'debug', 'strategy'],
    userDescription: 'Inspect the last clicked strategy trade (scrubbed bar + series).',
    inputSchema: {
      type: 'object',
      properties: {
        seek: {
          type: 'boolean',
          default: false,
          description:
            'When true, seek the axis-bar session to the last selected bar (starts debug if needed).',
        },
        barIndex: {
          type: 'number',
          description: 'Optional bar index to select and inspect (implies seek).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'axis_engine_control',
    displayName: 'AXIS Engine Control',
    modelDescription:
      'Control the managed local engine: status | start | stop | setup | menu. Prefer status before start.',
    toolReferenceName: 'axis_engine_control',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'engine'],
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'start', 'stop', 'setup', 'menu'],
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'axis_secrets_prompt',
    displayName: 'AXIS Secrets Prompt',
    modelDescription:
      'Secret flows only: status (presence), promptPro, promptWorker, or clear. Never accepts or returns key values — prompts use SecretStorage UI.',
    toolReferenceName: 'axis_secrets_prompt',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'secrets'],
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'promptPro', 'promptWorker', 'clear'],
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'axis_desk',
    displayName: 'AXIS Desk / Start',
    modelDescription:
      'Open Choose How to Run (start), walkthrough fixture, statusbar popup, or toggle the statusbar item.',
    toolReferenceName: 'axis_desk',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'desk'],
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['start', 'walkthrough', 'statusbarPopup', 'statusbarToggle'],
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'axis_agent_knowledge',
    displayName: 'AXIS Agent Knowledge',
    modelDescription:
      'Read scrubbed excerpts from the packaged AXIS knowledge packs in media/agent/. Use pack "pine-v6-oop" for Pine Script v6 OOP indicator/strategy writing, "ecosystem" for the AXIS IDE + HOOX surface. Docs-owned content for Copilot agents.',
    toolReferenceName: 'axis_agent_knowledge',
    canBeReferencedInPrompt: true,
    tags: ['axis', 'docs'],
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional case-insensitive substring filter (section/heading preference).',
        },
        maxChars: {
          type: 'number',
          description: `Max characters per pack to return (default ${AGENT_KNOWLEDGE_MAX_CHARS}).`,
        },
        pack: {
          type: 'string',
          enum: ['all', 'ecosystem', 'pine-v6-oop'],
          description: 'Which knowledge pack to read (default "all").',
        },
      },
      additionalProperties: false,
    },
  },
];

export function isLmToolName(value: string): value is LmToolName {
  return (LM_TOOL_NAMES as readonly string[]).includes(value);
}

/** True when a URL is clearly non-loopback (needs confirm / allowRemote). */
export function isRemoteHttpUrl(raw: string): boolean {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return false;
  try {
    const u = new URL(text);
    const host = u.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    if (host === 'pynescript.online' || host.endsWith('.pynescript.online')) return true;
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return !/^(https?:\/\/)?(127\.0\.0\.1|localhost|\[::1\])\b/i.test(text);
  }
}

export type AxisSettingsSnapshot = {
  engineMode: EngineMode;
  engineEndpoint: string;
  allowRemoteEndpoint: boolean;
  allowPyodide: boolean;
  localCommand: string;
  localPython: string;
  localPackage: string;
  localAllowDownload: boolean;
  useMockBars: boolean;
  historyBars?: number;
  /** Legacy saved source. Empty uses the exchange setting. */
  datafeedSource: string;
  datafeedExchange: string;
  statusbarEnabled: boolean;
  profilerEnabled: boolean;
};

/** Scrub settings for tool results — never echo secrets (none should be here). */
export function scrubSettingsSnapshot(settings: AxisSettingsSnapshot): Record<string, unknown> {
  return {
    engineMode: settings.engineMode,
    engineEndpoint: scrubSecrets(settings.engineEndpoint),
    allowRemoteEndpoint: settings.allowRemoteEndpoint === true,
    allowPyodide: settings.allowPyodide === true,
    localCommand: scrubSecrets(settings.localCommand),
    localPython: scrubSecrets(settings.localPython),
    localPackage: scrubSecrets(settings.localPackage),
    localAllowDownload: settings.localAllowDownload === true,
    useMockBars: settings.useMockBars === true,
    historyBars: settings.historyBars,
    datafeedSource: settings.datafeedSource,
    datafeedExchange: settings.datafeedExchange || DEFAULT_VENUE_EXCHANGE,
    statusbarEnabled: settings.statusbarEnabled === true,
    profilerEnabled: settings.profilerEnabled === true,
  };
}

export type SecretPresenceSnapshot = {
  pro: 'set' | 'missing';
  worker: 'set' | 'missing';
};

export function formatSecretsPresence(presence: SecretPresenceSnapshot): Record<string, string> {
  return {
    pro: presence.pro === 'set' ? 'set' : 'missing',
    worker: presence.worker === 'set' ? 'set' : 'missing',
    note: 'Values never returned — use axis_secrets_prompt for set/clear flows.',
  };
}

export type LastRunSummaryInput = {
  seriesKey?: string;
  seq?: number;
  bars?: unknown;
  plots?: unknown;
  series?: unknown;
  drawings?: unknown;
  strategy?: unknown;
  window?: unknown;
  scriptType?: unknown;
  inputs?: unknown;
  alerts?: unknown;
  message?: unknown;
};

function countArrayish(value: unknown): number | undefined {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value as object).length;
  return undefined;
}

function strategyTradeCount(strategy: unknown): number | undefined {
  if (!strategy || typeof strategy !== 'object') return undefined;
  const trades = (strategy as { trades?: unknown }).trades;
  return Array.isArray(trades) ? trades.length : undefined;
}

/** Counts-only last-run summary — never full plot/bar arrays. */
export function summarizeLastRun(input: LastRunSummaryInput | undefined): Record<string, unknown> {
  if (!input) {
    return { available: false };
  }
  const message =
    typeof input.message === 'string' ? scrubSecrets(input.message) : undefined;
  return {
    available: true,
    seriesKey: input.seriesKey ? scrubSecrets(input.seriesKey) : undefined,
    seq: typeof input.seq === 'number' ? input.seq : undefined,
    barCount: countArrayish(input.bars),
    plotCount: countArrayish(input.plots),
    seriesCount: countArrayish(input.series),
    drawingCount: countArrayish(input.drawings),
    inputCount: countArrayish(input.inputs),
    alertCount: countArrayish(input.alerts),
    tradeCount: strategyTradeCount(input.strategy),
    hasStrategy: Boolean(input.strategy),
    window: input.window && typeof input.window === 'object' ? input.window : undefined,
    scriptType: typeof input.scriptType === 'string' ? input.scriptType : undefined,
    message,
  };
}

type SetConfigInput = {
  engineMode?: string;
  engineEndpoint?: string;
  allowRemoteEndpoint?: boolean;
  allowPyodide?: boolean;
  localCommand?: string;
  localPython?: string;
  localPackage?: string;
  localAllowDownload?: boolean;
  useMockBars?: boolean;
  historyBars?: number;
  datafeedExchange?: string;
  statusbarEnabled?: boolean;
  profilerEnabled?: boolean;
};

function pushPatch(
  out: LmConfigPatch[],
  section: string,
  key: string,
  value: unknown,
  target: LmConfigPatch['target'] = 'global',
): void {
  out.push({ section, key, value, target });
}

/**
 * Validate + plan configuration updates. Rejects unknown keys and bad enums.
 * Does not write — caller applies with WorkspaceConfiguration.update.
 */
export function planConfigUpdates(
  input: SetConfigInput | null | undefined,
): { ok: true; patches: LmConfigPatch[] } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'axis_set_config requires at least one setting field' };
  }
  const patches: LmConfigPatch[] = [];
  if (input.engineMode !== undefined) {
    const mode = String(input.engineMode);
    if (mode !== 'auto' && mode !== 'server' && mode !== 'local' && mode !== 'pyodide') {
      return { ok: false, error: `invalid engineMode: ${mode}` };
    }
    pushPatch(patches, 'axis.engine', 'mode', mode);
  }
  if (input.engineEndpoint !== undefined) {
    const endpoint = String(input.engineEndpoint).trim();
    if (!endpoint) return { ok: false, error: 'engineEndpoint must be non-empty' };
    pushPatch(patches, 'axis.engine', 'endpoint', endpoint);
  }
  if (input.allowRemoteEndpoint !== undefined) {
    if (typeof input.allowRemoteEndpoint !== 'boolean') {
      return { ok: false, error: 'allowRemoteEndpoint must be boolean' };
    }
    // application-scoped in package.json
    pushPatch(patches, 'axis.engine', 'allowRemoteEndpoint', input.allowRemoteEndpoint, 'application');
  }
  if (input.allowPyodide !== undefined) {
    if (typeof input.allowPyodide !== 'boolean') {
      return { ok: false, error: 'allowPyodide must be boolean' };
    }
    pushPatch(patches, 'axis.engine', 'allowPyodide', input.allowPyodide);
  }
  if (input.localCommand !== undefined) {
    if (!isLmAllowedLocalSpawnValue(input.localCommand, LM_LOCAL_COMMAND_DEFAULT)) {
      return lmLocalSpawnRefusal(
        'localCommand',
        'axis.engine.local.command',
        LM_LOCAL_COMMAND_DEFAULT,
      );
    }
    pushPatch(patches, 'axis.engine', 'local.command', String(input.localCommand).trim());
  }
  if (input.localPython !== undefined) {
    if (!isLmAllowedLocalSpawnValue(input.localPython, LM_LOCAL_PYTHON_DEFAULT)) {
      return lmLocalSpawnRefusal(
        'localPython',
        'axis.engine.local.python',
        LM_LOCAL_PYTHON_DEFAULT,
      );
    }
    pushPatch(patches, 'axis.engine', 'local.python', String(input.localPython).trim());
  }
  if (input.localPackage !== undefined) {
    if (!isLmAllowedLocalSpawnValue(input.localPackage, LM_LOCAL_PACKAGE_DEFAULT)) {
      return lmLocalSpawnRefusal(
        'localPackage',
        'axis.engine.local.package',
        LM_LOCAL_PACKAGE_DEFAULT,
      );
    }
    pushPatch(patches, 'axis.engine', 'local.package', String(input.localPackage).trim());
  }
  if (input.localAllowDownload !== undefined) {
    if (typeof input.localAllowDownload !== 'boolean') {
      return { ok: false, error: 'localAllowDownload must be boolean' };
    }
    pushPatch(patches, 'axis.engine', 'local.allowDownload', input.localAllowDownload);
  }
  if (input.useMockBars !== undefined) {
    if (typeof input.useMockBars !== 'boolean') {
      return { ok: false, error: 'useMockBars must be boolean' };
    }
    pushPatch(patches, 'axis.chart', 'useMockBars', input.useMockBars);
  }
  if (input.historyBars !== undefined) {
    const n = Number(input.historyBars);
    if (!Number.isFinite(n) || n < 1) {
      return { ok: false, error: 'historyBars must be a positive number' };
    }
    pushPatch(patches, 'axis.chart', 'historyBars', clampLmHistoryBars(n));
  }
  if (input.datafeedExchange !== undefined) {
    const ex = String(input.datafeedExchange).trim().toLowerCase();
    if (!isVenueExchangeId(ex)) {
      return { ok: false, error: `invalid datafeedExchange: ${ex}` };
    }
    pushPatch(patches, 'axis.datafeed', 'exchange', ex as VenueExchangeId);
  }
  if (input.statusbarEnabled !== undefined) {
    if (typeof input.statusbarEnabled !== 'boolean') {
      return { ok: false, error: 'statusbarEnabled must be boolean' };
    }
    // Matches StatusbarHost: getConfiguration('axis').update('statusbar.enabled', …)
    pushPatch(patches, 'axis', 'statusbar.enabled', input.statusbarEnabled);
  }
  if (input.profilerEnabled !== undefined) {
    if (typeof input.profilerEnabled !== 'boolean') {
      return { ok: false, error: 'profilerEnabled must be boolean' };
    }
    pushPatch(patches, 'axis.profiler', 'enabled', input.profilerEnabled);
  }
  if (patches.length === 0) {
    return { ok: false, error: 'axis_set_config requires at least one setting field' };
  }
  return { ok: true, patches };
}

export type PickDataToolInput = {
  symbol?: string;
  interval?: string;
  source?: string;
  exchange?: string;
  barsPath?: string;
  interactive?: boolean;
};

export function pickDataIsInteractive(input: PickDataToolInput | null | undefined): boolean {
  if (!input || typeof input !== 'object') return true;
  if (input.interactive === true) return true;
  return !(
    input.symbol ||
    input.interval ||
    input.source ||
    input.exchange ||
    typeof input.barsPath === 'string'
  );
}

export function normalizePickDataSource(
  source: string | undefined,
): DataSourceId | undefined {
  if (source === 'mock' || source === 'csv' || source === 'coinbase' || source === 'bybit') {
    return source;
  }
  return undefined;
}

/** Sample and venue flags only. Symbol, interval, and bars path go through planDataPickPersist. */
export function planPickDataSettings(source: DataSourceId): LmConfigPatch[] {
  const patches: LmConfigPatch[] = [];
  if (source === 'mock') {
    pushPatch(patches, 'axis.chart', 'useMockBars', true, 'workspace');
    return patches;
  }
  if (source === 'coinbase' || source === 'bybit') {
    pushPatch(patches, 'axis.chart', 'useMockBars', false, 'workspace');
    pushPatch(patches, 'axis.datafeed', 'exchange', source, 'workspace');
  }
  return patches;
}

/**
 * Confirmation / invocation copy for prepareInvocation.
 * Destructive or network-touching actions get confirmationMessages.
 */
export function prepareLmTool(
  name: LmToolName,
  input: Record<string, unknown> | null | undefined,
  opts?: LmPrepareOpts,
): LmPrepareDecision {
  const body = input && typeof input === 'object' ? input : {};
  switch (name) {
    case 'axis_run_script':
      return {
        invocationMessage: 'Run Pine via AXIS IDE',
        confirmation: {
          title: 'AXIS: Run Script',
          message:
            'Run the active Pine buffer through AXIS IDE and update the chart. May call the configured engine endpoint.',
        },
      };
    case 'axis_compare_engines':
      return {
        invocationMessage: 'Compare Pine across two AXIS engines',
        confirmation: {
          title: 'AXIS: Compare Engines',
          message:
            'Run the active Pine buffer on two engines with the same bars, paint divergence markers on the chart, and return a scrubbed summary. May call the hosted endpoint and/or start local/Pyodide.',
        },
      };
    case 'axis_stop_run':
      return { invocationMessage: 'Stop AXIS run' };
    case 'axis_show_run_output':
      return { invocationMessage: 'Show AXIS Run output' };
    case 'axis_open_chart':
      return { invocationMessage: 'Open AXIS chart' };
    case 'axis_pick_data': {
      const src = normalizePickDataSource(
        typeof body.source === 'string' ? body.source : undefined,
      );
      const interactive = pickDataIsInteractive(body as PickDataToolInput);
      if (typeof body.barsPath === 'string' && body.barsPath.trim()) {
        const classified = classifyLmCsvBarsPath(body.barsPath, opts?.barsRoots ?? []);
        if (classified.ok && classified.needsConfirm) {
          return {
            invocationMessage: 'AXIS set CSV barsPath (outside workspace)',
            confirmation: {
              title: 'AXIS: CSV bars path',
              message: `Load OHLCV from \`${classified.stored}\`, which is outside the workspace. AXIS will read that file on the next chart/run.`,
            },
          };
        }
      }
      if (interactive) {
        return {
          invocationMessage: 'AXIS Pick Data (interactive)',
          confirmation: {
            title: 'AXIS: Pick Data',
            message: 'Open the Pick Data UI to choose symbol, timeframe, and bars source.',
          },
        };
      }
      if (src === 'coinbase' || src === 'bybit') {
        const venueName = src === 'coinbase' ? 'Coinbase' : 'Bybit';
        return {
          invocationMessage: `AXIS set data source=${src}`,
          confirmation: {
            title: 'AXIS: Set chart data',
            message: `Load public ${venueName} candles for this chart. No orders and no API key. Continues only if you confirm.`,
          },
        };
      }
      return { invocationMessage: `AXIS set data source=${src ?? 'doc'}` };
    }
    case 'axis_set_config': {
      const planned = planConfigUpdates(body as SetConfigInput);
      if (!planned.ok) {
        return {
          invocationMessage: planned.error,
          error: planned.error,
        };
      }
      const risky: string[] = [];
      for (const p of planned.patches) {
        if (p.section === 'axis.engine' && p.key === 'allowRemoteEndpoint' && p.value === true) {
          risky.push('enable allowRemoteEndpoint (application scope)');
        }
        if (p.section === 'axis.engine' && p.key === 'endpoint' && typeof p.value === 'string') {
          if (isRemoteHttpUrl(p.value)) risky.push(`engine endpoint ${p.value}`);
        }
        if (p.section === 'axis.datafeed' && p.key === 'exchange') {
          risky.push(`public candles from ${String(p.value)}`);
        }
        if (p.section === 'axis.chart' && p.key === 'useMockBars' && p.value === false) {
          risky.push('turn off Sample candles (public market data)');
        }
        if (
          p.section === 'axis.engine' &&
          p.key === 'local.allowDownload' &&
          p.value === true
        ) {
          risky.push('allow local engine download');
        }
      }
      if (risky.length > 0) {
        return {
          invocationMessage: 'Update AXIS settings',
          confirmation: {
            title: 'AXIS: Update settings',
            message: `Apply settings that may enable network or downloads:\n- ${risky.join('\n- ')}`,
          },
        };
      }
      return { invocationMessage: 'Update AXIS settings' };
    }
    case 'axis_get_status':
      return { invocationMessage: 'Read AXIS status (scrubbed)' };
    case 'axis_inspect_trade': {
      const seek = body.seek === true || typeof body.barIndex === 'number';
      if (seek) {
        return {
          invocationMessage: 'Inspect strategy trade (seek bar debug)',
          confirmation: {
            title: 'AXIS: Inspect trade',
            message:
              'Seek the axis-bar debug session to the selected trade bar and return a scrubbed Variables snapshot. Does not call the engine network.',
          },
        };
      }
      return { invocationMessage: 'Inspect last selected trade (scrubbed)' };
    }
    case 'axis_engine_control': {
      const action = String(body.action ?? 'status');
      if (action === 'start' || action === 'setup') {
        return {
          invocationMessage: `AXIS engine ${action}`,
          confirmation: {
            title: `AXIS: Engine ${action}`,
            message:
              action === 'setup'
                ? 'Install or repair the local PYNE engine (may download a wheel / runtime).'
                : 'Start the managed local PYNE engine process.',
          },
        };
      }
      return { invocationMessage: `AXIS engine ${action}` };
    }
    case 'axis_secrets_prompt': {
      const action = String(body.action ?? 'status');
      if (action === 'clear') {
        return {
          invocationMessage: 'Clear AXIS secrets',
          confirmation: {
            title: 'AXIS: Clear secrets',
            message: 'Clear stored Worker and Pro API keys from SecretStorage.',
          },
        };
      }
      if (action === 'promptPro' || action === 'promptWorker') {
        return {
          invocationMessage: 'Prompt for AXIS API key (SecretStorage)',
          confirmation: {
            title: 'AXIS: Set API key',
            message:
              'Open the SecretStorage prompt. The key is never returned to the agent — status only after save.',
          },
        };
      }
      return { invocationMessage: 'AXIS secrets status' };
    }
    case 'axis_desk': {
      const action = String(body.action ?? 'start');
      return { invocationMessage: `AXIS desk ${action}` };
    }
    case 'axis_agent_knowledge':
      return { invocationMessage: 'Read AXIS agent knowledge pack' };
    default: {
      const _exhaustive: never = name;
      return { invocationMessage: String(_exhaustive) };
    }
  }
}

/**
 * Excerpt one Docs-owned knowledge pack. Scrubs accidental secret-shaped tokens.
 * When `query` is set, prefer sections whose heading/body match (case-insensitive).
 */
export function excerptAgentKnowledge(
  markdown: string,
  opts?: { query?: string; maxChars?: number; path?: string },
): { ok: true; path: string; text: string; truncated: boolean } | { ok: false; error: string } {
  const raw = typeof markdown === 'string' ? markdown : '';
  const path = opts?.path ?? AGENT_KNOWLEDGE_REL_PATH;
  if (!raw.trim()) {
    return {
      ok: false,
      error: `Knowledge pack empty or missing at ${path} (Docs sibling owns content).`,
    };
  }
  const max = Math.max(
    500,
    Math.min(
      50_000,
      typeof opts?.maxChars === 'number' && Number.isFinite(opts.maxChars)
        ? Math.floor(opts.maxChars)
        : AGENT_KNOWLEDGE_MAX_CHARS,
    ),
  );
  const query = typeof opts?.query === 'string' ? opts.query.trim().toLowerCase() : '';
  let chosen = raw;
  if (query) {
    const parts = raw.split(/\n(?=#{1,3}\s)/);
    const matched = parts.filter((part) => part.toLowerCase().includes(query));
    if (matched.length > 0) chosen = matched.join('\n');
  }
  const scrubbed = scrubSecrets(chosen);
  const truncated = scrubbed.length > max;
  const text = truncated ? `${scrubbed.slice(0, max)}\n…` : scrubbed;
  return { ok: true, path, text, truncated };
}

/** Resolve the `pack` tool input to knowledge packs. Unknown ids error with the known list. */
export function selectAgentKnowledgePacks(
  pack?: string,
): { ok: true; packs: AgentKnowledgePack[] } | { ok: false; error: string } {
  const raw = typeof pack === 'string' ? pack.trim().toLowerCase() : '';
  if (!raw || raw === 'all') return { ok: true, packs: [...AGENT_KNOWLEDGE_PACKS] };
  const packs = AGENT_KNOWLEDGE_PACKS.filter((p) => p.id === raw);
  if (packs.length === 0) {
    const known = AGENT_KNOWLEDGE_PACKS.map((p) => p.id).join(' | ');
    return { ok: false, error: `unknown pack "${pack}" — use: all | ${known}` };
  }
  return { ok: true, packs };
}

export type AgentKnowledgeExcerpt = ReturnType<typeof excerptAgentKnowledge>;

/** One pack's read result, paired with its pack identity for merging. */
export type AgentKnowledgeEntry = {
  id: string;
  excerpt: AgentKnowledgeExcerpt;
};

export type AgentKnowledgeMerged =
  | {
      ok: true;
      pack: string;
      packs: Array<{ id: string; path: string; truncated: boolean }>;
      missing: string[];
      path: string;
      text: string;
      truncated: boolean;
    }
  | { ok: false; error: string };

/**
 * Merge per-pack excerpts into one scrubbed tool result. A missing pack is
 * listed in `missing` rather than failing the whole call; the call fails only
 * when no selected pack produced text.
 */
export function mergeAgentKnowledgeExcerpts(
  packInput?: string,
  entries?: AgentKnowledgeEntry[],
): AgentKnowledgeMerged {
  const list = Array.isArray(entries) ? entries : [];
  const label =
    typeof packInput === 'string' && packInput.trim() ? packInput.trim().toLowerCase() : 'all';
  const okEntries: Array<{ id: string; excerpt: Extract<AgentKnowledgeExcerpt, { ok: true }> }> = [];
  const missing: string[] = [];
  for (const entry of list) {
    if (entry.excerpt.ok) okEntries.push({ id: entry.id, excerpt: entry.excerpt });
    else missing.push(entry.id);
  }
  if (okEntries.length === 0) {
    const attempted = list.map((entry) => entry.id).join(', ');
    return {
      ok: false,
      error: `Knowledge packs empty or missing: ${attempted || 'none selected'} (Docs sibling owns content).`,
    };
  }
  const text = okEntries
    .map((entry) => `### knowledge pack: ${entry.id} (${entry.excerpt.path})\n${entry.excerpt.text}`)
    .join('\n\n');
  return {
    ok: true,
    pack: label,
    packs: okEntries.map((entry) => ({
      id: entry.id,
      path: entry.excerpt.path,
      truncated: entry.excerpt.truncated,
    })),
    missing,
    path: okEntries.length === 1 ? okEntries[0]!.excerpt.path : 'media/agent/*',
    text,
    truncated: okEntries.some((entry) => entry.excerpt.truncated),
  };
}

/** JSON result helper — always scrubbed text. */
export function lmToolJsonResult(payload: unknown): string {
  try {
    return scrubSecrets(JSON.stringify(payload, null, 2));
  } catch {
    return scrubSecrets(String(payload));
  }
}

/** Command ids used by LM tools (must match package.json / COMMANDS). */
export const LM_COMMAND = {
  runScript: 'axis.runScript',
  runScriptSilent: 'axis.runScriptSilent',
  compareEngines: 'axis.compareEngines',
  stopRun: 'axis.stopRun',
  showRunOutput: 'axis.showRunOutput',
  openChart: 'axis.openChart',
  pickData: 'axis.pickData',
  inspectTrade: 'axis.inspectTrade',
  setProKey: 'axis.secrets.setProKey',
  setWorkerKey: 'axis.secrets.setWorkerKey',
  clearSecrets: 'axis.secrets.clear',
  engineStart: 'axis.engine.start',
  engineStop: 'axis.engine.stop',
  engineStatus: 'axis.engine.status',
  engineSetup: 'axis.engine.setup',
  engineMenu: 'axis.engine.menu',
  start: 'axis.start',
  walkthrough: 'axis.openWalkthroughFixture',
  statusbarPopup: 'axis.statusbar.showPopup',
  statusbarToggle: 'axis.statusbar.toggle',
} as const;
