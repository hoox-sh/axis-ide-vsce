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
 * VS Code wiring for DAP type `axis-bar` (inline adapter, not `pyne`).
 */

import {
  DebugAdapterExecutable,
  DebugAdapterInlineImplementation,
  type DebugAdapter,
  type DebugConfiguration,
  type DebugProtocolMessage,
  type ExtensionContext,
  debug,
  EventEmitter,
  window,
  workspace,
} from 'vscode';
import { notifyChart } from '../run/chart-bus';
import type { Profiler } from '../run/profiler';
import { AxisBarDebugSession, AXIS_BAR_DAP_TYPE, type DapRequest } from './bar-adapter';
import { lastBarDebugLaunch } from './snapshot';

export type AxisBarDebugAdapter = 'inline' | 'executable';

/**
 * Trust-the-trade (strategy row → Variables) needs command-palette seek.
 * Inline is the default. Executable launch already accepts `bars` / `series` /
 * `program`, and `next` steps one bar. Seek and bar-breakpoint toggles are
 * in-process methods, not DAP commands — those stay on inline.
 */
const DEFAULT_ADAPTER: AxisBarDebugAdapter = 'inline';

function readDebugAdapter(): AxisBarDebugAdapter {
  try {
    const raw = workspace.getConfiguration('axis.debug').get('adapter', DEFAULT_ADAPTER);
    return raw === 'executable' ? 'executable' : 'inline';
  } catch {
    return DEFAULT_ADAPTER;
  }
}

export type AxisBarDebugHandle = {
  session: () => AxisBarDebugSession | undefined;
  start: () => Thenable<boolean>;
  stepBar: () => void;
  /** Continue to the next bar breakpoint (or the last bar). */
  continueRun: () => void;
  /** Jump to an explicit bar and stop there. */
  runToBar: (index: number) => Thenable<void>;
  toggleBarBreakpoint: (index: number) => boolean;
  /** Click-the-lying-trade: seek the live session (starts DAP if needed). */
  seekToBar: (index: number) => Thenable<void>;
  dispose: () => void;
};

class InlineAxisBarAdapter implements DebugAdapter {
  private readonly emitter = new EventEmitter<DebugProtocolMessage>();
  readonly onDidSendMessage = this.emitter.event;
  constructor(private readonly session: AxisBarDebugSession) {}
  handleMessage(message: DebugProtocolMessage): void {
    const raw = message as DapRequest;
    let payload: unknown = message;
    if (raw && raw.type === 'request' && raw.command === 'launch') {
      const last = lastBarDebugLaunch();
      const args =
        raw.arguments && typeof raw.arguments === 'object'
          ? { ...(last ?? {}), ...(raw.arguments as object) }
          : last ?? {};
      payload = { ...raw, arguments: args };
    }
    for (const out of this.session.handle(payload)) {
      this.emitter.fire(out as DebugProtocolMessage);
    }
  }
  dispose(): void {
    this.emitter.dispose();
  }
}

const BAR_DEBUG_NAME = 'AXIS: Step bars';

const NO_BARS_MESSAGE =
  'AXIS: No bars to step. Run the script, then Start. Step moves one bar. This is not a source-line debugger.';

function hasBars(): boolean {
  return (lastBarDebugLaunch()?.bars.length ?? 0) > 0;
}

function noteIfNoBars(): void {
  if (hasBars()) return;
  void window.showInformationMessage(NO_BARS_MESSAGE);
}

/** Launch arguments the executable adapter already reads (`bars`, `series`, `program`). */
function launchRequest(stopOnEntry: boolean): DebugConfiguration {
  const last = lastBarDebugLaunch();
  const config: DebugConfiguration = {
    type: AXIS_BAR_DAP_TYPE,
    name: BAR_DEBUG_NAME,
    request: 'launch',
    stopOnEntry,
  };
  if (!last) return config;
  config.bars = last.bars;
  if (last.series && Object.keys(last.series).length > 0) config.series = last.series;
  if (last.program) config.program = last.program;
  return config;
}

