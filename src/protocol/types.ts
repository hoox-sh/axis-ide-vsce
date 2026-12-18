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

/** Schema version for every axis.webview.v1 envelope. */
export const PROTOCOL_VERSION = 1 as const;

/** Loggable decode/encode error codes (single source for tests + codec). */
export const PROTOCOL_ERROR_CODES = {
  BAD_ENVELOPE: 'BAD_ENVELOPE',
  BAD_VERSION: 'BAD_VERSION',
  BAD_TYPE: 'BAD_TYPE',
  UNKNOWN_TYPE: 'UNKNOWN_TYPE',
  BAD_TS: 'BAD_TS',
  BAD_ID: 'BAD_ID',
  BAD_PAYLOAD: 'BAD_PAYLOAD',
} as const;

export type ProtocolErrorCode =
  (typeof PROTOCOL_ERROR_CODES)[keyof typeof PROTOCOL_ERROR_CODES];

/** Wire envelope shared by host ↔ webview. */
export interface AxisEnvelope<T = unknown> {
  v: typeof PROTOCOL_VERSION;
  type: MessageType;
  payload: T;
  ts: number;
  id?: string;
}

/** Host → view message types. */
export const HOST_TO_VIEW = {
  ChartInit: 'chart.init',
  ChartFull: 'chart.full',
  ChartDelta: 'chart.delta',
  ChartTheme: 'chart.theme',
  ChartDrawingApply: 'chart.drawing.apply',
  HostRunStatus: 'host.run.status',
  HostError: 'host.error',
  ResultsSet: 'results.set',
  StudioInit: 'studio.init',
  StudioSet: 'studio.set',
  StudioNotice: 'studio.notice',
  ChartDebugCursor: 'chart.debugCursor',
} as const;

/** View → host message types. */
export const VIEW_TO_HOST = {
  WebviewReady: 'webview.ready',
  ChartViewport: 'chart.viewport',
  DrawingSetTool: 'drawing.setTool',
  DrawingCommit: 'drawing.commit',
  DrawingDelete: 'drawing.delete',
  DrawingClear: 'drawing.clear',
  ChartRequestReload: 'chart.requestReload',
  ChartApplyInputs: 'chart.applyInputs',
  ChartBarBreakpoint: 'chart.barBreakpoint',
  ChartSelectTrade: 'chart.selectTrade',
  ResultsFocus: 'results.focus',
  ResultsReady: 'results.ready',
  StudioReady: 'studio.ready',
  StudioAction: 'studio.action',
} as const;

export type HostToViewType = (typeof HOST_TO_VIEW)[keyof typeof HOST_TO_VIEW];
export type ViewToHostType = (typeof VIEW_TO_HOST)[keyof typeof VIEW_TO_HOST];
export type MessageType = HostToViewType | ViewToHostType;

/** Design §6 handshake views. */
export const WEBVIEW_VIEWS = ['chart', 'results'] as const;
export type WebviewView = (typeof WEBVIEW_VIEWS)[number];
export const WEBVIEW_VIEW_SET: ReadonlySet<string> = new Set(WEBVIEW_VIEWS);

/** All known types (single source — tests import this, do not re-list strings). */
export const ALL_MESSAGE_TYPES: readonly MessageType[] = [
  ...Object.values(HOST_TO_VIEW),
  ...Object.values(VIEW_TO_HOST),
];

/**
 * Frozen golden list — design §6 plus the additive `studio.*` namespace
 * (tests assert equality with ALL_MESSAGE_TYPES).
 */
export const SECTION_6_MESSAGE_TYPES: readonly MessageType[] = [
  HOST_TO_VIEW.ChartInit,
  HOST_TO_VIEW.ChartFull,
  HOST_TO_VIEW.ChartDelta,
  HOST_TO_VIEW.ChartTheme,
  HOST_TO_VIEW.ChartDrawingApply,
  HOST_TO_VIEW.HostRunStatus,
  HOST_TO_VIEW.HostError,
  VIEW_TO_HOST.WebviewReady,
  VIEW_TO_HOST.ChartViewport,
  VIEW_TO_HOST.DrawingSetTool,
  VIEW_TO_HOST.DrawingCommit,
  VIEW_TO_HOST.DrawingDelete,
  VIEW_TO_HOST.DrawingClear,
  VIEW_TO_HOST.ChartRequestReload,
  VIEW_TO_HOST.ChartApplyInputs,
  HOST_TO_VIEW.ResultsSet,
  VIEW_TO_HOST.ResultsFocus,
  VIEW_TO_HOST.ResultsReady,
  HOST_TO_VIEW.StudioInit,
  HOST_TO_VIEW.StudioSet,
  HOST_TO_VIEW.StudioNotice,
  VIEW_TO_HOST.StudioReady,
  VIEW_TO_HOST.StudioAction,
  HOST_TO_VIEW.ChartDebugCursor,
  VIEW_TO_HOST.ChartBarBreakpoint,
  VIEW_TO_HOST.ChartSelectTrade,
];

