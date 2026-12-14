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
 * Register Copilot `languageModelTools` for the current AXIS feature surface.
 * Pure policy/scrub helpers live in `src/host/lm-tools.ts`.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  ConfigurationTarget,
  LanguageModelTextPart,
  LanguageModelToolResult,
  MarkdownString,
  Uri,
  commands,
  lm,
  window,
  workspace,
  type CancellationToken,
  type ExtensionContext,
  type LanguageModelTool,
  type LanguageModelToolInvocationOptions,
  type LanguageModelToolInvocationPrepareOptions,
  type PreparedToolInvocation,
} from 'vscode';

import {
  applyDataPickToDoc,
  classifyPickDataEditor,
  isDataTimeframe,
  formatDataPickSummary,
  dataSourceLabel,
  fallbackPickInterval,
  fallbackPickSymbol,
  planDataPickPersist,
} from '../host/data-pick';
import {
  LM_COMMAND,
  AgentKnowledgeEntry,
  assertLmToolsRegistered,
  excerptAgentKnowledge,
  formatSecretsPresence,
  lmToolJsonResult,
  mergeAgentKnowledgeExcerpts,
  normalizePickDataSource,
  pickDataIsInteractive,
  planConfigUpdates,
  prepareLmTool,
  scrubSettingsSnapshot,
  selectAgentKnowledgePacks,
  summarizeLastRun,
  type AxisSettingsSnapshot,
  type LmConfigPatch,
  type LmToolName,
  type SecretPresenceSnapshot,
} from '../host/lm-tools';
import { serializeChartDocument, type AxisChartDocV1 } from '../editors/chart-document';
import { applyChartDocumentQuiet, resolveChartDocForPick } from '../editors/chart-editor';
import { classifyLmCsvBarsPath } from '../host/csv-bars';
import { resolveChartPathForPine, chartSaveLocationFromConfig, planChartOpen } from '../host/open-chart';
import { listLastChartFulls } from '../run/chart-bus';
import { scrubSecrets } from '../run/scrub';
import { buildInspectTradePayload } from '../debug/selected-trade';
import {
  DEFAULT_VENUE_EXCHANGE,
  isVenueExchangeId,
  normalizeVenueExchange,
} from '../host/venue-exchange';
import { errorMessage } from '../shared/guards';

export type LmToolsHost = {
  readSettings(): AxisSettingsSnapshot;
  secretsPresence(): Promise<SecretPresenceSnapshot>;
  engineStatus(): Promise<unknown>;
  /** Optional structured run path; falls back to commands. */
  runScript?(opts: { focus: boolean; token: CancellationToken }): Promise<unknown>;
  /** Optional compare path; falls back to axis.compareEngines. */
  compareEngines?(opts: { token: CancellationToken }): Promise<unknown>;
};

function textResult(payload: unknown): LanguageModelToolResult {
  return new LanguageModelToolResult([new LanguageModelTextPart(lmToolJsonResult(payload))]);
}

function workspaceBarsRoots(): string[] {
  return (workspace.workspaceFolders ?? [])
    .map((folder) => folder.uri.fsPath)
    .filter(Boolean);
}

function preparedFrom(name: LmToolName, input: unknown): PreparedToolInvocation {
  const decision = prepareLmTool(
    name,
    input && typeof input === 'object' ? (input as Record<string, unknown>) : {},
    { barsRoots: workspaceBarsRoots() },
  );
  const out: PreparedToolInvocation = {
    invocationMessage: decision.invocationMessage,
  };
  if (decision.confirmation) {
    out.confirmationMessages = {
      title: decision.confirmation.title,
      message: new MarkdownString(decision.confirmation.message),
    };
  }
  return out;
}

async function applyPatches(patches: LmConfigPatch[]): Promise<void> {
  for (const patch of patches) {
    const target =
      patch.target === 'application'
        ? ConfigurationTarget.Global
        : patch.target === 'workspace'
          ? workspace.workspaceFolders?.length
            ? ConfigurationTarget.Workspace
            : ConfigurationTarget.Global
          : ConfigurationTarget.Global;
    await workspace.getConfiguration(patch.section).update(patch.key, patch.value, target);
  }
}