/** Register the `axis-bar` DAP descriptor + keep one live session for commands. */
export function registerAxisBarDebugger(
  context: ExtensionContext,
  opts?: { profiler?: Profiler },
): AxisBarDebugHandle {
  let live: AxisBarDebugSession | undefined;
  const profiler = opts?.profiler;

  function ensureLive(): AxisBarDebugSession {
    if (!live) {
      live = new AxisBarDebugSession(
        (barIndex) => {
          notifyChart({ type: 'chart.debugCursor', payload: { barIndex } });
        },
        profiler,
      );
    }
    return live;
  }

  const factory = debug.registerDebugAdapterDescriptorFactory(AXIS_BAR_DAP_TYPE, {
    createDebugAdapterDescriptor() {
      // Re-read `axis.debug.adapter` per session so a settings change applies without reload.
      if (readDebugAdapter() === 'executable') {
        const adapterPath = context.asAbsolutePath('out/debug/adapter.js');
        return new DebugAdapterExecutable(process.execPath, [adapterPath]);
      }
      return new DebugAdapterInlineImplementation(new InlineAxisBarAdapter(ensureLive()));
    },
  });
  context.subscriptions.push(factory);
  return {
    session: () => live,
    start: () => {
      noteIfNoBars();
      if (readDebugAdapter() === 'executable' && !hasBars()) return Promise.resolve(false);
      return debug.startDebugging(undefined, launchRequest(true));
    },
    stepBar: () => {
      if (readDebugAdapter() === 'executable') {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        const session = debug.activeDebugSession;
        if (session?.type === AXIS_BAR_DAP_TYPE) {
          void session.customRequest('next');
          return;
        }
        void debug.startDebugging(undefined, launchRequest(true));
        return;
      }
      const sess = ensureLive();
      if (sess.barCount <= 0) {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        // No DAP session yet, but a run snapshot exists: launch it at bar 0.
        // The next Step command advances from there instead of silently no-oping.
        void debug.startDebugging(undefined, launchRequest(true));
        return;
      }
      sess.handle({ seq: Date.now(), type: 'request', command: 'next' });
    },
    continueRun: () => {
      if (readDebugAdapter() === 'executable') {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        const session = debug.activeDebugSession;
        if (session?.type === AXIS_BAR_DAP_TYPE) {
          void session.customRequest('continue');
          return;
        }
        void debug.startDebugging(undefined, launchRequest(true));
        return;
      }
      const sess = ensureLive();
      if (sess.barCount <= 0) {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        void debug.startDebugging(undefined, launchRequest(true));
        return;
      }
      sess.handle({ seq: Date.now(), type: 'request', command: 'continue' });
    },
    runToBar: async (index: number) => {
      const target = Number.isFinite(index) ? Math.trunc(index) : 0;
      if (readDebugAdapter() === 'executable') {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        const session = debug.activeDebugSession;
        if (session?.type === AXIS_BAR_DAP_TYPE) {
          void session.customRequest('axis.runToBar', { barIndex: target });
          return;
        }
        void window.showInformationMessage('AXIS: Start Bar Debug first to run to a bar.');
        return;
      }
      const sess = ensureLive();
      if (sess.barCount <= 0) {
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        await debug.startDebugging(undefined, launchRequest(false));
      }
      sess.seekToBar(target, 'goto');
    },
    toggleBarBreakpoint: (index: number) => {
      if (readDebugAdapter() === 'executable') {
        void window.showInformationMessage(
          'AXIS: Bar breakpoints require inline adapter mode. Set axis.debug.adapter to inline.',
        );
        return false;
      }
      return ensureLive().toggleBarBreakpoint(index);
    },
    seekToBar: async (index: number) => {
      if (readDebugAdapter() === 'executable') {
        notifyChart({ type: 'chart.debugCursor', payload: { barIndex: Math.trunc(index) } });
        if (!hasBars()) {
          noteIfNoBars();
          return;
        }
        void window.showInformationMessage(
          'AXIS: Chart cursor updated. For Variables + seek, set axis.debug.adapter to inline (Trust-the-trade default).',
        );
        return;
      }
      const sess = ensureLive();
      if (sess.barCount <= 0) {
        noteIfNoBars();
        await debug.startDebugging(undefined, launchRequest(false));
      }
      sess.seekToBar(index, 'trade');
    },
    dispose: () => {
      factory.dispose();
      live = undefined;
    },
  };
}