export const HOST_TO_VIEW_TYPES: ReadonlySet<string> = new Set(Object.values(HOST_TO_VIEW));
export const VIEW_TO_HOST_TYPES: ReadonlySet<string> = new Set(Object.values(VIEW_TO_HOST));
export const KNOWN_TYPES: ReadonlySet<string> = new Set(ALL_MESSAGE_TYPES);

/** Active plugin ids on the chart HUD (source/stream/engine/storage). Additive. */
export interface ChartPluginsPayload {
  source?: string;
  stream?: string;
  engine?: string;
  storage?: string;
}

export interface ChartInitPayload {
  theme: unknown;
  cssVars: unknown;
  seriesKey: string;
  panes: unknown;
  /** User drawings from `*.axis.json` (MVP trendlines); optional on the wire. */
  drawings?: unknown;
  /** Active plugins; omitted is backward compatible. */
  plugins?: ChartPluginsPayload;
  /** Persisted `scripts[].inputs` (title → value); optional. */
  inputs?: unknown;
  /**
   * Chart timeframe (`doc.interval`, e.g. `1m`, `1h`, `1d`). Lets
   * `input.timeframe` render a dropdown anchored to the chart's own
   * timeframe. Additive; older peers ignore it.
   */
  timeframe?: string;
  /**
   * Suggested `input.timeframe` dropdown values, chart timeframe first,
   * then the product's standard list. The webview must not invent its own
   * list when this is absent. Additive; older peers ignore it.
   */
  timeframeOptions?: string[];
}

/** Normalized engine `log.*` line for the Logs tab. */
export interface RunLogLine {
  level: 'info' | 'warn' | 'error';
  message: string;
  /** 0-based bar index, when the engine reports one. */
  bar?: number;
  /** Epoch ms of the bar, when the engine reports one. */
  time?: number;
}

export interface ChartFullPayload {
  bars: unknown;
  plots?: unknown;
  /** Named engine series (same overlay path as plots). */
  series?: unknown;
  drawings?: unknown;
  seq: number;
  /** Engine `plot_meta` (kind/style/color per plot title). */
  plotMeta?: unknown;
  /** Engine `inputs` declarations or title→value map. */
  inputs?: unknown;
  alerts?: unknown;
  times?: unknown;
  window?: unknown;
  strategy?: unknown;
  scriptType?: unknown;
  /**
   * Engine `overlay` when the run sent a boolean.
   * Omitted when the engine did not send it (`overlay=true` stays on price
   * unless the study name is an oscillator).
   */
  overlay?: boolean;
  /** Engine `script_name` when the run sent one. One study per `chart.full`. */
  scriptName?: string;
  /** Static lookahead grep (P8). Never claimed as dynamic taint. */
  lookahead?: unknown;
  /**
   * Engine `log.*` output for the run, normalized to `{ level, message, bar?, time? }`.
   * Present (possibly `[]`) when the engine reported logs; omitted otherwise.
   * Empty array clears stale webview state on runs with no log output.
   */
  logs?: RunLogLine[];
}

export interface ChartDeltaPayload {
  baseIndex: number;
  tail: unknown;
  plots?: unknown;
  seq: number;
}

export interface ChartThemePayload {
  kind: string;
  cssVars: unknown;
}

/** Script drawings batch — plain object or array on the wire. */
export type ChartDrawingApplyPayload = Record<string, unknown> | readonly unknown[];

export interface HostRunStatusPayload {
  epoch: number;
  state: string;
  message?: string;
  /** Live HUD plugin chips; extra fields besides this stay allowed. */
  plugins?: ChartPluginsPayload;
}

export interface HostErrorPayload {
  code: string;
  message: string;
}

export interface WebviewReadyPayload {
  view: WebviewView;
  /** Omitted on encode/decode input → normalized to `[]`. */
  capabilities?: string[];
}

export interface ChartViewportPayload {
  from: number;
  to: number;
  logical?: unknown;
}

export interface DrawingSetToolPayload {
  tool: string;
}

/** User drawing commit — plain object only (arrays rejected at encode/decode). */
export type DrawingCommitPayload = Record<string, unknown>;

/** Remove one persisted user drawing by id. */
export interface DrawingDeletePayload {
  id: string;
}

/** Remove every persisted user drawing on the chart. */
export type DrawingClearPayload = Record<string, never>;

export type ChartRequestReloadPayload = Record<string, never>;

