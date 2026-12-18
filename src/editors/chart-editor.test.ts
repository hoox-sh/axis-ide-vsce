// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { notifyChart, resetChartBusForTests } from '../run/chart-bus';
import { clearScriptSourceCacheForTests } from '../host/script-source';
import { encode, VIEW_TO_HOST } from '../protocol';
import { resetChartViewportForTests, resolveRunContext } from '../run/run-context';

class Uri {
  scheme = 'file';
  constructor(readonly fsPath: string) {}
  static file(path: string): Uri {
    return new Uri(path);
  }
  static parse(value: string): Uri {
    return new Uri(value.replace(/^file:\/\//, ''));
  }
  static joinPath(base: Uri, ...parts: string[]): Uri {
    return new Uri([base.fsPath, ...parts].join('/'));
  }
  toString(): string {
    return `file://${this.fsPath}`;
  }
}

class EventEmitter {
  private listeners: Array<(...args: unknown[]) => void> = [];
  event = (listener: (...args: unknown[]) => void) => {
    this.listeners.push(listener);
    return { dispose: () => {} };
  };
  fire(...args: unknown[]): void {
    for (const listener of this.listeners) listener(...args);
  }
  dispose(): void {}
}

const files = new Map<string, Uint8Array>();
const writes: string[] = [];
const executedCommands: string[] = [];

const windowStub: {
  activeTextEditor?: unknown;
  activeColorTheme?: { kind: number };
  showErrorMessage?: (message: string) => void;
  showTextDocument?: (...args: unknown[]) => unknown;
  registerCustomEditorProvider?: (...args: unknown[]) => { dispose(): void };
} = {};

mock.module('vscode', () => ({
  CancellationError: class CancellationError extends Error {},
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  EventEmitter,
  Uri,
  ViewColumn: { Active: -1, Beside: -2 },
  commands: {
    executeCommand: (command: string) => {
      executedCommands.push(command);
      return Promise.resolve();
    },
  },
  window: windowStub,
  workspace: {
    fs: {
      readFile: async (uri: { fsPath: string }) => {
        const hit = files.get(uri.fsPath);
        if (!hit) throw new Error(`missing ${uri.fsPath}`);
        return hit;
      },
      writeFile: async (uri: { fsPath: string }, bytes: Uint8Array) => {
        writes.push(uri.fsPath);
        files.set(uri.fsPath, bytes);
      },
      delete: async () => {},
    },
    getConfiguration: () => ({ get: (_key: string, fallback?: unknown) => fallback }),
    workspaceFolders: [],
    textDocuments: [],
  },
}));

type ChartEditor = typeof import('./chart-editor');
let editor: ChartEditor;

beforeAll(async () => {
  editor = await import('./chart-editor');
});

const token = { isCancellationRequested: false };
const text = (value: string) => new TextEncoder().encode(value);

describe('chart editor host fixes', () => {
  test('pick keeps an open drawing and does not accept invalid JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-hb3-'));
    try {
      const path = join(dir, 'chart.axis.json');
      files.set(path, text('{"schema":"axis.chart.v1","symbol":"ETH/USDT","drawings":[]}'));
      const uri = Uri.file(path);
      const doc = await editor.AxisChartDocument.create(uri, undefined);
      doc.update({ ...doc.documentData, drawings: [{ id: 'trend' }] });
      writes.length = 0;
      const picked = editor.resolveChartDocForPick(
        uri,
        '{"schema":"axis.chart.v1","symbol":"ETH/USDT","drawings":[]}',
      );
      expect(picked.ok).toBe(true);
      if (picked.ok) expect(picked.doc.drawings).toEqual([{ id: 'trend' }]);
      const bad = editor.resolveChartDocForPick({ toString: () => 'file:///missing.axis.json' }, '{');
      expect(bad.ok).toBe(false);
      expect(writes.length).toBe(0);
      doc.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('saveAs does not retarget; provider save-as does, and the next save writes B', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-hb4-'));
    try {
      const a = join(dir, 'a.axis.json');
      const b = join(dir, 'b.axis.json');
      files.set(a, text('{"symbol":"BTC/USDT"}'));
      const doc = await editor.AxisChartDocument.create(Uri.file(a), undefined);
      writes.length = 0;
      await doc.saveAs(Uri.file(b), token);
      expect(doc.uri.fsPath).toBe(a);
      expect(writes).toEqual([b]);
      await editor.saveChartDocumentAs(doc, Uri.file(b), token);
      expect(doc.uri.fsPath).toBe(b);
      writes.length = 0;
      await doc.save(token);
      expect(writes).toEqual([b]);
      const backupPath = join(dir, 'backup.axis.json');
      await doc.backup(Uri.file(backupPath), token);
      expect(doc.uri.fsPath).toBe(b);
      expect(writes).toContain(backupPath);
      doc.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('chartScriptCandidate uses the active buffer only when it is the chart source', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-rl10-'));
    try {
      clearScriptSourceCacheForTests();
      const pineA = join(dir, 'a.pine');
      const pineB = join(dir, 'b.pine');
      const chart = join(dir, 'a.axis.json');
      writeFileSync(pineA, 'plot(1)\n');
      writeFileSync(pineB, 'plot(2)\n');
      files.set(
        chart,
        text(
          JSON.stringify({
            schema: 'axis.chart.v1',
            sourceFile: pineA,
            scripts: [{ id: 'a', uri: './a.pine' }],
          }),
        ),
      );
      const doc = await editor.AxisChartDocument.create(Uri.file(chart), undefined);
      windowStub.activeTextEditor = {
        document: {
          languageId: 'pinescript',
          uri: { scheme: 'file', fsPath: pineB },
          getText: () => 'plot(2)\n',
        },
      };
      const other = editor.chartScriptCandidate(doc);
      expect(other?.path).toBe(pineA);
      expect(other?.text).toBe('plot(1)\n');
      windowStub.activeTextEditor = {
        document: {
          languageId: 'pinescript',
          uri: { scheme: 'file', fsPath: pineA },
          getText: () => 'plot(9)\n',
        },
      };
      const same = editor.chartScriptCandidate(doc);
      expect(same).toEqual({ text: 'plot(9)\n', path: pineA });
      doc.dispose();
    } finally {
      windowStub.activeTextEditor = undefined;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a non-Pine editor clears the script name unless a chart source is open', () => {
    expect(
      editor.deskScriptLabel({
        activePath: '/tmp/readme.md',
        activeIsPine: false,
        chartOpen: false,
        chartSourcePath: '/tmp/old.pine',
      }),
    ).toBe('');
    expect(
      editor.deskScriptLabel({
        activePath: '/work/sma.pine',
        activeIsPine: true,
        chartOpen: true,
        chartSourcePath: '/work/other.pine',
      }),
    ).toBe('sma.pine');
    expect(
      editor.deskScriptLabel({
        activePath: '/tmp/readme.md',
        activeIsPine: false,
        chartOpen: true,
        chartSourcePath: '/charts/orb.pine',
      }),
    ).toBe('orb.pine');
  });

  test('chart.requestReload posts one cached chart.full', () => {
    resetChartBusForTests();
    notifyChart({
      type: 'chart.full',
      seriesKey: 'k',
      payload: { bars: [{ close: 4 }], seq: 9 },
    });
    const posts: Array<{ type: string; payload: { seq?: number; bars?: Array<{ close?: number }> } }> = [];
    editor.postChartReload(
      { postMessage: (message) => posts.push(message as (typeof posts)[number]) },
      {
        seriesKey: 'k',
        init: { seriesKey: 'k', theme: 'void', cssVars: {}, panes: [] },
        full: { bars: [], seq: 1 },
      },
      'k',
    );
    expect(posts[0]?.type).toBe('chart.init');
    const fulls = posts.filter((message) => message.type === 'chart.full');
    expect(fulls).toHaveLength(1);
    expect(fulls[0]?.payload.seq).toBe(9);
    expect(fulls[0]?.payload.bars?.[0]?.close).toBe(4);
  });

  test('axis.stopRun calls the editor stop callback and other tools do not', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-stop-'));
    const ext = mkdtempSync(join(tmpdir(), 'axis-stop-ext-'));
    try {
      mkdirSync(join(ext, 'dist', 'webview', 'chart'), { recursive: true });
      writeFileSync(join(ext, 'dist', 'webview', 'chart', 'main.js'), '');
      const path = join(dir, 'chart.axis.json');
      files.set(path, text('{"schema":"axis.chart.v1","symbol":"BTC/USDT","historyBars":8}'));
      let stops = 0;
      windowStub.activeColorTheme = { kind: 2 };
      windowStub.showErrorMessage = () => {};
      let provider: RegisteredChartEditor | undefined;
      windowStub.registerCustomEditorProvider = (_id, next) => {
        provider = next as RegisteredChartEditor;
        return { dispose() {} };
      };
      const reg = editor.registerChartEditorProvider(
        { extensionUri: Uri.file(ext) } as never,
        { onStopRun: () => { stops += 1; } },
      );
      const doc = await editor.AxisChartDocument.create(Uri.file(path), undefined);
      const sink = messageSink();
      if (!provider) throw new Error('provider was not registered');
      await provider.resolveCustomEditor(doc, sink.panel, token);
      sink.send(encode(VIEW_TO_HOST.DrawingSetTool, { tool: 'trendline' }));
      sink.send(encode(VIEW_TO_HOST.DrawingSetTool, { tool: editor.CHART_STOP_RUN_TOOL }));
      expect(stops).toBe(1);
      sink.dispose();
      reg.dispose();
      doc.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  test('external CSV history paint waits for consent and posts host.error when denied', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-csv-consent-'));
    const ext = mkdtempSync(join(tmpdir(), 'axis-csv-consent-ext-'));
    try {
      mkdirSync(join(ext, 'dist', 'webview', 'chart'), { recursive: true });
      writeFileSync(join(ext, 'dist', 'webview', 'chart', 'main.js'), '');
      const path = join(dir, 'chart.axis.json');
      files.set(
        path,
        text(
          JSON.stringify({
            schema: 'axis.chart.v1',
            symbol: 'BTC/USDT',
            barsPath: '/tmp/axis-outside-bars.csv',
          }),
        ),
      );
      windowStub.activeColorTheme = { kind: 2 };
      windowStub.showErrorMessage = () => {};
      let provider: RegisteredChartEditor | undefined;
      windowStub.registerCustomEditorProvider = (_id, next) => {
        provider = next as RegisteredChartEditor;
        return { dispose() {} };
      };
      const asked: Array<{ barsPath: string; roots: readonly string[] }> = [];
      const reg = editor.registerChartEditorProvider(
        { extensionUri: Uri.file(ext) } as never,
        {
          ensureCsvConsent: async (barsPath, roots) => {
            asked.push({ barsPath, roots });
            return false;
          },
        },
      );
      const doc = await editor.AxisChartDocument.create(Uri.file(path), undefined);
      const sink = messageSink();
      if (!provider) throw new Error('provider was not registered');
      await provider.resolveCustomEditor(doc, sink.panel, token);
      sink.send(encode(VIEW_TO_HOST.WebviewReady, { view: 'chart', capabilities: [] }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(asked[0]?.barsPath).toBe('/tmp/axis-outside-bars.csv');
      expect(asked[0]?.roots).toContain(dir);
      expect(
        sink.posts.some((message) => {
          const m = message as { type?: string; payload?: { code?: string; message?: string } };
          return (
            m.type === 'host.error' &&
            m.payload?.code === 'HISTORY_FETCH' &&
            /not approved/i.test(m.payload?.message ?? '')
          );
        }),
      ).toBe(true);
      sink.dispose();
      reg.dispose();
      doc.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  test('a viewport from chart A windows the next run of A and not chart B', async () => {
    resetChartViewportForTests();
    const dir = mkdtempSync(join(tmpdir(), 'axis-vp-'));
    const ext = mkdtempSync(join(tmpdir(), 'axis-vp-ext-'));
    try {
      mkdirSync(join(ext, 'dist', 'webview', 'chart'), { recursive: true });
      writeFileSync(join(ext, 'dist', 'webview', 'chart', 'main.js'), '');
      const chartA = {
        schema: 'axis.chart.v1',
        symbol: 'BTC/USDT',
        exchange: 'bybit',
        market: 'spot',
        interval: '1m',
        historyBars: 40,
      };
      const chartB = { ...chartA, symbol: 'ETH/USDT' };
      const pathA = join(dir, 'a.axis.json');
      const pathB = join(dir, 'b.axis.json');
      files.set(pathA, text(JSON.stringify(chartA)));
      files.set(pathB, text(JSON.stringify(chartB)));
      windowStub.activeColorTheme = { kind: 2 };
      windowStub.showErrorMessage = () => {};
      let provider: RegisteredChartEditor | undefined;
      windowStub.registerCustomEditorProvider = (_id, next) => {
        provider = next as RegisteredChartEditor;
        return { dispose() {} };
      };
      const reg = editor.registerChartEditorProvider({ extensionUri: Uri.file(ext) } as never);
      const docA = await editor.AxisChartDocument.create(Uri.file(pathA), undefined);
      const docB = await editor.AxisChartDocument.create(Uri.file(pathB), undefined);
      const sinkA = messageSink();
      const sinkB = messageSink();
      if (!provider) throw new Error('provider was not registered');
      await provider.resolveCustomEditor(docA, sinkA.panel, token);
      await provider.resolveCustomEditor(docB, sinkB.panel, token);
      sinkA.send(encode(VIEW_TO_HOST.ChartViewport, { from: 10.2, to: 20.8 }));
      const runA = await resolveRunContext(JSON.stringify(chartA));
      const runB = await resolveRunContext(JSON.stringify(chartB));
      expect(runA.ok).toBe(true);
      expect(runB.ok).toBe(true);
      if (!runA.ok || !runB.ok) return;
      expect(runA.ctx.seriesKey).not.toBe(runB.ctx.seriesKey);
      expect(runA.ctx.fromBar).toBe(10);
      expect(runA.ctx.toBar).toBe(20);
      expect(runB.ctx.fromBar).toBe(0);
      expect(runB.ctx.toBar).toBe(39);
      sinkB.send(encode(VIEW_TO_HOST.ChartViewport, { from: 2, to: 5 }));
      const againA = await resolveRunContext(JSON.stringify(chartA));
      const againB = await resolveRunContext(JSON.stringify(chartB));
      expect(againA.ok && againB.ok).toBe(true);
      if (!againA.ok || !againB.ok) return;
      expect(againA.ctx.fromBar).toBe(10);
      expect(againA.ctx.toBar).toBe(20);
      expect(againB.ctx.fromBar).toBe(2);
      expect(againB.ctx.toBar).toBe(5);
      sinkA.dispose();
      sinkB.dispose();
      reg.dispose();
      docA.dispose();
      docB.dispose();
    } finally {
      resetChartViewportForTests();
      rmSync(dir, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

});

type RegisteredChartEditor = {
  resolveCustomEditor: (document: unknown, panel: unknown, token: unknown) => Promise<void>;
  dispose: () => void;
};

function messageSink(): {
  panel: {
    webview: {
      options: Record<string, unknown>;
      html: string;
      cspSource: string;
      asWebviewUri: (uri: { toString(): string }) => { toString(): string };
      postMessage: (message: unknown) => void;
      onDidReceiveMessage: (cb: (raw: unknown) => void) => { dispose(): void };
    };
    onDidDispose: (cb: () => void) => { dispose(): void };
  };
  posts: unknown[];
  send: (raw: unknown) => void;
  dispose: () => void;
} {
  let handler: ((raw: unknown) => void) | undefined;
  const disposeFns: Array<() => void> = [];
  const posts: unknown[] = [];
  return {
    panel: {
      webview: {
        options: {},
        html: '',
        cspSource: 'csp',
        asWebviewUri: (uri) => uri,
        postMessage: (message) => {
          posts.push(message);
        },
        onDidReceiveMessage: (cb) => {
          handler = cb;
          return { dispose: () => { handler = undefined; } };
        },
      },
      onDidDispose: (cb) => {
        disposeFns.push(cb);
        return { dispose() {} };
      },
    },
    posts,
    send: (raw) => {
      if (!handler) throw new Error('chart webview has no message handler');
      handler(raw);
    },
    dispose: () => {
      for (const fn of disposeFns) fn();
    },
  };
}
