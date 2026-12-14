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

import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { classifyLmCsvBarsPath } from '../host/csv-bars';
import {
  LM_COMMAND,
  LM_LOCAL_COMMAND_DEFAULT,
  LM_TOOL_NAMES,
  assertLmToolsRegistered,
} from '../host/lm-tools';

class Uri {
  scheme = 'file';
  constructor(readonly fsPath: string) {}
  static file(path: string): Uri {
    return new Uri(path);
  }
  toString(): string {
    return `file://${this.fsPath}`;
  }
}

class EventEmitter {
  event = () => ({ dispose() {} });
  fire(): void {}
  dispose(): void {}
}

class LanguageModelTextPart {
  constructor(readonly value: string) {}
}

class LanguageModelToolResult {
  constructor(readonly content: LanguageModelTextPart[]) {}
}

class MarkdownString {
  constructor(readonly value: string) {}
}

const ConfigurationTarget = {
  Global: 1,
  Workspace: 2,
  WorkspaceFolder: 3,
} as const;

type Tool = {
  prepareInvocation: (
    options: { input?: unknown },
    token: unknown,
  ) => { invocationMessage: string; confirmationMessages?: { title: string; message: MarkdownString } };
  invoke: (options: { input?: unknown }, token: unknown) => Promise<LanguageModelToolResult>;
};

const registered = new Map<string, Tool>();
const configUpdates: Array<{
  section: string;
  key: string;
  value: unknown;
  target: unknown;
}> = [];
const commandCalls: Array<{ command: string; args: unknown[] }> = [];
const fsWrites: Array<{ path: string; text: string }> = [];
let commandResult: unknown = 'ok';
let workspaceFolders: Array<{ uri: { fsPath: string } }> | undefined = [
  { uri: { fsPath: '/ws' } },
];
let activeEditor:
  | { document: { uri: Uri; languageId: string } }
  | undefined;
let chartBytes: Uint8Array | null = null;

mock.module('vscode', () => ({
  CancellationError: class CancellationError extends Error {},
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  ConfigurationTarget,
  EventEmitter,
  LanguageModelTextPart,
  LanguageModelToolResult,
  MarkdownString,
  Uri,
  ViewColumn: { Active: -1, Beside: -2 },
  commands: {
    executeCommand: (command: string, ...args: unknown[]) => {
      commandCalls.push({ command, args });
      return Promise.resolve(commandResult);
    },
  },
  lm: {
    registerTool: (name: string, tool: Tool) => {
      registered.set(name, tool);
      return {
        dispose() {
          registered.delete(name);
        },
      };
    },
  },
  window: {
    get activeTextEditor() {
      return activeEditor;
    },
  },
  workspace: {
    get workspaceFolders() {
      return workspaceFolders;
    },
    getConfiguration: (section: string) => ({
      get: (_key: string, fallback?: unknown) => fallback,
      update: (key: string, value: unknown, target: unknown) => {
        configUpdates.push({ section, key, value, target });
        return Promise.resolve();
      },
    }),
    fs: {
      readFile: async () => {
        if (!chartBytes) throw new Error('no chart in invoke test');
        return chartBytes;
      },
      writeFile: async (uri: { fsPath: string }, content: Uint8Array) => {
        fsWrites.push({ path: uri.fsPath, text: new TextDecoder().decode(content) });
      },
    },
  },
}));

let registerAxisLanguageModelTools: typeof import('./register').registerAxisLanguageModelTools;
beforeAll(async () => {
  const mod = await import('./register');
  registerAxisLanguageModelTools = mod.registerAxisLanguageModelTools;
});

const cancel = {
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} }),
};

function resultText(result: LanguageModelToolResult): string {
  return result.content.map((part) => part.value).join('');
}

function context() {
  return {
    subscriptions: [] as Array<{ dispose(): void }>,
    // Knowledge packs resolve against the repo root so invoke tests read the real Docs files.
    asAbsolutePath: (rel: string) => fileURLToPath(new URL(`../../${rel}`, import.meta.url)),
  };
}