/**
 * Persist + re-run input overrides from the chart webview editor.
 * `inputs` is a list of declaration-id → value entries. The host resolves
 * ids against the current script declarations, validates each value, and
 * translates to the engine's title→value map at the boundary.
 */
export interface ChartApplyInputsPayload {
  inputs: Array<{ id: string; value: unknown }>;
  /** True only after the webview showed and accepted the confirm-inputs step. */
  confirmed?: boolean;
}

export interface ResultsSetPayload {
  lastRun: unknown;
  strategyReport: unknown;
  focusId: unknown;
}

export interface ResultsFocusPayload {
  runId: string;
}

export type ResultsReadyPayload = Record<string, never>;

/**
 * Generic studio namespace payloads — one shape family for every studio
 * beyond the chart/results specialists. `view` is the studio id (free-form
 * non-empty string), not a `WebviewView`.
 */

export interface StudioInitPayload {
  view: string;
  /** Initial studio state; any JSON value, optional on the wire. */
  data?: unknown;
}

export interface StudioSetPayload {
  view: string;
  /** New studio state; any JSON value, required. */
  data: unknown;
}

export interface StudioNoticePayload {
  view: string;
  /** Notice level, e.g. "info" | "warn" | "error" (non-empty string). */
  level: string;
  message: string;
}

export interface StudioReadyPayload {
  view: string;
  /** Capability names; optional and left untouched (no defaulting). */
  capabilities?: string[];
}

export interface StudioActionPayload {
  view: string;
  /** Studio-defined action name, e.g. "copy" | "reveal" | "refresh". */
  action: string;
  /** Optional plain-object action arguments (arrays rejected). */
  args?: Record<string, unknown>;
}

/** Host → chart: bar debugger cursor (overlay, not a studio). */
export interface ChartDebugCursorPayload {
  barIndex: number;
}

/** Chart click → host: toggle a bar-index breakpoint. */
export interface ChartBarBreakpointPayload {
  barIndex: number;
}

/** Strategy table row → host: seek DAP + debug cursor to that bar. */
export interface ChartSelectTradePayload {
  barIndex: number;
}

/** Payload map keyed by message-type constants (no duplicated wire strings). */
export type PayloadByType = {
  [HOST_TO_VIEW.ChartInit]: ChartInitPayload;
  [HOST_TO_VIEW.ChartFull]: ChartFullPayload;
  [HOST_TO_VIEW.ChartDelta]: ChartDeltaPayload;
  [HOST_TO_VIEW.ChartTheme]: ChartThemePayload;
  [HOST_TO_VIEW.ChartDrawingApply]: ChartDrawingApplyPayload;
  [HOST_TO_VIEW.HostRunStatus]: HostRunStatusPayload;
  [HOST_TO_VIEW.HostError]: HostErrorPayload;
  [HOST_TO_VIEW.ResultsSet]: ResultsSetPayload;
  [VIEW_TO_HOST.WebviewReady]: WebviewReadyPayload;
  [VIEW_TO_HOST.ChartViewport]: ChartViewportPayload;
  [VIEW_TO_HOST.DrawingSetTool]: DrawingSetToolPayload;
  [VIEW_TO_HOST.DrawingCommit]: DrawingCommitPayload;
  [VIEW_TO_HOST.DrawingDelete]: DrawingDeletePayload;
  [VIEW_TO_HOST.DrawingClear]: DrawingClearPayload;
  [VIEW_TO_HOST.ChartRequestReload]: ChartRequestReloadPayload;
  [VIEW_TO_HOST.ChartApplyInputs]: ChartApplyInputsPayload;
  [VIEW_TO_HOST.ResultsFocus]: ResultsFocusPayload;
  [VIEW_TO_HOST.ResultsReady]: ResultsReadyPayload;
  [HOST_TO_VIEW.StudioInit]: StudioInitPayload;
  [HOST_TO_VIEW.StudioSet]: StudioSetPayload;
  [HOST_TO_VIEW.StudioNotice]: StudioNoticePayload;
  [VIEW_TO_HOST.StudioReady]: StudioReadyPayload;
  [VIEW_TO_HOST.StudioAction]: StudioActionPayload;
  [HOST_TO_VIEW.ChartDebugCursor]: ChartDebugCursorPayload;
  [VIEW_TO_HOST.ChartBarBreakpoint]: ChartBarBreakpointPayload;
  [VIEW_TO_HOST.ChartSelectTrade]: ChartSelectTradePayload;
};

export interface ProtocolError {
  code: ProtocolErrorCode;
  message: string;
}

export type DecodeOk = { ok: true; envelope: AxisEnvelope };
export type DecodeErr = { ok: false; error: ProtocolError };
export type DecodeResult = DecodeOk | DecodeErr;

export interface EncodeOptions {
  id?: string;
  ts?: number;
}