async function resolvePickChart(): Promise<
  | { ok: true; chartPath?: string; chartDoc?: AxisChartDocV1 }
  | { ok: false; error: string }
> {
  const editor = window.activeTextEditor;
  const doc = editor?.document;
  const classified = classifyPickDataEditor(
    doc
      ? { scheme: doc.uri.scheme, fsPath: doc.uri.fsPath ?? '', languageId: doc.languageId }
      : null,
  );
  let chartPath: string | undefined;
  if (classified.kind === 'chart') {
    chartPath = classified.chartPath;
  } else if (classified.kind === 'pine') {
    let location: 'tmp' | 'file' = 'tmp';
    try {
      location = chartSaveLocationFromConfig(workspace.getConfiguration('axis.chart').get('location'));
    } catch {
      // configuration host missing — tmp is the product default
      location = 'tmp';
    }
    const resolved = resolveChartPathForPine(classified.pinePath, location, undefined, (path) =>
      existsSync(path),
    );
    if (!resolved) {
      return { ok: false, error: 'AXIS: no chart file could be created for this script.' };
    }
    // Create the chart JSON without opening a tab: Run Script reveals it.
    if (!existsSync(resolved)) {
      const plan = planChartOpen({
        pinePath: classified.pinePath,
        pineFileName: classified.pinePath.split(/[/\\]/).pop() || 'script.pyne',
        chartExists: false,
        chartPath: resolved,
        location,
      });
      if (!plan.ok) return { ok: false, error: plan.error };
      if (plan.writeBytes) {
        const chartUri = Uri.file(resolved);
        await workspace.fs.createDirectory(Uri.file(dirname(resolved)));
        await workspace.fs.writeFile(chartUri, plan.writeBytes);
      }
    }
    chartPath = resolved;
  }
  if (!chartPath) return { ok: true };

  const chartUri = Uri.file(chartPath);
  let diskText: string | null = null;
  try {
    const bytes = await workspace.fs.readFile(chartUri);
    diskText = new TextDecoder().decode(bytes);
  } catch {
    diskText = null;
  }
  const picked = resolveChartDocForPick(chartUri, diskText);
  if (!picked.ok) return { ok: false, error: picked.error };
  return { ok: true, chartPath, chartDoc: picked.doc };
}

