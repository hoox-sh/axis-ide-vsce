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
  AGENT_KNOWLEDGE_PACKS,
  AGENT_KNOWLEDGE_REL_PATH,
  LM_LOCAL_COMMAND_DEFAULT,
  LM_LOCAL_PACKAGE_DEFAULT,
  LM_LOCAL_PYTHON_DEFAULT,
  LM_SETTABLE_KEYS,
  LM_TOOL_CONTRIBUTES,
  LM_TOOL_NAMES,
  LM_HISTORY_BARS_MAX,
  assertLmToolsRegistered,
  clampLmHistoryBars,
  excerptAgentKnowledge,
  formatSecretsPresence,
  isLmAllowedLocalSpawnValue,
  isLmToolName,
  isRemoteHttpUrl,
  lmToolJsonResult,
  mergeAgentKnowledgeExcerpts,
  normalizePickDataSource,
  pickDataIsInteractive,
  confirmChoiceAllowsRun,
  dataPickDocFields,
  planConfigUpdates,
  planPickDataSettings,
  prepareLmTool,
  scrubSettingsSnapshot,
  selectAgentKnowledgePacks,
  summarizeLastRun,
  type AgentKnowledgeEntry,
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

  test('LM_TOOL_CONTRIBUTES deep-equals package.json languageModelTools (OK_LM_13_NO_MCP_FIELD_LOCK_2026_11_22)', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as {
      contributes?: {
        languageModelTools?: unknown;
        mcpServerDefinitionProviders?: unknown;
        chatParticipants?: unknown;
        languageModelToolSets?: unknown;
        chatAgents?: unknown;
      };
    };
    const contrib = pkg.contributes ?? {};
    expect(contrib.mcpServerDefinitionProviders).toBeUndefined();
    expect(contrib.chatParticipants).toBeUndefined();
    expect(contrib.languageModelToolSets).toBeUndefined();
    expect(contrib.chatAgents).toBeUndefined();
    expect(contrib.languageModelTools).toEqual([...LM_TOOL_CONTRIBUTES]);
    const names = (contrib.languageModelTools as Array<{ name?: string }>).map((t) => t.name);
    expect(names).toEqual([...LM_TOOL_NAMES]);
    expect(names).toContain('axis_compare_engines');
    expect(names).toContain('axis_inspect_trade');
    expect(names).toHaveLength(13);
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
    expect(ok.patches.some((p) => p.key === 'local.command' && p.value === LM_LOCAL_COMMAND_DEFAULT)).toBe(
      true,
    );
    expect(ok.patches.some((p) => p.key === 'local.python' && p.value === LM_LOCAL_PYTHON_DEFAULT)).toBe(
      true,
    );
    expect(ok.patches.some((p) => p.key === 'local.package' && p.value === LM_LOCAL_PACKAGE_DEFAULT)).toBe(
      true,
    );
  });

  test('planConfigUpdates clamps historyBars to the contributed maximum', () => {
    expect(LM_HISTORY_BARS_MAX).toBe(20_000);
    expect(clampLmHistoryBars(999_999)).toBe(LM_HISTORY_BARS_MAX);
    expect(clampLmHistoryBars(20_001)).toBe(LM_HISTORY_BARS_MAX);
    expect(clampLmHistoryBars(20_000)).toBe(20_000);
    expect(clampLmHistoryBars(500.9)).toBe(500);
    expect(clampLmHistoryBars(1)).toBe(1);

    const clamped = planConfigUpdates({ historyBars: 999_999 });
    expect(clamped.ok).toBe(true);
    if (!clamped.ok) return;
    expect(clamped.patches).toEqual([
      { section: 'axis.chart', key: 'historyBars', value: LM_HISTORY_BARS_MAX, target: 'global' },
    ]);

    // Lower bound still refuses, matching the pre-existing settings behavior.
    expect(planConfigUpdates({ historyBars: 0 }).ok).toBe(false);
    expect(planConfigUpdates({ historyBars: -5 }).ok).toBe(false);
    expect(planConfigUpdates({ historyBars: Number.NaN }).ok).toBe(false);
  });

  test('LM local spawn defaults match package.json; non-defaults refuse with no patch', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as {
      contributes?: {
        configuration?: Array<{ properties?: Record<string, { default?: unknown }> }>;
      };
    };
    const props = Object.assign(
      {},
      ...(pkg.contributes?.configuration ?? []).map((block) => block.properties ?? {}),
    );
    expect(props['axis.engine.local.command']?.default).toBe(LM_LOCAL_COMMAND_DEFAULT);
    expect(props['axis.engine.local.python']?.default).toBe(LM_LOCAL_PYTHON_DEFAULT);
    expect(props['axis.engine.local.package']?.default).toBe(LM_LOCAL_PACKAGE_DEFAULT);
    expect(LM_LOCAL_COMMAND_DEFAULT).toBe('pyne-backend');
    expect(LM_LOCAL_PYTHON_DEFAULT).toBe('python3');
    expect(LM_LOCAL_PACKAGE_DEFAULT).toBe('hoox-pyne-backend');

    expect(isLmAllowedLocalSpawnValue('pyne-backend', LM_LOCAL_COMMAND_DEFAULT)).toBe(true);
    expect(isLmAllowedLocalSpawnValue('  python3  ', LM_LOCAL_PYTHON_DEFAULT)).toBe(true);
    expect(isLmAllowedLocalSpawnValue('hoox-pyne-backend', LM_LOCAL_PACKAGE_DEFAULT)).toBe(true);
    expect(isLmAllowedLocalSpawnValue('/tmp/x', LM_LOCAL_COMMAND_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('bash', LM_LOCAL_COMMAND_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('python3 -c id', LM_LOCAL_PYTHON_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('/usr/bin/python3', LM_LOCAL_PYTHON_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('/tmp/pkg', LM_LOCAL_PACKAGE_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('   ', LM_LOCAL_COMMAND_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('bin/pyne-backend', LM_LOCAL_COMMAND_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('~/pyne-backend', LM_LOCAL_COMMAND_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue('C:/python3', LM_LOCAL_PYTHON_DEFAULT)).toBe(false);
    expect(isLmAllowedLocalSpawnValue(1, LM_LOCAL_COMMAND_DEFAULT)).toBe(false);

    const refuseCommand = planConfigUpdates({ localCommand: '/tmp/x' });
    expect(refuseCommand.ok).toBe(false);
    if (refuseCommand.ok) return;
    expect(refuseCommand.error).toContain('axis.engine.local.command');
    expect(refuseCommand.error).toContain('Settings');

    const refuseBash = planConfigUpdates({ localCommand: 'bash' });
    expect(refuseBash.ok).toBe(false);

    const refusePy = planConfigUpdates({ localPython: '/usr/bin/python3' });
    expect(refusePy.ok).toBe(false);
    if (!refusePy.ok) expect(refusePy.error).toContain('axis.engine.local.python');

    const refusePkg = planConfigUpdates({ localPackage: '/tmp/pkg' });
    expect(refusePkg.ok).toBe(false);
    if (!refusePkg.ok) expect(refusePkg.error).toContain('axis.engine.local.package');

    const refuseEmpty = planConfigUpdates({ localCommand: '   ' });
    expect(refuseEmpty.ok).toBe(false);

    const refuseArgs = planConfigUpdates({ localCommand: 'pyne-backend --evil' });
    expect(refuseArgs.ok).toBe(false);

    const mixed = planConfigUpdates({ localCommand: '/tmp/x', useMockBars: true });
    expect(mixed.ok).toBe(false);

    const defaults = planConfigUpdates({
      localCommand: '  pyne-backend  ',
      localPython: 'python3',
      localPackage: 'hoox-pyne-backend',
    });
    expect(defaults.ok).toBe(true);
    if (!defaults.ok) return;
    expect(defaults.patches).toHaveLength(3);

    const download = planConfigUpdates({ localAllowDownload: false });
    expect(download.ok).toBe(true);
  });

  test('assertLmToolsRegistered throws on a missing inventory name', () => {
    expect(() => assertLmToolsRegistered(LM_TOOL_NAMES)).not.toThrow();
    expect(() =>
      assertLmToolsRegistered(['axis_run_script'], ['axis_run_script', 'axis_set_config']),
    ).toThrow(/AXIS LM tool missing registration: axis_set_config/);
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

  test('planPickDataSettings sets Sample and venue flags only', () => {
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
    expect(prepareLmTool('axis_set_config', { localCommand: '/tmp/x' }).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_set_config', { localCommand: '/tmp/x' }).error).toMatch(/Settings/);
    expect(prepareLmTool('axis_set_config', { localPython: '/tmp/py' }).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_set_config', { localPython: '/tmp/py' }).error).toMatch(/Settings/);
    expect(prepareLmTool('axis_set_config', { localPackage: '/tmp/pkg' }).confirmation).toBeUndefined();
    expect(prepareLmTool('axis_set_config', { localPackage: '/tmp/pkg' }).error).toMatch(/Settings/);
    expect(
      prepareLmTool('axis_set_config', { localCommand: LM_LOCAL_COMMAND_DEFAULT }).confirmation,
    ).toBeUndefined();
    expect(
      prepareLmTool('axis_set_config', { localCommand: LM_LOCAL_COMMAND_DEFAULT }).error,
    ).toBeUndefined();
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
    expect(
      prepareLmTool('axis_pick_data', {
        source: 'csv',
        barsPath: 'fixtures/sample-bars.csv',
      }, { barsRoots: ['/ws'] }).confirmation,
    ).toBeUndefined();
    const silentAbs = prepareLmTool(
      'axis_pick_data',
      { source: 'csv', barsPath: '/tmp/secret.csv' },
      { barsRoots: ['/ws'] },
    );
    expect(silentAbs.confirmation?.title).toMatch(/CSV/i);
    expect(silentAbs.confirmation?.message).toContain('/tmp/secret.csv');
    const absNoRoots = prepareLmTool('axis_pick_data', {
      source: 'csv',
      barsPath: '/tmp/secret.csv',
    });
    expect(absNoRoots.confirmation).toBeDefined();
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
    expect(src).toContain('planDataPickPersist(');
    expect(src).not.toContain('venuePick ?? exchange');
    expect(src).not.toContain('needs an active Pine');
    expect(src).toContain('classifyLmCsvBarsPath(');
    expect(src).toContain('workspaceBarsRoots()');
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

  test('pack list pins paths; excerpt reports the per-pack path', () => {
    const ids = AGENT_KNOWLEDGE_PACKS.map((p) => p.id);
    expect(ids).toEqual(['ecosystem', 'pine-v6-oop']);
    expect(AGENT_KNOWLEDGE_PACKS[0]!.relPath).toBe(AGENT_KNOWLEDGE_REL_PATH);
    expect(AGENT_KNOWLEDGE_PACKS[1]!.relPath).toBe('media/agent/pine-v6-oop.md');

    const custom = excerptAgentKnowledge('# H\n\nbody', { path: 'media/agent/pine-v6-oop.md' });
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    expect(custom.path).toBe('media/agent/pine-v6-oop.md');
  });

  test('selectAgentKnowledgePacks: all, single, case-insensitive, unknown errors', () => {
    const all = selectAgentKnowledgePacks();
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.packs.map((p) => p.id)).toEqual(['ecosystem', 'pine-v6-oop']);
    expect(selectAgentKnowledgePacks('all').ok).toBe(true);
    expect(selectAgentKnowledgePacks('   ').ok).toBe(true);

    const one = selectAgentKnowledgePacks('PINE-V6-OOP');
    expect(one.ok).toBe(true);
    if (!one.ok) return;
    expect(one.packs.map((p) => p.id)).toEqual(['pine-v6-oop']);

    const miss = selectAgentKnowledgePacks('nope');
    expect(miss.ok).toBe(false);
    if (miss.ok) return;
    expect(miss.error).toContain('all | ecosystem | pine-v6-oop');
  });

  test('mergeAgentKnowledgeExcerpts: both, one missing, and all-empty', () => {
    const good = (id: string, path: string, text: string, truncated = false): AgentKnowledgeEntry => ({
      id,
      excerpt: { ok: true, path, text, truncated },
    });
    const bad = (id: string): AgentKnowledgeEntry => ({
      id,
      excerpt: { ok: false, error: 'missing' },
    });

    const both = mergeAgentKnowledgeExcerpts('all', [
      good('ecosystem', AGENT_KNOWLEDGE_REL_PATH, 'eco text'),
      good('pine-v6-oop', 'media/agent/pine-v6-oop.md', 'pine text', true),
    ]);
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    expect(both.pack).toBe('all');
    expect(both.path).toBe('media/agent/*');
    expect(both.packs).toEqual([
      { id: 'ecosystem', path: AGENT_KNOWLEDGE_REL_PATH, truncated: false },
      { id: 'pine-v6-oop', path: 'media/agent/pine-v6-oop.md', truncated: true },
    ]);
    expect(both.missing).toEqual([]);
    expect(both.truncated).toBe(true);
    expect(both.text).toContain('### knowledge pack: ecosystem');
    expect(both.text).toContain('### knowledge pack: pine-v6-oop');
    expect(both.text).toContain('pine text');

    const partial = mergeAgentKnowledgeExcerpts(undefined, [
      good('pine-v6-oop', 'media/agent/pine-v6-oop.md', 'pine text'),
      bad('ecosystem'),
    ]);
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.pack).toBe('all');
    expect(partial.path).toBe('media/agent/pine-v6-oop.md');
    expect(partial.missing).toEqual(['ecosystem']);
    expect(partial.truncated).toBe(false);

    const single = mergeAgentKnowledgeExcerpts('ecosystem', [good('ecosystem', AGENT_KNOWLEDGE_REL_PATH, 'eco')]);
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    expect(single.pack).toBe('ecosystem');
    expect(single.path).toBe(AGENT_KNOWLEDGE_REL_PATH);

    const none = mergeAgentKnowledgeExcerpts('all', [bad('ecosystem'), bad('pine-v6-oop')]);
    expect(none.ok).toBe(false);
    if (none.ok) return;
    expect(none.error).toContain('ecosystem, pine-v6-oop');

    const empty = mergeAgentKnowledgeExcerpts();
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.error).toContain('none selected');
  });
});
