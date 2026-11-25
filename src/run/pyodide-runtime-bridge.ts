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
 * Micropip-install a trusted wheel and call ``run_script`` without interpolating
 * JSON into Python (null/true would NameError).
 */

export const PYODIDE_RUNTIME_SMOKE = 'callable(run_script)';

export type PyodideBridgeRuntime = {
  runPython: (code: string) => unknown;
  runPythonAsync?: (code: string) => Promise<unknown>;
  loadPackage?: (name: string) => Promise<unknown>;
  pyimport?: (name: string) => {
    install: (url: string, keepGoing?: boolean, deps?: boolean) => Promise<unknown>;
  };
  globals?: {
    set: (key: string, value: unknown) => void;
    delete?: (key: string) => void;
  };
};

export type InstallPynescriptOpts = {
  wheelUrl: string;
  antlrUrl?: string;
  runtimeSource: string;
};

function truthySmoke(value: unknown): boolean {
  return value === true || value === 1 || value === 'True' || value === 'true';
}

/** True after Runtime + run_script are importable. */
export function pyodideRuntimeSmokeOk(value: unknown): boolean {
  return truthySmoke(value);
}

export async function installPynescriptRuntime(
  py: PyodideBridgeRuntime,
  opts: InstallPynescriptOpts,
): Promise<void> {
  const wheel = String(opts.wheelUrl ?? '').trim();
  if (!wheel) throw new Error('Pyodide wheel URL is empty');
  const src = String(opts.runtimeSource ?? '').trim();
  if (!src || src.startsWith('<!')) {
    throw new Error('pynescript_runtime.py is empty or HTML');
  }
  if (typeof py.loadPackage !== 'function' || typeof py.pyimport !== 'function') {
    throw new Error('Pyodide runtime missing loadPackage/pyimport (cannot micropip)');
  }
  await py.loadPackage('micropip');
  const micropip = py.pyimport('micropip');
  if (typeof micropip?.install !== 'function') {
    throw new Error('micropip.install missing');
  }
  const antlr = typeof opts.antlrUrl === 'string' ? opts.antlrUrl.trim() : '';
  if (antlr) {
    await micropip.install(antlr, false, false);
  }
  await micropip.install(wheel, false, false);
  if (typeof py.runPythonAsync === 'function') {
    await py.runPythonAsync(src);
  } else {
    py.runPython(src);
  }
}

export type PyodideRunWindow = {
  /** Worker-style timeframe (`1h`, `1M`). Omitted when unset. */
  timeframe?: string;
  /** Inclusive bar index. Omitted when unset. */
  fromBar?: number;
  /** Inclusive bar index. Omitted when unset. */
  toBar?: number;
  /**
   * When aborted before the runner returns, the call rejects and does not
   * hand back a success string. A sync `runPython` cannot be cancelled
   * mid-call; pass `run` or use `runPythonAsync`.
   */
  signal?: AbortSignal;
  /** Test seam. Defaults to `runPythonAsync`, else a resolved `runPython`. */
  run?: (code: string) => Promise<unknown>;
  /**
   * Existing `run_script` libraries argument. Omitted from the Python call
   * when missing or empty, so a run with no imports stays a 3-arg call.
   */
  libraries?: ReadonlyArray<{
    namespace: string;
    name: string;
    version: number;
    source: string;
  }>;
};

function jsonLoads(name: string): string {
  return `__import__("json").loads(${name})`;
}

function finiteIndex(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.trunc(value);
}

/**
 * Invoke in-Python ``run_script`` via globals JSON (same pattern as AXIS PWA).
 * Returns the JSON string Runtime produced. Optional window fields are keyword
 * arguments (`timeframe`, `from_bar`, `to_bar`) so older 3-arg calls stay valid.
 */
export async function callPyodideRunScript(
  py: PyodideBridgeRuntime,
  script: string,
  bars: unknown,
  mode: string,
  inputs?: Record<string, unknown>,
  window?: PyodideRunWindow,
): Promise<string> {
  const keys = ['_axis_script_json', '_axis_bars_json', '_axis_mode_json'];
  const g = py.globals;
  if (!g || typeof g.set !== 'function') {
    throw new Error('Pyodide runtime missing globals.set');
  }
  if (window?.signal?.aborted) {
    throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
  g.set('_axis_script_json', JSON.stringify(script ?? ''));
  g.set('_axis_bars_json', JSON.stringify(bars ?? []));
  g.set('_axis_mode_json', JSON.stringify(mode ?? 'interpret'));
  let call =
    `run_script(${jsonLoads('_axis_script_json')}, ` +
    `${jsonLoads('_axis_bars_json')}, ` +
    `${jsonLoads('_axis_mode_json')}`;
  const libraries = window?.libraries;
  const hasLibraries = Array.isArray(libraries) && libraries.length > 0;
  // `libraries` is the 4th positional. Inputs-only calls keep `None` there
  // so a present input map does not shift onto the libraries slot.
  if (inputs !== undefined || hasLibraries) {
    if (hasLibraries) {
      g.set('_axis_libs_json', JSON.stringify(libraries));
      keys.push('_axis_libs_json');
      call += `, ${jsonLoads('_axis_libs_json')}`;
    } else {
      call += ', None';
    }
    if (inputs !== undefined) {
      g.set('_axis_inputs_json', JSON.stringify(inputs));
      keys.push('_axis_inputs_json');
      call += `, ${jsonLoads('_axis_inputs_json')}`;
    }
  }
  const kwargs: string[] = [];
  const timeframe = typeof window?.timeframe === 'string' ? window.timeframe.trim() : '';
  if (timeframe) {
    g.set('_axis_tf_json', JSON.stringify(timeframe));
    keys.push('_axis_tf_json');
    kwargs.push(`timeframe=${jsonLoads('_axis_tf_json')}`);
  }
  const fromBar = finiteIndex(window?.fromBar);
  if (fromBar !== undefined) kwargs.push(`from_bar=${fromBar}`);
  const toBar = finiteIndex(window?.toBar);
  if (toBar !== undefined) kwargs.push(`to_bar=${toBar}`);
  if (kwargs.length > 0) call += `, ${kwargs.join(', ')}`;
  call += ')';
  const exec =
    window?.run ??
    (typeof py.runPythonAsync === 'function'
      ? (code: string) => py.runPythonAsync!(code)
      : (code: string) => Promise.resolve(py.runPython(code)));
  try {
    const raw = await exec(call);
    // A sync runner has already finished; an async one can lose the race
    // with Stop. Either way a late abort is not a success string.
    if (window?.signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    return String(raw);
  } finally {
    for (const key of keys) {
      try {
        g.delete?.(key);
      } catch {
        // best-effort
      }
    }
  }
}
