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

import {
  HOST_TO_VIEW,
  HOST_TO_VIEW_TYPES,
  KNOWN_TYPES,
  PROTOCOL_ERROR_CODES,
  PROTOCOL_VERSION,
  VIEW_TO_HOST,
  VIEW_TO_HOST_TYPES,
  WEBVIEW_VIEW_SET,
  type AxisEnvelope,
  type DecodeResult,
  type EncodeOptions,
  type HostToViewType,
  type MessageType,
  type PayloadByType,
  type ProtocolError,
  type ProtocolErrorCode,
  type ViewToHostType,
  type WebviewView,
} from './types';
import { errorMessage, isPlainObject } from '../shared/guards';

function err(code: ProtocolErrorCode, message: string): ProtocolError {
  return { code, message };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Bar indices are non-negative whole numbers. */
function isBarIndex(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** Apply-inputs bounds: mirrors the engine's tolerable payload size. */
const APPLY_INPUTS_MAX_ENTRIES = 200;
const APPLY_INPUT_ID_MAX = 200;
const APPLY_INPUT_KEY_MAX = 200;
const APPLY_INPUT_STRING_MAX = 40960;
const APPLY_INPUT_MAX_DEPTH = 8;
const APPLY_INPUT_MAX_NODES = 1000;

/**
 * JSON-safe check for a submitted `value`: null/boolean/finite number/string,
 * or arrays/plain objects of those — bounded in entry count, depth, total
 * nodes, and string length. Anything else (undefined, functions, NaN,
 * class instances) is rejected.
 */
function isJsonSafeValue(value: unknown, depth: number, budget: { nodes: number }): boolean {
  if (budget.nodes <= 0) return false;
  budget.nodes -= 1;
  if (value === null) return true;
  const t = typeof value;
  if (t === 'boolean') return true;
  if (t === 'number') return Number.isFinite(value as number);
  if (t === 'string') return (value as string).length <= APPLY_INPUT_STRING_MAX;
  if (depth >= APPLY_INPUT_MAX_DEPTH) return false;
  if (Array.isArray(value)) {
    if (value.length > APPLY_INPUTS_MAX_ENTRIES) return false;
    return value.every((item) => isJsonSafeValue(item, depth + 1, budget));
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length > APPLY_INPUTS_MAX_ENTRIES) return false;
    for (const key of keys) {
      if (key.length > APPLY_INPUT_KEY_MAX) return false;
      if (!isJsonSafeValue(value[key], depth + 1, budget)) return false;
    }
    return true;
  }
  return false;
}

const CHART_PLUGIN_KEYS = ['source', 'stream', 'engine', 'storage'] as const;

/** Timeframe tokens are short alphanumerics (e.g. `1m`, `4h`, `1d`, `1W`). */
const TIMEFRAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const TIMEFRAME_OPTIONS_MAX = 32;

function isTimeframeToken(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 32 && TIMEFRAME_PATTERN.test(value);
}

/**
 * `chart.init.timeframe`: optional, must be a short alphanumeric token.
 * `chart.init.timeframeOptions`: optional, bounded list of such tokens;
 * duplicates are dropped (order preserved) in the normalized payload.
 */
function normalizeChartInitTimeframe(
  payload: Record<string, unknown>,
): { error: ProtocolError } | { error: null; patch: Record<string, unknown> } {
  const patch: Record<string, unknown> = {};
  if ('timeframe' in payload) {
    const tf = payload.timeframe;
    if (!isTimeframeToken(tf)) {
      return {
        error: err(
          PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
          'chart.init.timeframe must be a string of at most 32 chars matching /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/',
        ),
      };
    }
    patch.timeframe = tf;
  }
  if ('timeframeOptions' in payload) {
    const raw = payload.timeframeOptions;
    if (!Array.isArray(raw)) {
      return {
        error: err(
          PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
          'chart.init.timeframeOptions must be an array of timeframe strings',
        ),
      };
    }
    if (raw.length > TIMEFRAME_OPTIONS_MAX) {
      return {
        error: err(
          PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
          `chart.init.timeframeOptions must contain at most ${TIMEFRAME_OPTIONS_MAX} entries`,
        ),
      };
    }
    const seen = new Set<string>();
    const options: string[] = [];
    for (const item of raw) {
      if (!isTimeframeToken(item)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.init.timeframeOptions entries must be strings of at most 32 chars matching /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/',
          ),
        };
      }
      if (seen.has(item)) continue;
      seen.add(item);
      options.push(item);
    }
    patch.timeframeOptions = options;
  }
  return { error: null, patch };
}

