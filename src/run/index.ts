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
 * Run orchestration barrel.
 * Re-exports the run surface: chart bus, engine endpoint checks, the Py/HTTP
 * engine client, the local engine, the run orchestrator, engine-result comparison,
 * run context, run envelopes, Pyodide boot/calculator/runtime-bridge, Pine input
 * declarations, secret scrubbing, local-engine provisioning, and runtime download.
 * Most functions return `{ ok, ... } | { ok: false, error }` result unions.
 */

export {
  getLastChartFull,
  listLastChartFulls,
  notifyChart,
  resetChartBusForTests,
  subscribeChartNotify,
  type ChartDeltaNotify,
  type ChartFullNotify,
  type ChartNotifyHandler,
  type ChartNotifyMessage,
} from './chart-bus';
export {
  BAD_ENDPOINT_SCHEME,
  REMOTE_ENDPOINT_DENIED,
  checkEngineEndpoint,
  checkHttpBaseUrl,
  type EndpointCheck,
  type HttpBaseUrlOptions,
} from './endpoint';
export {
  DEFAULT_ENGINE_ENDPOINT,
  MISSING_API_KEY_ERROR,
  MISSING_ENDPOINT_ERROR,
  barsForPine,
  mapEngineResponse,
  mapToWorkerTimeframe,
  postEngineRun,
  type EngineCompileDiagnostic,
  type EngineHttpRequest,
  type EngineRunResult,
  type FetchLike,
  type RunMode,
} from './engine-http';
export {
  LOCAL_ENGINE_DISABLED_ERROR,
  PYODIDE_DISABLED_ERROR,
  UNSUPPORTED_ENGINE_ERROR,
  RunOrchestrator,
  type LocalRunRequest,
  type RunDeps,
  type RunDiagnostic,
  type RunDiagnostics,
  type RunOutcome,
  type RunOutput,
  type RunRequest,
  type RunSecrets,
} from './orchestrator';
export {
  COMPARE_ABS_EPS,
  COMPARE_NO_PAIR_ERROR,
  COMPARE_POINT_CAP,
  COMPARE_REL_EPS,
  diffEngineResults,
  extractSeriesColumns,
  pickComparePair,
  pickPaintResult,
  pyodideCompareRunRequest,
  summarizeCompareReport,
  toChartDivergence,
  withDivergence,
  type ChartDivergencePayload,
  type CompareEngineId,
  type ComparePair,
  type ComparePairInput,
  type CompareReport,
  type DiffOptions,
  type DivergenceKind,
  type DivergencePoint,
} from './compare-engines';
export {
  barWindowFromVisibleRange,
  lastChartViewport,
  recordChartViewport,
  resetChartViewportForTests,
  resolveRunContext,
  runWindowFields,
  type ResolvedRunContext,
  type ResolveRunContextResult,
  type RunContextSettings,
} from './run-context';
export {
  attachRunEnvelope,
  chartFullFromRunResult,
  withLookahead,
  extractStrategy,
  strategyTradesCsv,
  type RunEnvelopeFields,
  type RunWindow,
  type StrategyReport,
  type StrategyTrade,
} from './run-envelope';
export {
  loadPyodideRuntime,
  type PyodideBootOptions,
  type PyodideLoadDeps,
} from './pyodide-cdn-loader';
export {
  createPyodideCalculator,
  type PyodideCalculator,
  type PyodideInstallFn,
  type PyodideLoadFn,
  type PyodideRuntime,
  type PyodideRunRequest,
} from './pyodide-calculator';
export { declarePineInputs, type PineInputDecl } from './pine-inputs';
export {
  callPyodideRunScript,
  installPynescriptRuntime,
  PYODIDE_RUNTIME_SMOKE,
} from './pyodide-runtime-bridge';
export {
  PYODIDE_WHEEL_SETTING,
  pyodideWheelMissingReason,
  resolvePyodideAssets,
} from './pyodide-wheel';
export { scrubSecrets } from './scrub';
export {
  LOCAL_ENGINE_DEFAULT_COMMAND,
  LOCAL_ENGINE_HEALTH_PATH,
  LOCAL_ENGINE_HOST,
  LOCAL_ENGINE_POLL_INTERVAL_MS,
  LOCAL_ENGINE_READY_TIMEOUT_MS,
  LocalEngine,
  type LocalEngineOptions,
  type LocalEngineProcess,
  type LocalEngineSpawnFn,
  type LocalEngineSpawnOptions,
  type LocalEngineStatus,
} from './local-engine';
export {
  ENGINE_WHEEL_PARTS,
  VENDORED_ENGINE_WHEEL,
  resolveLocalEnginePackage,
  type EnginePackageResult,
  type EnginePackageSource,
  type ResolveEnginePackageOptions,
} from './engine-package';
export {
  PYTHON_STANDALONE_RELEASE,
  PYTHON_STANDALONE_VERSION,
  RUNTIME_ASSETS,
  ensureStandalonePython,
  resolveRuntimeTarget,
  type RuntimeArch,
  type RuntimeAsset,
  type RuntimeDownloadDeps,
  type RuntimeDownloadResult,
  type RuntimeDownloadStep,
  type RuntimePlatform,
  type RuntimeTarget,
} from './runtime-download';
export {
  LOCAL_ENGINE_PACKAGE,
  LOCAL_ENGINE_VENV_DIR,
  provisionLocalEngine,
  venvConsoleScript,
  venvPip,
  type ProvisionCommandResult,
  type ProvisionOptions,
  type ProvisionResult,
  type ProvisionRun,
  type ProvisionStep,
} from './provision';