async function applyStructuredPickData(input: Record<string, unknown>): Promise<unknown> {
  const resolved = await resolvePickChart();
  if (!resolved.ok) return { ok: false, error: resolved.error };
  const chartDoc = resolved.chartDoc;

  const symbolInput = typeof input.symbol === 'string' ? input.symbol : chartDoc?.symbol;
  const intervalInput = typeof input.interval === 'string' ? input.interval : chartDoc?.interval;
  const intervalRaw = typeof intervalInput === 'string' ? intervalInput.trim() : '';
  if (intervalRaw && !isDataTimeframe(intervalRaw)) {
    return { ok: false, error: `invalid interval: ${intervalRaw}` };
  }
  const source = normalizePickDataSource(
    typeof input.source === 'string' ? input.source : undefined,
  );
  const exchange = normalizeVenueExchange(
    typeof input.exchange === 'string' ? input.exchange : chartDoc?.exchange,
    DEFAULT_VENUE_EXCHANGE,
  );
  if (typeof input.exchange === 'string' && input.exchange.trim() && !isVenueExchangeId(exchange)) {
    return { ok: false, error: `invalid exchange: ${input.exchange}` };
  }

  let barsPath: string | undefined;
  if (source === 'mock' || source === 'coinbase' || source === 'bybit') {
    barsPath = '';
  } else if (typeof input.barsPath === 'string') {
    const classified = classifyLmCsvBarsPath(input.barsPath, workspaceBarsRoots());
    if (!classified.ok) return { ok: false, error: classified.error };
    barsPath = classified.stored;
  } else if (source === 'csv') {
    barsPath = chartDoc?.barsPath ?? '';
  }

  const plan = planDataPickPersist({
    chartPath: resolved.chartPath,
    symbol: fallbackPickSymbol(symbolInput),
    interval: intervalRaw ? intervalRaw : fallbackPickInterval(chartDoc?.interval),
    source,
    barsPath,
  });

  let summarySymbol = fallbackPickSymbol(symbolInput);
  let summaryInterval = intervalRaw || fallbackPickInterval(chartDoc?.interval);
  let summaryBars = barsPath ?? chartDoc?.barsPath ?? '';
  if (plan.chart && chartDoc && resolved.chartPath) {
    const nextDoc = applyDataPickToDoc(chartDoc, plan.chart.fields);
    const chartUri = Uri.file(resolved.chartPath);
    await workspace.fs.writeFile(
      chartUri,
      new TextEncoder().encode(serializeChartDocument(nextDoc)),
    );
    applyChartDocumentQuiet(chartUri, nextDoc);
    summarySymbol = nextDoc.symbol;
    summaryInterval = nextDoc.interval;
    summaryBars = nextDoc.barsPath;
  }

  if (plan.settings.length > 0) {
    await applyPatches(
      plan.settings.map((write) => ({
        section: write.section,
        key: write.key,
        value: write.value,
        target: 'workspace' as const,
      })),
    );
  }

  const sourceLabel = dataSourceLabel(source ?? (summaryBars ? 'csv' : 'mock'), summaryBars);
  const summary = formatDataPickSummary(summarySymbol, summaryInterval, sourceLabel);
  return { ok: true, summary, scrubbed: scrubSecrets(summary) };
}

function makeTool<T extends object>(
  name: LmToolName,
  invoke: (
    options: LanguageModelToolInvocationOptions<T>,
    token: CancellationToken,
  ) => Promise<LanguageModelToolResult>,
): LanguageModelTool<T> {
  return {
    prepareInvocation(
      options: LanguageModelToolInvocationPrepareOptions<T>,
      _token: CancellationToken,
    ): PreparedToolInvocation {
      return preparedFrom(name, options.input);
    },
    invoke,
  };
}

/**
 * Register every contributed AXIS language-model tool.
 * Call once from `activate`. VS Code also activates via `onLanguageModelTool:*`.
 */