/**
 * Optional `plugins` object: plain object required when present; unknown keys
 * ignored; missing is OK. Arrays / non-objects rejected.
 */
function normalizeChartPlugins(
  raw: unknown,
  label: string,
): { error: ProtocolError } | { error: null; plugins: Record<string, string> } {
  if (!isPlainObject(raw)) {
    return {
      error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, `${label} must be an object`),
    };
  }
  const plugins: Record<string, string> = {};
  for (const key of CHART_PLUGIN_KEYS) {
    const v = raw[key];
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (trimmed) plugins[key] = trimmed;
  }
  return { error: null, plugins };
}

function requireEmptyObject(type: MessageType, payload: unknown): ProtocolError | null {
  if (!isPlainObject(payload)) {
    return err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, `${type} payload must be an object`);
  }
  if (Object.keys(payload).length !== 0) {
    return err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, `${type} payload must be an empty object`);
  }
  return null;
}

/** Every studio.* payload requires a non-empty `view` string (the studio id). */
function requireStudioView(
  type: MessageType,
  payload: Record<string, unknown>,
): ProtocolError | null {
  if (typeof payload.view !== 'string' || payload.view.length === 0) {
    return err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, `${type}.view must be a non-empty string`);
  }
  return null;
}

/**
 * Validate + normalize payload. Returns error or the (possibly normalized) payload.
 * Normalization: webview.ready defaults capabilities to [].
 */
