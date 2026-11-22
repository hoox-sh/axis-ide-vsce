// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { defaultChartDocument } from '../editors/chart-document';
import { applyDataPickToDoc } from './data-pick';
import {
  AGENT_KNOWLEDGE_REL_PATH,
  LM_SETTABLE_KEYS,
  LM_TOOL_CONTRIBUTES,
  LM_TOOL_NAMES,
  excerptAgentKnowledge,
  formatSecretsPresence,
  isLmToolName,
  isRemoteHttpUrl,
  lmToolJsonResult,
  normalizePickDataSource,
  pickDataIsInteractive,
  confirmChoiceAllowsRun,
  dataPickDocFields,
  planConfigUpdates,
  planPickDataSettings,
  prepareLmTool,
  scrubSettingsSnapshot,
  summarizeLastRun,
  type AxisSettingsSnapshot,
} from './lm-tools';

const sampleSettings = (): AxisSettingsSnapshot => ({
  engineMode: 'server',
  engineEndpoint: 'https://pynescript.online',
  allowRemoteEndpoint: false,
  allowPyodide: true,
  localCommand: 'pyne-backend',
  localPython: 'python3',
  localPackage: 'hoox-pyne-backend',
  localAllowDownload: true,
  useMockBars: true,
  historyBars: 1500,
  datafeedSource: '',
  datafeedExchange: 'bybit',
  statusbarEnabled: true,
  profilerEnabled: true,
});

describe('lm-tools inventory', () => {
  test('tool names are unique and match contributes', () => {
    expect(new Set(LM_TOOL_NAMES).size).toBe(LM_TOOL_NAMES.length);
    expect(LM_TOOL_CONTRIBUTES.map((t) => t.name).sort()).toEqual([...LM_TOOL_NAMES].sort());
    for (const tool of LM_TOOL_CONTRIBUTES) {
      expect(tool.canBeReferencedInPrompt).toBe(true);
      expect(tool.inputSchema.type).toBe('object');
      expect(isLmToolName(tool.name)).toBe(true);
    }
    expect(isLmToolName('axis_run_script')).toBe(true);
    expect(isLmToolName('nope')).toBe(false);
  });

  test('settable keys cover engine/data/chart chrome settings', () => {
    expect(LM_SETTABLE_KEYS).toContain('axis.engine.mode');
    expect(LM_SETTABLE_KEYS).toContain('axis.datafeed.exchange');
    expect(LM_SETTABLE_KEYS).toContain('axis.chart.useMockBars');
    expect(AGENT_KNOWLEDGE_REL_PATH).toBe('media/agent/axis-ecosystem.md');
  });
});

describe('lm-tools scrub + summarize', () => {
  test('scrubSettingsSnapshot redacts secret-shaped endpoint text', () => {
    const snap = scrubSettingsSnapshot({
      ...sampleSettings(),
      engineEndpoint: 'https://example.com/?key=pyn_abcdefghijklmnopqrstuvwxyz',
    });
    expect(String(snap.engineEndpoint)).not.toContain('pyn_abcdefghijklmnopqrstuvwxyz');
    expect(String(snap.engineEndpoint)).toContain('pyn_');
  });

  test('summarizeLastRun is counts-only', () => {
    expect(summarizeLastRun(undefined)).toEqual({ available: false });
    const summary = summarizeLastRun({
      seriesKey: 'binance|spot|BTC/USDT|1m',
      seq: 3,
      bars: [{}, {}, {}],
      plots: { Close: [1, 2], SMA: [1] },
      drawings: [{}, {}],
      strategy: { trades: [{}, {}, {}, {}] },
      window: { from: 1, to: 2 },
      scriptType: 'strategy',
      message: 'Bearer SECRETTOKENVALUE',
    });
    expect(summary.available).toBe(true);
    expect(summary.barCount).toBe(3);
    expect(summary.plotCount).toBe(2);
    expect(summary.drawingCount).toBe(2);
    expect(summary.tradeCount).toBe(4);
    expect(summary.hasStrategy).toBe(true);
    expect(summary.bars).toBeUndefined();
    expect(summary.plots).toBeUndefined();
    expect(String(summary.message)).toContain('Bearer ****');
  });

  test('formatSecretsPresence never embeds values', () => {
    const out = formatSecretsPresence({ pro: 'set', worker: 'missing' });
    expect(out.pro).toBe('set');
    expect(out.worker).toBe('missing');
    expect(JSON.stringify(out)).not.toMatch(/pyn_|pn_[a-f0-9]/i);
  });

  test('lmToolJsonResult scrubs nested secrets', () => {
    const text = lmToolJsonResult({ token: 'pn_0123456789abcdef0123456789abcdef0123456789abcdef' });
    expect(text).not.toContain('0123456789abcdef0123456789abcdef0123456789abcdef');
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(lmToolJsonResult(cyclic)).toContain('[object Object]');
  });
});