export function registerAxisLanguageModelTools(
  context: ExtensionContext,
  host: LmToolsHost,
): void {
  const tools: Array<{ name: LmToolName; tool: LanguageModelTool<object> }> = [];

  tools.push({
    name: 'axis_run_script',
    tool: makeTool('axis_run_script', async (options, token) => {
      const focus = (options.input as { focus?: boolean })?.focus !== false;
      try {
        if (host.runScript) {
          const result = await host.runScript({ focus, token });
          return textResult({ ok: true, result: typeof result === 'string' ? scrubSecrets(result) : result });
        }
        const command = focus ? LM_COMMAND.runScript : LM_COMMAND.runScriptSilent;
        const result = await commands.executeCommand(command);
        return textResult({
          ok: true,
          result: result === undefined ? 'ok' : scrubSecrets(result),
        });
      } catch (e) {
        const message = errorMessage(e);
        return textResult({ ok: false, error: scrubSecrets(message) });
      }
    }),
  });

  tools.push({
    name: 'axis_compare_engines',
    tool: makeTool('axis_compare_engines', async (_options, token) => {
      try {
        if (host.compareEngines) {
          const result = await host.compareEngines({ token });
          return textResult(
            result && typeof result === 'object'
              ? result
              : { ok: true, result: scrubSecrets(result) },
          );
        }
        const result = await commands.executeCommand(LM_COMMAND.compareEngines);
        return textResult(
          result && typeof result === 'object'
            ? result
            : { ok: true, result: result === undefined ? 'ok' : scrubSecrets(result) },
        );
      } catch (e) {
        const message = errorMessage(e);
        return textResult({ ok: false, error: scrubSecrets(message) });
      }
    }),
  });

  tools.push({
    name: 'axis_stop_run',
    tool: makeTool('axis_stop_run', async () => {
      const result = await commands.executeCommand(LM_COMMAND.stopRun);
      return textResult({ ok: true, result: scrubSecrets(result ?? 'stopped') });
    }),
  });

  tools.push({
    name: 'axis_show_run_output',
    tool: makeTool('axis_show_run_output', async () => {
      const result = await commands.executeCommand(LM_COMMAND.showRunOutput);
      return textResult({ ok: true, result: scrubSecrets(result ?? 'AXIS Run') });
    }),
  });

  tools.push({
    name: 'axis_pick_data',
    tool: makeTool('axis_pick_data', async (options) => {
      const input = (options.input ?? {}) as Record<string, unknown>;
      if (pickDataIsInteractive(input)) {
        const result = await commands.executeCommand(LM_COMMAND.pickData);
        return textResult({
          ok: true,
          mode: 'interactive',
          result: result === undefined ? 'ok' : scrubSecrets(result),
        });
      }
      const applied = await applyStructuredPickData(input);
      return textResult(applied);
    }),
  });

  tools.push({
    name: 'axis_set_config',
    tool: makeTool('axis_set_config', async (options) => {
      const planned = planConfigUpdates(options.input as Record<string, unknown>);
      if (!planned.ok) return textResult(planned);
      await applyPatches(planned.patches);
      return textResult({
        ok: true,
        applied: planned.patches.map((p) => ({
          setting: `${p.section}.${p.key}`,
          value: p.value,
          target: p.target,
        })),
      });
    }),
  });

  tools.push({
    name: 'axis_get_status',
    tool: makeTool('axis_get_status', async (options) => {
      const includeRaw = (options.input as { include?: string[] } | undefined)?.include;
      const include = new Set(
        Array.isArray(includeRaw) && includeRaw.length > 0
          ? includeRaw
          : ['settings', 'secrets', 'engine', 'lastRun'],
      );
      const out: Record<string, unknown> = {};
      if (include.has('settings')) {
        out.settings = scrubSettingsSnapshot(host.readSettings());
      }
      if (include.has('secrets')) {
        out.secrets = formatSecretsPresence(await host.secretsPresence());
      }
      if (include.has('engine')) {
        out.engine = await host.engineStatus();
      }
      if (include.has('lastRun')) {
        const lasts = listLastChartFulls();
        out.lastRun = lasts.length
          ? lasts.map((entry) =>
              summarizeLastRun({
                seriesKey: entry.seriesKey,
                seq: entry.payload.seq,
                bars: entry.payload.bars,
                plots: entry.payload.plots,
                series: entry.payload.series,
                drawings: entry.payload.drawings,
                strategy: entry.payload.strategy,
                window: entry.payload.window,
                scriptType: entry.payload.scriptType,
                inputs: entry.payload.inputs,
                alerts: entry.payload.alerts,
              }),
            )
          : summarizeLastRun(undefined);
      }
      return textResult(out);
    }),
  });

  tools.push({
    name: 'axis_inspect_trade',
    tool: makeTool('axis_inspect_trade', async (options) => {
      const input = (options.input ?? {}) as { seek?: boolean; barIndex?: number };
      const hasBar =
        typeof input.barIndex === 'number' && Number.isFinite(input.barIndex);
      const seek = input.seek === true || hasBar;
      if (seek) {
        const result = await commands.executeCommand(
          LM_COMMAND.inspectTrade,
          hasBar ? Math.trunc(input.barIndex as number) : undefined,
        );
        return textResult(
          result && typeof result === 'object'
            ? result
            : { ok: true, result: result === undefined ? 'ok' : scrubSecrets(result) },
        );
      }
      const lasts = listLastChartFulls();
      const latest = lasts.length > 0 ? lasts[lasts.length - 1] : undefined;
      const adapterRaw = workspace.getConfiguration('axis.debug').get<string>('adapter', 'inline');
      const adapter = adapterRaw === 'executable' ? 'executable' : 'inline';
      return textResult(
        buildInspectTradePayload({
          adapter,
          strategy: latest?.payload.strategy,
          lookahead: latest?.payload.lookahead,
        }),
      );
    }),
  });

  tools.push({
    name: 'axis_engine_control',
    tool: makeTool('axis_engine_control', async (options) => {
      const action = String((options.input as { action?: string })?.action ?? '');
      const map: Record<string, string> = {
        status: LM_COMMAND.engineStatus,
        start: LM_COMMAND.engineStart,
        stop: LM_COMMAND.engineStop,
        setup: LM_COMMAND.engineSetup,
        menu: LM_COMMAND.engineMenu,
      };
      const command = map[action];
      if (!command) {
        return textResult({ ok: false, error: `unknown action: ${action}` });
      }
      const result = await commands.executeCommand(command);
      return textResult({
        ok: true,
        action,
        result: result === undefined ? 'ok' : scrubSecrets(result),
      });
    }),
  });

  tools.push({
    name: 'axis_secrets_prompt',
    tool: makeTool('axis_secrets_prompt', async (options) => {
      const action = String((options.input as { action?: string })?.action ?? '');
      if (action === 'status') {
        return textResult({
          ok: true,
          secrets: formatSecretsPresence(await host.secretsPresence()),
        });
      }
      const map: Record<string, string> = {
        promptPro: LM_COMMAND.setProKey,
        promptWorker: LM_COMMAND.setWorkerKey,
        clear: LM_COMMAND.clearSecrets,
      };
      const command = map[action];
      if (!command) {
        return textResult({ ok: false, error: `unknown action: ${action}` });
      }
      const result = await commands.executeCommand(command);
      // Presence only after prompt — never echo command return if it looks like a key.
      const presence = await host.secretsPresence();
      return textResult({
        ok: true,
        action,
        result:
          typeof result === 'string' && /^(ok|cleared|cancelled)$/i.test(result)
            ? result
            : 'done',
        secrets: formatSecretsPresence(presence),
      });
    }),
  });

  tools.push({
    name: 'axis_desk',
    tool: makeTool('axis_desk', async (options) => {
      const action = String((options.input as { action?: string })?.action ?? '');
      const map: Record<string, string> = {
        start: LM_COMMAND.start,
        walkthrough: LM_COMMAND.walkthrough,
        statusbarPopup: LM_COMMAND.statusbarPopup,
        statusbarToggle: LM_COMMAND.statusbarToggle,
      };
      const command = map[action];
      if (!command) {
        return textResult({ ok: false, error: `unknown action: ${action}` });
      }
      const result = await commands.executeCommand(command);
      return textResult({
        ok: true,
        action,
        result: result === undefined ? 'ok' : scrubSecrets(result),
      });
    }),
  });

  tools.push({
    name: 'axis_agent_knowledge',
    tool: makeTool('axis_agent_knowledge', async (options) => {
      const input = (options.input ?? {}) as { query?: string; maxChars?: number; pack?: string };
      const selection = selectAgentKnowledgePacks(input.pack);
      if (!selection.ok) return textResult(selection);
      const entries: AgentKnowledgeEntry[] = [];
      for (const pack of selection.packs) {
        const abs = context.asAbsolutePath(pack.relPath);
        let markdown = '';
        try {
          markdown = await readFile(abs, 'utf8');
        } catch {
          // Pack unreadable on disk — surfaced as `missing` in the merged result.
          markdown = '';
        }
        entries.push({
          id: pack.id,
          excerpt: excerptAgentKnowledge(markdown, {
            query: input.query,
            maxChars: input.maxChars,
            path: pack.relPath,
          }),
        });
      }
      return textResult(mergeAgentKnowledgeExcerpts(input.pack, entries));
    }),
  });

  assertLmToolsRegistered(tools.map((t) => t.name));

  for (const { name, tool } of tools) {
    context.subscriptions.push(lm.registerTool(name, tool));
  }
}