function validatePayload(
  type: MessageType,
  payload: unknown,
): { error: ProtocolError } | { error: null; payload: unknown } {
  switch (type) {
    case HOST_TO_VIEW.ChartInit: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.init payload must be an object') };
      }
      if (typeof payload.seriesKey !== 'string') {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.init.seriesKey must be a string') };
      }
      if (!('theme' in payload) || !('cssVars' in payload) || !('panes' in payload)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.init requires theme, cssVars, seriesKey, panes',
          ),
        };
      }
      const timeframe = normalizeChartInitTimeframe(payload);
      if (timeframe.error) return { error: timeframe.error };
      let next: Record<string, unknown> =
        Object.keys(timeframe.patch).length > 0 ? { ...payload, ...timeframe.patch } : payload;
      if (payload.plugins !== undefined) {
        const plugins = normalizeChartPlugins(payload.plugins, 'chart.init.plugins');
        if (plugins.error) return { error: plugins.error };
        next = { ...next, plugins: plugins.plugins };
      }
      return { error: null, payload: next };
    }
    case HOST_TO_VIEW.ChartFull: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.full payload must be an object') };
      }
      if (!('bars' in payload) || !isFiniteNumber(payload.seq)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.full requires bars and numeric seq'),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.ChartDelta: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.delta payload must be an object') };
      }
      if (!isFiniteNumber(payload.baseIndex) || !('tail' in payload) || !isFiniteNumber(payload.seq)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.delta requires baseIndex, tail, and numeric seq',
          ),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.ChartTheme: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.theme payload must be an object') };
      }
      if (typeof payload.kind !== 'string' || payload.kind.length === 0 || !('cssVars' in payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.theme requires kind string and cssVars'),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.ChartDrawingApply: {
      if (payload === null || typeof payload !== 'object') {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.drawing.apply payload must be an object or array',
          ),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.HostRunStatus: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'host.run.status payload must be an object'),
        };
      }
      if (!isFiniteNumber(payload.epoch) || typeof payload.state !== 'string') {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'host.run.status requires numeric epoch and state string',
          ),
        };
      }
      if (payload.message !== undefined && typeof payload.message !== 'string') {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'host.run.status.message must be a string when present',
          ),
        };
      }
      if (payload.plugins !== undefined) {
        const plugins = normalizeChartPlugins(payload.plugins, 'host.run.status.plugins');
        if (plugins.error) return { error: plugins.error };
        return { error: null, payload: { ...payload, plugins: plugins.plugins } };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.HostError: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'host.error payload must be an object') };
      }
      if (typeof payload.code !== 'string' || typeof payload.message !== 'string') {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'host.error requires code and message strings'),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.ResultsSet: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'results.set payload must be an object') };
      }
      if (!('lastRun' in payload) || !('strategyReport' in payload) || !('focusId' in payload)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'results.set requires lastRun, strategyReport, focusId',
          ),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.StudioInit: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.init payload must be an object') };
      }
      const view = requireStudioView(HOST_TO_VIEW.StudioInit, payload);
      if (view) return { error: view };
      return { error: null, payload };
    }
    case HOST_TO_VIEW.StudioSet: {
      if (!isPlainObject(payload)) {
        return { error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.set payload must be an object') };
      }
      const view = requireStudioView(HOST_TO_VIEW.StudioSet, payload);
      if (view) return { error: view };
      if (!('data' in payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.set requires view and data'),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.StudioNotice: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.notice payload must be an object'),
        };
      }
      const view = requireStudioView(HOST_TO_VIEW.StudioNotice, payload);
      if (view) return { error: view };
      if (typeof payload.level !== 'string' || payload.level.length === 0) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.notice.level must be a non-empty string'),
        };
      }
      if (typeof payload.message !== 'string' || payload.message.length === 0) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.notice.message must be a non-empty string'),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.WebviewReady: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'webview.ready payload must be an object'),
        };
      }
      if (typeof payload.view !== 'string' || !WEBVIEW_VIEW_SET.has(payload.view)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'webview.ready.view must be "chart" or "results"',
          ),
        };
      }
      let capabilities: string[];
      if (payload.capabilities === undefined) {
        capabilities = [];
      } else if (
        !Array.isArray(payload.capabilities) ||
        !payload.capabilities.every((c) => typeof c === 'string')
      ) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'webview.ready.capabilities must be string[] when present',
          ),
        };
      } else {
        capabilities = payload.capabilities as string[];
      }
      return {
        error: null,
        payload: { view: payload.view as WebviewView, capabilities },
      };
    }
    case VIEW_TO_HOST.ChartViewport: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.viewport payload must be an object'),
        };
      }
      if (!isFiniteNumber(payload.from) || !isFiniteNumber(payload.to)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.viewport requires numeric from and to'),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.DrawingDelete: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'drawing.delete payload must be an object'),
        };
      }
      if (typeof payload.id !== 'string' || payload.id.trim().length === 0) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'drawing.delete.id must be a non-empty string',
          ),
        };
      }
      if (payload.id.length > 200) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'drawing.delete.id must be at most 200 characters',
          ),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.DrawingClear: {
      const empty = requireEmptyObject(VIEW_TO_HOST.DrawingClear, payload);
      if (empty) return { error: empty };
      return { error: null, payload };
    }
    case VIEW_TO_HOST.DrawingSetTool: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'drawing.setTool payload must be an object'),
        };
      }
      if (typeof payload.tool !== 'string') {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'drawing.setTool.tool must be a string'),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.DrawingCommit: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'drawing.commit payload must be an object'),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.ChartRequestReload: {
      const empty = requireEmptyObject(type, payload);
      if (empty) return { error: empty };
      return { error: null, payload };
    }
    case VIEW_TO_HOST.ChartApplyInputs: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.applyInputs payload must be an object'),
        };
      }
      if (!Array.isArray(payload.inputs)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.applyInputs.inputs must be an array of { id, value } entries',
          ),
        };
      }
      if (payload.inputs.length > APPLY_INPUTS_MAX_ENTRIES) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            `chart.applyInputs.inputs must contain at most ${APPLY_INPUTS_MAX_ENTRIES} entries`,
          ),
        };
      }
      if (payload.confirmed !== undefined && typeof payload.confirmed !== 'boolean') {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.applyInputs.confirmed must be a boolean when present',
          ),
        };
      }
      const budget = { nodes: APPLY_INPUT_MAX_NODES };
      const cleaned: Array<{ id: string; value: unknown }> = [];
      for (const entry of payload.inputs) {
        if (!isPlainObject(entry)) {
          return {
            error: err(
              PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
              'chart.applyInputs.inputs entries must be plain objects',
            ),
          };
        }
        if (
          typeof entry.id !== 'string' ||
          entry.id.trim().length === 0 ||
          entry.id.length > APPLY_INPUT_ID_MAX
        ) {
          return {
            error: err(
              PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
              `chart.applyInputs.inputs id must be a non-empty string of at most ${APPLY_INPUT_ID_MAX} characters`,
            ),
          };
        }
        if (!Object.hasOwn(entry, 'value')) {
          return {
            error: err(
              PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
              'chart.applyInputs.inputs entries must carry a value',
            ),
          };
        }
        if (!isJsonSafeValue(entry.value, 0, budget)) {
          return {
            error: err(
              PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
              'chart.applyInputs.inputs value must be JSON-safe (string/number/boolean/null/plain object/array) and bounded',
            ),
          };
        }
        cleaned.push({ id: entry.id, value: entry.value });
      }
      return {
        error: null,
        payload: {
          inputs: cleaned,
          ...(typeof payload.confirmed === 'boolean' ? { confirmed: payload.confirmed } : {}),
        },
      };
    }
    case VIEW_TO_HOST.ResultsFocus: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'results.focus payload must be an object'),
        };
      }
      if (typeof payload.runId !== 'string') {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'results.focus.runId must be a string'),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.ResultsReady: {
      const empty = requireEmptyObject(type, payload);
      if (empty) return { error: empty };
      return { error: null, payload };
    }
    case VIEW_TO_HOST.StudioReady: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.ready payload must be an object'),
        };
      }
      const view = requireStudioView(VIEW_TO_HOST.StudioReady, payload);
      if (view) return { error: view };
      if (payload.capabilities !== undefined) {
        if (
          !Array.isArray(payload.capabilities) ||
          !payload.capabilities.every((c) => typeof c === 'string')
        ) {
          return {
            error: err(
              PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
              'studio.ready.capabilities must be string[] when present',
            ),
          };
        }
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.StudioAction: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'studio.action payload must be an object'),
        };
      }
      const view = requireStudioView(VIEW_TO_HOST.StudioAction, payload);
      if (view) return { error: view };
      if (typeof payload.action !== 'string' || payload.action.length === 0) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'studio.action.action must be a non-empty string',
          ),
        };
      }
      if (payload.args !== undefined && !isPlainObject(payload.args)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'studio.action.args must be an object when present',
          ),
        };
      }
      return { error: null, payload };
    }
    case HOST_TO_VIEW.ChartDebugCursor: {
      if (!isPlainObject(payload)) {
        return {
          error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'chart.debugCursor payload must be an object'),
        };
      }
      if (!isBarIndex(payload.barIndex)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.debugCursor.barIndex must be a non-negative integer',
          ),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.ChartBarBreakpoint: {
      if (!isPlainObject(payload)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.barBreakpoint payload must be an object',
          ),
        };
      }
      if (!isBarIndex(payload.barIndex)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.barBreakpoint.barIndex must be a non-negative integer',
          ),
        };
      }
      return { error: null, payload };
    }
    case VIEW_TO_HOST.ChartSelectTrade: {
      if (!isPlainObject(payload)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.selectTrade payload must be an object',
          ),
        };
      }
      if (!isBarIndex(payload.barIndex)) {
        return {
          error: err(
            PROTOCOL_ERROR_CODES.BAD_PAYLOAD,
            'chart.selectTrade.barIndex must be a non-negative integer',
          ),
        };
      }
      return { error: null, payload };
    }
    default: {
      const _exhaustive: never = type;
      return {
        error: err(
          PROTOCOL_ERROR_CODES.BAD_TYPE,
          `unhandled message type: ${String(_exhaustive)}`,
        ),
      };
    }
  }
}