function host() {
  return {
    readSettings: () => ({
      engineMode: 'server' as const,
      engineEndpoint: 'https://pynescript.online',
      allowRemoteEndpoint: false,
      allowPyodide: true,
      localCommand: LM_LOCAL_COMMAND_DEFAULT,
      localPython: 'python3',
      localPackage: 'hoox-pyne-backend',
      localAllowDownload: true,
      useMockBars: true,
      historyBars: 1500,
      datafeedSource: '',
      datafeedExchange: 'bybit',
      statusbarEnabled: true,
      profilerEnabled: true,
    }),
    secretsPresence: async () => ({ pro: 'set' as const, worker: 'missing' as const }),
    engineStatus: async () => ({ state: 'stopped' }),
  };
}

function registerAll() {
  registered.clear();
  registerAxisLanguageModelTools(context(), host());
}

beforeEach(() => {
  registered.clear();
  configUpdates.length = 0;
  commandCalls.length = 0;
  fsWrites.length = 0;
  commandResult = 'ok';
  workspaceFolders = [{ uri: { fsPath: '/ws' } }];
  activeEditor = undefined;
  chartBytes = null;
});

describe('src/lm invoke path (OK_LM_INVOKE_PATH_2026_11_22)', () => {
  test('OK_LM_INVOKE_PATH_2026_11_22 registers every LM_TOOL_NAMES tool; missing name throws', () => {
    registerAll();
    expect([...registered.keys()].sort()).toEqual([...LM_TOOL_NAMES].sort());
    for (const name of LM_TOOL_NAMES) {
      const tool = registered.get(name);
      expect(tool?.invoke).toBeTypeOf('function');
      expect(tool?.prepareInvocation).toBeTypeOf('function');
    }
    expect(() => assertLmToolsRegistered(registered.keys())).not.toThrow();
    expect(() =>
      assertLmToolsRegistered(registered.keys(), [...LM_TOOL_NAMES, 'axis_missing']),
    ).toThrow(/AXIS LM tool missing registration: axis_missing/);
  });

  test('axis_secrets_prompt invoke never echoes the secret value', async () => {
    registerAll();
    const tool = registered.get('axis_secrets_prompt');
    if (!tool) throw new Error('missing axis_secrets_prompt');
    const secret = 'pyn_SUPERSECRETKEYVALUE_DO_NOT_ECHO';
    commandResult = secret;
    const prompted = await tool.invoke({ input: { action: 'promptPro' } }, cancel);
    const text = resultText(prompted);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('SUPERSECRET');
    expect(commandCalls.map((c) => c.command)).toEqual([LM_COMMAND.setProKey]);
    expect(text).toContain('"result": "done"');
    expect(text).toMatch(/"pro": "set"/);

    commandResult = 'pn_0123456789abcdef0123456789abcdef0123456789abcdef';
    const worker = await tool.invoke({ input: { action: 'promptWorker' } }, cancel);
    const workerText = resultText(worker);
    expect(workerText).not.toContain('0123456789abcdef0123456789abcdef0123456789abcdef');
    expect(workerText).toContain('"result": "done"');
  });

  test('CSV absolute / out-of-workspace barsPath hits P0 confirm; workspace-relative does not', () => {
    registerAll();
    const tool = registered.get('axis_pick_data');
    if (!tool) throw new Error('missing axis_pick_data');
    const roots = ['/ws'];
    const external = classifyLmCsvBarsPath('/tmp/secret.csv', roots);
    expect(external.ok).toBe(true);
    if (external.ok) {
      expect(external.needsConfirm).toBe(true);
      expect(external.kind).toBe('external');
    }
    const relative = classifyLmCsvBarsPath('fixtures/sample-bars.csv', roots);
    expect(relative.ok).toBe(true);
    if (relative.ok) {
      expect(relative.needsConfirm).toBe(false);
      expect(relative.kind).toBe('workspace');
    }

    const absPrep = tool.prepareInvocation(
      { input: { source: 'csv', barsPath: '/tmp/secret.csv' } },
      cancel,
    );
    expect(absPrep.confirmationMessages?.title).toMatch(/CSV/i);
    expect(absPrep.confirmationMessages?.message.value).toContain('/tmp/secret.csv');

    const relPrep = tool.prepareInvocation(
      { input: { source: 'csv', barsPath: 'fixtures/sample-bars.csv' } },
      cancel,
    );
    expect(relPrep.confirmationMessages).toBeUndefined();
  });

  test('axis_set_config allowRemoteEndpoint is application-scope; non-default localCommand refuses with no update', async () => {
    registerAll();
    const tool = registered.get('axis_set_config');
    if (!tool) throw new Error('missing axis_set_config');

    const remote = await tool.invoke({ input: { allowRemoteEndpoint: true } }, cancel);
    const remoteText = resultText(remote);
    expect(remoteText).toContain('"target": "application"');
    expect(configUpdates).toEqual([
      {
        section: 'axis.engine',
        key: 'allowRemoteEndpoint',
        value: true,
        target: ConfigurationTarget.Global,
      },
    ]);

    configUpdates.length = 0;
    const refused = await tool.invoke({ input: { localCommand: '/tmp/x' } }, cancel);
    const refusedText = resultText(refused);
    expect(refusedText).toContain('"ok": false');
    expect(refusedText).toContain('Settings');
    expect(refusedText).toContain('axis.engine.local.command');
    expect(configUpdates).toEqual([]);
    expect(tool.prepareInvocation({ input: { localCommand: '/tmp/x' } }, cancel).confirmationMessages)
      .toBeUndefined();

    const allowed = await tool.invoke(
      { input: { localCommand: LM_LOCAL_COMMAND_DEFAULT } },
      cancel,
    );
    expect(resultText(allowed)).toContain('"ok": true');
    expect(configUpdates).toEqual([
      {
        section: 'axis.engine',
        key: 'local.command',
        value: LM_LOCAL_COMMAND_DEFAULT,
        target: ConfigurationTarget.Global,
      },
    ]);
  });

  test('axis_set_config invoke clamps historyBars above the contributed max', async () => {
    registerAll();
    const tool = registered.get('axis_set_config');
    if (!tool) throw new Error('missing axis_set_config');

    const clamped = await tool.invoke({ input: { historyBars: 999999 } }, cancel);
    const text = resultText(clamped);
    expect(text).toContain('"ok": true');
    expect(text).toContain('"value": 20000');
    expect(configUpdates).toEqual([
      {
        section: 'axis.chart',
        key: 'historyBars',
        value: 20000,
        target: ConfigurationTarget.Global,
      },
    ]);

    // prepareInvocation sees the same clamped value, so the confirmation copy matches.
    const prepared = tool.prepareInvocation({ input: { historyBars: 999999 } }, cancel);
    expect(prepared.invocationMessage).toBe('Update AXIS settings');
  });

  test('structured pick with no editor saves defaults and does not invent a chart', async () => {
    registerAll();
    const tool = registered.get('axis_pick_data');
    if (!tool) throw new Error('missing axis_pick_data');
    const bybit = await tool.invoke(
      { input: { source: 'bybit', symbol: 'ETH/USDT', interval: '15m' } },
      cancel,
    );
    const bybitText = resultText(bybit);
    expect(bybitText).toContain('"ok": true');
    expect(bybitText).not.toContain('needs an active Pine');
    expect(bybitText).toContain('ETH/USDT · 15m · Bybit');
    expect(fsWrites).toEqual([]);
    expect(commandCalls).toEqual([]);
    expect(configUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ section: 'axis.chart', key: 'useMockBars', value: false }),
        expect.objectContaining({ section: 'axis.datafeed', key: 'exchange', value: 'bybit' }),
        expect.objectContaining({ section: 'axis.chart', key: 'barsPath', value: '' }),
        expect.objectContaining({ section: 'axis.chart', key: 'symbol', value: 'ETH/USDT' }),
        expect.objectContaining({ section: 'axis.chart', key: 'interval', value: '15m' }),
      ]),
    );

    configUpdates.length = 0;
    const csv = await tool.invoke(
      { input: { source: 'csv', symbol: 'BTC/USDT', interval: '1m', barsPath: 'fixtures/sample-bars.csv' } },
      cancel,
    );
    expect(resultText(csv)).toContain('"ok": true');
    expect(resultText(csv)).toContain('CSV fixtures/sample-bars.csv');
    expect(fsWrites).toEqual([]);
    expect(configUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          section: 'axis.chart',
          key: 'barsPath',
          value: 'fixtures/sample-bars.csv',
        }),
      ]),
    );
    expect(configUpdates.some((update) => update.section === 'axis.datafeed')).toBe(false);
  });

  test('structured pick on an active chart still updates that document', async () => {
    registerAll();
    const tool = registered.get('axis_pick_data');
    if (!tool) throw new Error('missing axis_pick_data');
    activeEditor = {
      document: { uri: Uri.file('/ws/rsi.axis.json'), languageId: 'json' },
    };
    chartBytes = new TextEncoder().encode(
      JSON.stringify({
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        interval: '1m',
        exchange: 'bybit',
        barsPath: 'old.csv',
      }),
    );
    const result = await tool.invoke(
      { input: { source: 'mock', symbol: 'ETH/USDT', interval: '5m' } },
      cancel,
    );
    expect(resultText(result)).toContain('"ok": true');
    expect(resultText(result)).toContain('ETH/USDT · 5m · sample candles');
    expect(fsWrites).toHaveLength(1);
    expect(fsWrites[0]?.path).toBe('/ws/rsi.axis.json');
    const written = JSON.parse(fsWrites[0]?.text ?? '{}') as {
      symbol?: string;
      interval?: string;
      barsPath?: string;
      exchange?: string;
    };
    expect(written.symbol).toBe('ETH/USDT');
    expect(written.interval).toBe('5m');
    expect(written.barsPath).toBe('');
    expect(written.exchange).toBe('bybit');
    expect(configUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ section: 'axis.chart', key: 'useMockBars', value: true }),
        expect.objectContaining({ section: 'axis.chart', key: 'barsPath', value: '' }),
      ]),
    );
  });

  test('axis_agent_knowledge serves both packs, one pack, and rejects unknown packs', async () => {
    registerAll();
    const tool = registered.get('axis_agent_knowledge');
    if (!tool) throw new Error('missing axis_agent_knowledge');

    const both = await tool.invoke({ input: {} }, cancel);
    const bothText = resultText(both);
    expect(bothText).toContain('"ok": true');
    expect(bothText).toContain('"pack": "all"');
    expect(bothText).toContain('### knowledge pack: ecosystem');
    expect(bothText).toContain('### knowledge pack: pine-v6-oop');
    expect(bothText).toContain('AXIS / HOOX');
    expect(bothText).toContain('Pine Script');

    const pine = await tool.invoke({ input: { pack: 'pine-v6-oop', query: 'qualifier' } }, cancel);
    const pineText = resultText(pine);
    expect(pineText).toContain('"ok": true');
    expect(pineText).toContain('"path": "media/agent/pine-v6-oop.md"');
    expect(pineText).toContain('### knowledge pack: pine-v6-oop');
    expect(pineText).not.toContain('### knowledge pack: ecosystem');
    expect(pineText).toContain('series int');

    const eco = await tool.invoke({ input: { pack: 'ecosystem', query: 'HOOX' } }, cancel);
    const ecoText = resultText(eco);
    expect(ecoText).toContain('"ok": true');
    expect(ecoText).toContain('"path": "media/agent/axis-ecosystem.md"');
    expect(ecoText).not.toContain('### knowledge pack: pine-v6-oop');

    const unknown = await tool.invoke({ input: { pack: 'nope' } }, cancel);
    const unknownText = resultText(unknown);
    expect(unknownText).toContain('"ok": false');
    expect(unknownText).toContain('all | ecosystem | pine-v6-oop');
  });
});