describe('lm-tools config patches', () => {
  test('planConfigUpdates validates enums and plans patches', () => {
    expect(planConfigUpdates(null).ok).toBe(false);
    expect(planConfigUpdates({}).ok).toBe(false);
    expect(planConfigUpdates({ engineMode: 'nope' }).ok).toBe(false);
    expect(planConfigUpdates({ historyBars: 0 }).ok).toBe(false);
    expect(planConfigUpdates({ datafeedExchange: 'kraken' }).ok).toBe(false);
    expect(planConfigUpdates({ engineEndpoint: '   ' }).ok).toBe(false);
    expect(planConfigUpdates({ allowRemoteEndpoint: 'yes' as unknown as boolean }).ok).toBe(false);
    expect(planConfigUpdates({ allowPyodide: 'yes' as unknown as boolean }).ok).toBe(false);
    expect(planConfigUpdates({ localAllowDownload: 'yes' as unknown as boolean }).ok).toBe(false);
    expect(planConfigUpdates({ useMockBars: 'yes' as unknown as boolean }).ok).toBe(false);
    expect(planConfigUpdates({ statusbarEnabled: 'yes' as unknown as boolean }).ok).toBe(false);
    expect(planConfigUpdates({ profilerEnabled: 'yes' as unknown as boolean }).ok).toBe(false);

    const ok = planConfigUpdates({
      engineMode: 'local',
      engineEndpoint: 'https://pynescript.online',
      useMockBars: false,
      datafeedExchange: 'bybit',
      allowRemoteEndpoint: true,
      allowPyodide: false,
      localCommand: 'pyne-backend',
      localPython: 'python3',
      localPackage: 'hoox-pyne-backend',
      localAllowDownload: false,
      historyBars: 500.9,
      statusbarEnabled: false,
      profilerEnabled: false,
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.patches.some((p) => p.section === 'axis.engine' && p.key === 'mode')).toBe(true);
    const remote = ok.patches.find(
      (p) => p.section === 'axis.engine' && p.key === 'allowRemoteEndpoint',
    );
    expect(remote?.target).toBe('application');
    expect(ok.patches.some((p) => p.key === 'exchange' && p.value === 'bybit')).toBe(true);
    expect(ok.patches.some((p) => p.key === 'historyBars' && p.value === 500)).toBe(true);
    expect(ok.patches.some((p) => p.key === 'statusbar.enabled')).toBe(true);
    expect(ok.patches.some((p) => p.section === 'axis.profiler' && p.key === 'enabled')).toBe(true);
  });

  test('isRemoteHttpUrl distinguishes loopback', () => {
    expect(isRemoteHttpUrl('http://127.0.0.1:5003')).toBe(false);
    expect(isRemoteHttpUrl('http://localhost:8787')).toBe(false);
    expect(isRemoteHttpUrl('https://pynescript.online')).toBe(true);
    expect(isRemoteHttpUrl('https://evil.example')).toBe(true);
    expect(isRemoteHttpUrl('')).toBe(false);
    // Invalid URL falls through to regex path.
    expect(isRemoteHttpUrl('not a url')).toBe(true);
    expect(isRemoteHttpUrl('127.0.0.1:5003')).toBe(false);
  });
});

describe('lm-tools pick data helpers', () => {
  test('interactive when no fields', () => {
    expect(pickDataIsInteractive(undefined)).toBe(true);
    expect(pickDataIsInteractive({})).toBe(true);
    expect(pickDataIsInteractive({ symbol: 'BTC/USDT' })).toBe(false);
    expect(pickDataIsInteractive({ interactive: true, symbol: 'X' })).toBe(true);
    expect(normalizePickDataSource('coinbase')).toBe('coinbase');
    expect(normalizePickDataSource('bybit')).toBe('bybit');
    expect(normalizePickDataSource('nope')).toBeUndefined();
  });

  test('planPickDataSettings mirrors Pick Data command', () => {
    expect(planPickDataSettings('mock')[0]).toMatchObject({
      section: 'axis.chart',
      key: 'useMockBars',
      value: true,
    });
    const coinbase = planPickDataSettings('coinbase');
    expect(coinbase.some((p) => p.key === 'useMockBars' && p.value === false)).toBe(true);
    expect(coinbase.some((p) => p.key === 'source')).toBe(false);
    expect(coinbase.some((p) => p.key === 'exchange' && p.value === 'coinbase')).toBe(true);
    const bybit = planPickDataSettings('bybit');
    expect(bybit.some((p) => p.key === 'exchange' && p.value === 'bybit')).toBe(true);
    expect(planPickDataSettings('csv')).toEqual([]);
  });
});

describe('lm-tools prepareInvocation policy', () => {
  test('run / clear / remote settings confirm; reads do not', () => {
    expect(prepareLmTool('axis_run_script', {}).confirmation?.title).toContain('Run');
    expect(prepareLmTool('axis_compare_engines', {}).confirmation?.title).toContain('Compare');
    expect(prepareLmTool('axis_stop_run', {}).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_show_run_output', {}).invocationMessage).toContain('output');
    expect(prepareLmTool('axis_open_chart', {}).invocationMessage).toContain('chart');
    expect(prepareLmTool('axis_get_status', {}).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_inspect_trade', {}).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_inspect_trade', { seek: true }).confirmation?.title).toContain(
      'Inspect',
    );
    expect(prepareLmTool('axis_inspect_trade', { barIndex: 3 }).confirmation?.title).toContain(
      'Inspect',
    );
    expect(prepareLmTool('axis_agent_knowledge', {}).invocationMessage).toContain('knowledge');
    expect(prepareLmTool('axis_desk', { action: 'walkthrough' }).invocationMessage).toContain(
      'walkthrough',
    );
    expect(prepareLmTool('axis_secrets_prompt', { action: 'clear' }).confirmation?.title).toContain(
      'Clear',
    );
    expect(prepareLmTool('axis_secrets_prompt', { action: 'status' }).confirmation).toBeUndefined();
    expect(
      prepareLmTool('axis_secrets_prompt', { action: 'promptPro' }).confirmation?.title,
    ).toContain('API key');
    expect(
      prepareLmTool('axis_set_config', { allowRemoteEndpoint: true }).confirmation,
    ).toBeDefined();
    expect(prepareLmTool('axis_set_config', { useMockBars: true }).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_set_config', { localCommand: '/tmp/x' }).confirmation?.message).toContain(
      'local engine command',
    );
    expect(prepareLmTool('axis_set_config', { localPython: '/tmp/py' }).confirmation?.message).toContain(
      'local engine python',
    );
    expect(prepareLmTool('axis_set_config', { localPackage: '/tmp/pkg' }).confirmation?.message).toContain(
      'local engine package',
    );
    expect(
      prepareLmTool('axis_set_config', {
        engineEndpoint: 'https://evil.example/run',
        datafeedExchange: 'bybit',
        useMockBars: false,
        localAllowDownload: true,
      }).confirmation?.message,
    ).toContain('evil.example');
    expect(
      prepareLmTool('axis_engine_control', { action: 'setup' }).confirmation,
    ).toBeDefined();
    expect(
      prepareLmTool('axis_engine_control', { action: 'start' }).confirmation?.message,
    ).toContain('Start');
    expect(prepareLmTool('axis_engine_control', { action: 'status' }).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_pick_data', {}).confirmation?.title).toContain('Pick Data');
    expect(
      prepareLmTool('axis_pick_data', { source: 'coinbase', symbol: 'BTC/USD', interval: '1h' })
        .confirmation?.message,
    ).toContain('Coinbase');
    expect(
      prepareLmTool('axis_pick_data', { source: 'bybit', symbol: 'BTC/USDT', interval: '1m' })
        .confirmation?.message,
    ).toContain('Bybit');
    expect(
      prepareLmTool('axis_pick_data', { source: 'mock', symbol: 'BTC/USDT', interval: '1m' })
        .confirmation,
    ).toBeUndefined();
    // Exhaustive default via cast — keeps the never branch covered.
    expect(prepareLmTool('nope' as typeof LM_TOOL_NAMES[number], {}).invocationMessage).toBe(
      'nope',
    );
  });

  test('Sample and CSV pick fields omit exchange; venues set it', () => {
    expect(dataPickDocFields({ symbol: 'BTC/USDT', interval: '1m', barsPath: '' })).toEqual({
      symbol: 'BTC/USDT',
      interval: '1m',
      barsPath: '',
    });
    expect(
      dataPickDocFields({ symbol: 'BTC/USDT', interval: '1m', barsPath: 'bars.csv' }).exchange,
    ).toBeUndefined();
    expect(
      dataPickDocFields({ symbol: 'BTC/USD', interval: '1h', barsPath: '', venuePick: 'coinbase' })
        .exchange,
    ).toBe('coinbase');
    expect(
      dataPickDocFields({ symbol: 'BTC/USDT', interval: '1m', barsPath: '', venuePick: 'bybit' })
        .exchange,
    ).toBe('bybit');
    const sample = applyDataPickToDoc(
      { ...defaultChartDocument(), exchange: '', symbol: 'BTC/USDT' },
      dataPickDocFields({ symbol: 'ETH/USDT', interval: '5m', barsPath: '' }),
    );
    expect(sample.exchange).toBe('');
    expect(sample.symbol).toBe('ETH/USDT');
    const csv = applyDataPickToDoc(
      { ...defaultChartDocument(), exchange: '' },
      dataPickDocFields({
        symbol: 'BTC/USDT',
        interval: '1m',
        barsPath: 'fixtures/sample-bars.csv',
      }),
    );
    expect(csv.exchange).toBe('');
    expect(csv.barsPath).toBe('fixtures/sample-bars.csv');
    const src = readFileSync(new URL('../lm/register.ts', import.meta.url), 'utf8');
    expect(src).toContain('dataPickDocFields(');
    expect(src).not.toContain('venuePick ?? exchange');
  });

  test('confirm gate blocks compare unless the choice is Run', () => {
    const script = 'len = input.int(1, "Length", confirm=true)';
    expect(confirmChoiceAllowsRun(script, undefined, undefined)).toBe(false);
    expect(confirmChoiceAllowsRun(script, undefined, 'Cancel')).toBe(false);
    expect(confirmChoiceAllowsRun(script, { Length: 3 }, 'Run')).toBe(true);
    expect(confirmChoiceAllowsRun('plot(close)', undefined, undefined)).toBe(true);
  });
});

describe('lm-tools agent knowledge', () => {
  test('excerpt filters + truncates + scrubs', () => {
    const md = `# HOOX\n\nstack\n\n## Pine\n\npyn_abcdefghijklmnopqrstuv\n\n## AXIS IDE\n\nchart + run\n`;
    const miss = excerptAgentKnowledge('');
    expect(miss.ok).toBe(false);
    const all = excerptAgentKnowledge(md, { maxChars: 10_000 });
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.path).toBe(AGENT_KNOWLEDGE_REL_PATH);
    expect(all.text).toContain('AXIS IDE');
    expect(all.text).not.toContain('pyn_abcdefghijklmnopqrstuv');

    const filtered = excerptAgentKnowledge(md, { query: 'pine' });
    expect(filtered.ok).toBe(true);
    if (!filtered.ok) return;
    expect(filtered.text.toLowerCase()).toContain('pine');

    const trunc = excerptAgentKnowledge(`${'x'.repeat(4000)}`, { maxChars: 800 });
    expect(trunc.ok).toBe(true);
    if (!trunc.ok) return;
    expect(trunc.truncated).toBe(true);
    expect(trunc.text.endsWith('…')).toBe(true);
  });
});