/**
 * Build a versioned envelope. Throws on unknown type or invalid payload
 * (trusted call sites). Use {@link decode} for untrusted wire input.
 */
export function encode<T extends MessageType>(
  type: T,
  payload: PayloadByType[T],
  opts?: EncodeOptions,
): AxisEnvelope<PayloadByType[T]> {
  if (!KNOWN_TYPES.has(type)) {
    throw new Error(`encode: unknown message type: ${String(type)}`);
  }
  if (opts?.ts !== undefined && !isFiniteNumber(opts.ts)) {
    throw new Error('encode: opts.ts must be a finite number');
  }
  if (opts?.id !== undefined && (typeof opts.id !== 'string' || opts.id.length === 0)) {
    throw new Error('encode: opts.id must be a non-empty string when present');
  }
  const checked = validatePayload(type, payload);
  if (checked.error) {
    throw new Error(`encode: ${checked.error.message}`);
  }
  const envelope: AxisEnvelope<PayloadByType[T]> = {
    v: PROTOCOL_VERSION,
    type,
    payload: checked.payload as PayloadByType[T],
    ts: opts?.ts ?? Date.now(),
  };
  if (opts?.id !== undefined) {
    envelope.id = opts.id;
  }
  return envelope;
}

function decodeInner(raw: unknown): DecodeResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.BAD_ENVELOPE, 'envelope must be a non-null object'),
    };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      error: err(
        PROTOCOL_ERROR_CODES.BAD_VERSION,
        `unsupported protocol version: ${String(obj.v)}`,
      ),
    };
  }
  if (typeof obj.type !== 'string' || obj.type.length === 0) {
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.BAD_TYPE, 'type must be a non-empty string'),
    };
  }
  if (!KNOWN_TYPES.has(obj.type)) {
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.UNKNOWN_TYPE, `unknown message type: ${obj.type}`),
    };
  }
  if (!isFiniteNumber(obj.ts)) {
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.BAD_TS, 'ts must be a finite number'),
    };
  }
  if (obj.id !== undefined) {
    if (typeof obj.id !== 'string' || obj.id.length === 0) {
      return {
        ok: false,
        error: err(PROTOCOL_ERROR_CODES.BAD_ID, 'id must be a non-empty string when present'),
      };
    }
  }
  if (!('payload' in obj)) {
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.BAD_PAYLOAD, 'payload is required'),
    };
  }

  const type = obj.type as MessageType;
  const checked = validatePayload(type, obj.payload);
  if (checked.error) {
    return { ok: false, error: checked.error };
  }

  const envelope: AxisEnvelope = {
    v: PROTOCOL_VERSION,
    type,
    payload: checked.payload,
    ts: obj.ts,
  };
  if (typeof obj.id === 'string') {
    envelope.id = obj.id;
  }
  return { ok: true, envelope };
}

/** Parse untrusted input. Never throws — returns a loggable error object. */
export function decode(raw: unknown): DecodeResult {
  try {
    return decodeInner(raw);
  } catch (e) {
    const message = errorMessage(e);
    return {
      ok: false,
      error: err(PROTOCOL_ERROR_CODES.BAD_ENVELOPE, `envelope access failed: ${message}`),
    };
  }
}

export function isHostToView(type: string): type is HostToViewType {
  return HOST_TO_VIEW_TYPES.has(type);
}

export function isViewToHost(type: string): type is ViewToHostType {
  return VIEW_TO_HOST_TYPES.has(type);
}
