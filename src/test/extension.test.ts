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

import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { RUN_NO_PINE_MESSAGE } from '../constants';
import { CHART_VIEW_TYPE } from '../editors/chart-document';
import { LM_TOOL_CONTRIBUTES, LM_TOOL_NAMES } from '../host/lm-tools';
import {
  chartPathForPine,
  legacyChartPathForPine,
  planChartOpen,
} from '../host/open-chart';
import { COMPARE_NO_PAIR_ERROR } from '../run/compare-engines';
import { resolvePickDataTarget } from '../host/data-pick';
import { POST_LANGUAGE_SELECTOR } from '../post/post-language';
import { isVersionOlderThan } from '../semver';

const PACKAGE_PATH = path.resolve(__dirname, '../../package.json');
const pkg = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8')) as {
  name: string;
  publisher: string;
  displayName: string;
  version: string;
  license: string;
  icon?: string;
  activationEvents?: string[];
  extensionDependencies?: string[];
  contributes?: Record<string, unknown> & {
    commands?: Array<{ command: string }>;
    customEditors?: Array<{
      viewType: string;
      displayName?: string;
      selector?: Array<{ filenamePattern: string }>;
      priority?: string;
    }>;
    viewsContainers?: {
      panel?: Array<{ id: string; title?: string; icon?: string }>;
      activitybar?: Array<{ id: string; title?: string; icon?: string }>;
    };
    views?: Record<
      string,
      Array<{
        id: string;
        name?: string;
        type?: string;
        icon?: string;
        retainContextWhenHidden?: boolean;
      }>
    >;
    configuration?:
      | Array<{ properties: Record<string, unknown> }>
      | { properties: Record<string, unknown> };
  };
};

/** Exact contribute inventory — lightweight core only (chart + run + secrets). */
const EXPECTED_COMMANDS = [
  'axis.runScript',
  'axis.runScriptSilent',
  'axis.compareEngines',
  'axis.secrets.setProKey',
  'axis.secrets.clear',
  'axis.stopRun',
  'axis.showRunOutput',
  'axis.pickData',
  'axis.debug.start',
  'axis.debug.stepBar',
  'axis.debug.toggleBarBreakpoint',
  'axis.inspectTrade',
  'axis.openWalkthroughFixture',
  'axis.profiler.show',
  'axis.profiler.toggle',
  'axis.statusbar.toggle',
  'axis.statusbar.showPopup',
  'axis.engine.start',
  'axis.engine.stop',
  'axis.engine.status',
  'axis.engine.setup',
  'axis.engine.menu',
  'axis.start',
  'axis.desk.select',
  'axis.post.openPreview',
  'axis.strategy.show',
  'axis.strategy.copyCsv',
  'axis.logs.show',
  'axis.logs.clear',
  'axis.glyphs.show',
  'axis.colors.show',
  'axis.post.saveVersion',
  'axis.post.setStatus',
  'axis.post.chooseLayout',
  'axis.post.create',
  'axis.addTypeDeclarations',
] as const;
/**
 * Activation events that are not derivable from a contributes entry and are
 * intentionally kept explicit:
 * - `axis.secrets.setWorkerKey` is registered but not palette-contributed;
 *   the `onCommand` event keeps it activatable for LM-tool callers.
 * - `onWebviewPanelSerializer:axis.post.preview` lets the serializer
 *   registered in `src/preview/preview-panel.ts` run after a window reload,
 *   so a stale preview tab closes cleanly instead of showing an error page.
 */
const KEPT_ACTIVATION_ONLY = [
  'onCommand:axis.secrets.setWorkerKey',
  'onWebviewPanelSerializer:axis.post.preview',
] as const;
const EXPECTED_SETTINGS = [
  'axis.telemetry.offline',
  'axis.engine.mode',
  'axis.engine.endpoint',
  'axis.engine.allowRemoteEndpoint',
  'axis.engine.allowPyodide',
  'axis.engine.pyodideWheelUrl',
  'axis.engine.local.command',
  'axis.engine.local.args',
  'axis.engine.local.cwd',
  'axis.engine.local.python',
  'axis.engine.local.package',
  'axis.engine.local.allowDownload',
  'axis.chart.historyBars',
  'axis.chart.useMockBars',
  'axis.chart.symbol',
  'axis.chart.interval',
  'axis.chart.barsPath',
  'axis.chart.location',
  'axis.run.onSave',
  'axis.datafeed.exchange',
  'axis.debug.adapter',
  'axis.profiler.enabled',
  'axis.statusbar.enabled',
  'axis.libraries.path',
  'axis.post.layout',
] as const;
/** Core settings that carry Settings-UI `order` + `tags` (UX P2). */
const CORE_ORDERED_SETTINGS = {
  'axis.engine.mode': 1,
  'axis.chart.useMockBars': 2,
  'axis.chart.location': 3,
  'axis.run.onSave': 4,
  'axis.statusbar.enabled': 5,
} as const;
/** Must never appear as contributes.configuration — SecretStorage only (KD-8). */
const FORBIDDEN_SETTINGS = ['axis.worker.apiKey', 'axis.pro.apiKey'] as const;
const EXPECTED_WORKSPACE_CONTAINS = ['workspaceContains:**/*.axis.json'] as const;
const ALLOWED_CONTRIBUTE_KEYS = new Set([
  'commands',
  'configuration',
  'configurationDefaults',
  'customEditors',
  'viewsContainers',
  'views',
  'menus',
  'keybindings',
  'debuggers',
  'breakpoints',
  'walkthroughs',
  'themes',
  'languageModelTools',
  'languages',
  'grammars',
  'snippets',
]);
/** Copilot languageModelTools inventory — keep in sync with src/host/lm-tools.ts. */
const EXPECTED_LM_TOOLS = LM_TOOL_NAMES;
const EXPECTED_ON_VIEWS = [
  'onView:axis.desk',
  'onView:axis.strategy',
  'onView:axis.logs',
  'onView:axis.glyphs',
  'onView:axis.colors',
] as const;
const EXPECTED_ON_LANGUAGES = ['onLanguage:post'] as const;
/** Old studio ids. Desk activity bar + axisPanel are current chrome. */
const FORBIDDEN_VIEWS = [
  'axis.watchlist',
  'axis.alerts',
  'axis.library',
  'axis.layers',
  'axis.indicators',
  'axis.plugins',
  'axis.workers',
  'axis.results',
  'axis.profiler',
  'axis.scripts',
  'axis.runOutput',
  'axis.toolbox',
] as const;
const EXPECTED_KEYBINDINGS = [
  {
    command: 'axis.runScript',
    key: 'ctrl+enter',
    mac: 'cmd+enter',
    whenIncludes: ['pinescript', '.pyne'],
  },
  {
    command: 'axis.stopRun',
    key: 'ctrl+enter',
    mac: 'cmd+enter',
    whenIncludes: ['pinescript', '.pyne'],
  },
  {
    command: 'axis.post.openPreview',
    key: 'ctrl+shift+v',
    mac: 'cmd+shift+v',
    whenIncludes: ['editorLangId == post'],
  },
] as const;
const EXPECTED_CUSTOM_EDITORS = [
  {
    viewType: CHART_VIEW_TYPE,
    displayName: 'AXIS Chart',
    filenamePattern: '*.axis.json',
    priority: 'default',
  },
] as const;

const PYNE_EXT_ID = 'hoox-sh.pyne';
const PYNE_RECOMMENDED_MIN = '0.5.8';

suite('AXIS IDE Extension Structure', () => {
  test('package.json identity', () => {
    assert.strictEqual(pkg.name, 'axis-ide');
    assert.strictEqual(pkg.publisher, 'hoox-sh');
    assert.strictEqual(pkg.displayName, 'AXIS IDE');
    assert.strictEqual(pkg.license, 'AGPL-3.0-only');
    assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version), 'package.json version must be semver');
    assert.ok(pkg.icon, 'package.json must declare icon');
    assert.ok(
      fs.existsSync(path.resolve(__dirname, '../../', pkg.icon)),
      `icon missing on disk: ${pkg.icon}`,
    );
    const iconBytes = fs.statSync(path.resolve(__dirname, '../../', pkg.icon));
    assert.ok(
      iconBytes.size >= 20_000,
      'marketplace icon should match PYNE media/icon.png (HOOX mark, ~38KB)',
    );
  });

  test('extensionDependencies includes hoox-sh.pyne (id-only)', () => {
    const deps = pkg.extensionDependencies ?? [];
    assert.ok(deps.includes(PYNE_EXT_ID), `Missing ${PYNE_EXT_ID}`);
    for (const id of deps) {
      assert.ok(!/[<>=]/.test(id), `extensionDependencies must be id-only, got: ${id}`);
    }
  });

  test('activationEvents: no onStartupFinished; onCommand + onCustomEditor + workspaceContains', () => {
    const events = pkg.activationEvents ?? [];
    assert.ok(!events.includes('onStartupFinished'), 'must not use onStartupFinished');
    assert.ok(
      events.includes(`onCustomEditor:${CHART_VIEW_TYPE}`),
      `missing onCustomEditor:${CHART_VIEW_TYPE}`,
    );
    for (const id of EXPECTED_COMMANDS) {
      assert.ok(
        events.includes(`onCommand:${id}`),
        `missing onCommand activation for ${id}`,
      );
    }
    for (const event of KEPT_ACTIVATION_ONLY) {
      assert.ok(events.includes(event), `missing kept activation event ${event}`);
    }
    for (const glob of EXPECTED_WORKSPACE_CONTAINS) {
      assert.ok(events.includes(glob), `missing activationEvent ${glob}`);
    }
    assert.deepStrictEqual(
      [...events].sort(),
      [
        ...EXPECTED_COMMANDS.map((id) => `onCommand:${id}`),
        ...KEPT_ACTIVATION_ONLY,
        `onCustomEditor:${CHART_VIEW_TYPE}`,
        'onDebug:axis-bar',
        ...EXPECTED_ON_VIEWS,
        ...EXPECTED_ON_LANGUAGES,
        ...EXPECTED_WORKSPACE_CONTAINS,
      ].sort(),
      'activationEvents inventory drifted',
    );
  });

  test('contributes customEditors axis.chart for *.axis.json (KD-4)', () => {
    assert.strictEqual(CHART_VIEW_TYPE, 'axis.chart');
    const editors = pkg.contributes?.customEditors ?? [];
    assert.strictEqual(editors.length, EXPECTED_CUSTOM_EDITORS.length);
    for (const expected of EXPECTED_CUSTOM_EDITORS) {
      const found = editors.find((e) => e.viewType === expected.viewType);
      assert.ok(found, `missing customEditor ${expected.viewType}`);
      assert.strictEqual(found?.displayName, expected.displayName);
      assert.strictEqual(found?.priority, 'default');
      const patterns = (found?.selector ?? []).map((s) => s.filenamePattern);
      assert.deepStrictEqual(
        patterns,
        [expected.filenamePattern],
        `${expected.viewType} selector must be exactly ${expected.filenamePattern}`,
      );
    }
  });

  test('desk + axisPanel, no studio views, 13 LM tools, no MCP/chatParticipants', () => {
    const containers = pkg.contributes?.viewsContainers;
    assert.deepStrictEqual(
      (containers?.activitybar ?? []).map((entry) => ({
        id: entry.id,
        title: entry.title,
        icon: entry.icon,
      })),
      [{ id: 'axis', title: 'AXIS', icon: 'media/axis-activity.svg' }],
    );
    assert.deepStrictEqual(
      (containers?.panel ?? []).map((entry) => ({
        id: entry.id,
        title: entry.title,
        icon: entry.icon,
      })),
      [{ id: 'axisPanel', title: 'AXIS', icon: 'media/axis-panel.svg' }],
    );
    assert.ok(
      fs.existsSync(path.resolve(__dirname, '../../media/axis-activity.svg')),
      'activity bar icon missing',
    );
    assert.ok(
      fs.existsSync(path.resolve(__dirname, '../../media/axis-panel.svg')),
      'panel icon missing',
    );
    const views = pkg.contributes?.views ?? {};
    assert.deepStrictEqual(Object.keys(views), ['axis', 'axisPanel']);
    assert.deepStrictEqual(
      (views.axis ?? []).map((view) => view.id),
      ['axis.desk'],
    );
    assert.strictEqual(views.axis?.[0]?.type, 'webview');
    assert.strictEqual(views.axis?.[0]?.name, 'Chart');
    assert.deepStrictEqual(
      (views.axisPanel ?? []).map((view) => view.id),
      ['axis.strategy', 'axis.logs', 'axis.glyphs', 'axis.colors'],
    );
    const ids = Object.values(views)
      .flat()
      .map((view) => view.id);
    for (const forbidden of FORBIDDEN_VIEWS) {
      assert.ok(!ids.includes(forbidden), `studio view must stay out: ${forbidden}`);
    }
    const asRecord = pkg.contributes as Record<string, unknown> | undefined;
    assert.strictEqual(asRecord?.mcpServerDefinitionProviders, undefined);
    assert.strictEqual(asRecord?.chatParticipants, undefined);
    assert.strictEqual(asRecord?.languageModelToolSets, undefined);
    assert.strictEqual(asRecord?.chatAgents, undefined);
    const lmTools = (asRecord?.languageModelTools ?? []) as Array<{ name?: string }>;
    const lmNames = lmTools.map((t) => t.name);
    for (const name of EXPECTED_LM_TOOLS) {
      assert.ok(lmNames.includes(name), `missing languageModelTool ${name}`);
    }
    assert.deepStrictEqual(
      lmNames,
      [...EXPECTED_LM_TOOLS],
      'languageModelTools inventory drifted',
    );
    assert.ok(lmNames.includes('axis_compare_engines'));
    assert.ok(lmNames.includes('axis_inspect_trade'));
    assert.strictEqual(lmNames.length, 13);
    assert.deepStrictEqual(
      lmTools,
      [...LM_TOOL_CONTRIBUTES],
      'languageModelTools fields drifted from LM_TOOL_CONTRIBUTES',
    );
    assert.ok(
      fs.existsSync(path.resolve(__dirname, '../../media/agent/axis-ecosystem.md')),
      'agent knowledge pack missing (Docs-owned path)',
    );
    assert.ok(
      fs.existsSync(path.resolve(__dirname, '../../media/agent/pine-v6-oop.md')),
      'pine-v6-oop knowledge pack missing (Docs-owned path)',
    );
  });

  test('contributes expected commands (lightweight inventory)', () => {
    const commandIds = (pkg.contributes?.commands ?? []).map((c) => c.command);
    for (const id of EXPECTED_COMMANDS) {
      assert.ok(commandIds.includes(id), `Missing command: ${id}`);
    }
    assert.deepStrictEqual(
      [...commandIds].sort(),
      [...EXPECTED_COMMANDS].sort(),
      'command inventory drifted — update test when intentionally expanding contributes',
    );
  });

  test('contributes only allowed settings (no SecretStorage keys as config)', () => {
    const configuration = Array.isArray(pkg.contributes?.configuration)
      ? pkg.contributes.configuration
      : pkg.contributes?.configuration
        ? [pkg.contributes.configuration]
        : [];
    const settings = configuration.flatMap((group) => Object.keys(group.properties ?? {}));
    for (const key of EXPECTED_SETTINGS) {
      assert.ok(settings.includes(key), `Missing setting: ${key}`);
    }
    for (const key of FORBIDDEN_SETTINGS) {
      assert.ok(
        !settings.includes(key),
        `${key} must not be a configuration property — use axis.secrets.* → SecretStorage`,
      );
    }
    assert.deepStrictEqual(
      [...settings].sort(),
      [...EXPECTED_SETTINGS].sort(),
      'setting inventory drifted',
    );

    // Core six carry Settings-UI order + tags, and orders stay unique.
    const props = Object.assign(
      {},
      ...configuration.map((group) => group.properties ?? {}),
    ) as Record<string, { order?: number; tags?: string[] }>;
    const seenOrders = new Set<number>();
    for (const [key, order] of Object.entries(CORE_ORDERED_SETTINGS)) {
      const prop = props[key];
      assert.ok(prop, `missing core setting ${key}`);
      assert.strictEqual(prop.order, order, `${key} order drifted`);
      assert.ok(
        Array.isArray(prop.tags) && prop.tags.length > 0,
        `${key} needs non-empty tags`,
      );
      assert.ok(!seenOrders.has(order), `duplicate settings order ${order}`);
      seenOrders.add(order);
    }
  });

  test('contributes keys stay on the lightweight allowlist', () => {
    const keys = Object.keys(pkg.contributes ?? {});
    for (const key of keys) {
      assert.ok(
        ALLOWED_CONTRIBUTE_KEYS.has(key),
        `unexpected contributes.${key} — allowed: ${[...ALLOWED_CONTRIBUTE_KEYS].join('/')}`,
      );
    }
  });

  test('contributes HOOX AXIS dark and light themes', () => {
    const themes = (
      pkg.contributes as {
        themes?: Array<{ label?: string; uiTheme?: string; path?: string }>;
      }
    )?.themes ?? [];
    assert.deepStrictEqual(
      themes.map((theme) => ({ label: theme.label, uiTheme: theme.uiTheme, path: theme.path })),
      [
        {
          label: 'HOOX AXIS',
          uiTheme: 'vs-dark',
          path: './themes/hoox-axis-dark-color-theme.json',
        },
        {
          label: 'HOOX AXIS Light',
          uiTheme: 'vs',
          path: './themes/hoox-axis-light-color-theme.json',
        },
      ],
    );
  });

  test('keybindings cover run/stop and post preview', () => {
    const keybindings = (
      pkg.contributes as {
        keybindings?: Array<{ command: string; key?: string; mac?: string; when?: string }>;
      }
    )?.keybindings ?? [];
    // Two extra entries: Ctrl+Enter also runs/stops when the chart is focused
    // (custom editors have no activeTextEditor, so the command resolves the chart).
    assert.strictEqual(keybindings.length, EXPECTED_KEYBINDINGS.length + 2);
    for (const expected of EXPECTED_KEYBINDINGS) {
      const found = keybindings.find((k) => k.command === expected.command);
      assert.ok(found, `missing keybinding for ${expected.command}`);
      assert.strictEqual(found?.key, expected.key);
      assert.strictEqual(found?.mac, expected.mac);
      for (const fragment of expected.whenIncludes) {
        assert.ok(
          found?.when?.includes(fragment),
          `${expected.command} when must include ${fragment}`,
        );
      }
    }
    for (const command of ['axis.runScript', 'axis.stopRun']) {
      const chartEntry = keybindings.find(
        (k) => k.command === command && k.when?.includes('activeCustomEditorId == axis.chart'),
      );
      assert.ok(chartEntry, `${command} must also bind Ctrl+Enter on the chart`);
    }
  });

  test('editor/title menu includes runScript and stopRun for pinescript', () => {
    const menus = (pkg.contributes as { menus?: Record<string, Array<{ command: string; when?: string }>> })
      ?.menus;
    const title = menus?.['editor/title'] ?? [];
    const run = title.find((e) => e.command === 'axis.runScript');
    assert.ok(run, 'editor/title must contribute axis.runScript');
    assert.ok(run?.when?.includes('!axis.run.running'));
    const stop = title.find((e) => e.command === 'axis.stopRun');
    assert.ok(stop, 'editor/title must contribute axis.stopRun');
    assert.ok(stop?.when?.includes('axis.run.running'));
    const profiler = title.find((e) => e.command === 'axis.profiler.toggle');
    assert.ok(profiler, 'editor/title must contribute axis.profiler.toggle');
    assert.ok(profiler?.when?.includes('pinescript'));
  });

  test('context menus cover editor, explorer, and the AXIS desk title', () => {
    const menus = (
      pkg.contributes as {
        menus?: Record<string, Array<{ command: string; when?: string }>>;
      }
    )?.menus;
    const editorCtx = menus?.['editor/context'] ?? [];
    assert.ok(
      editorCtx.some(
        (e) =>
          e.command === 'axis.runScript' &&
          Boolean(e.when?.includes('pinescript') && e.when.includes('.pyne')),
      ),
      'editor/context runScript',
    );
    const explorer = menus?.['explorer/context'] ?? [];
    assert.ok(
      explorer.some(
        (e) =>
          e.command === 'axis.runScript' &&
          Boolean(e.when?.includes('pinescript') && e.when.includes('.pyne')),
      ),
      'explorer/context runScript',
    );
    const viewTitle = menus?.['view/title'] ?? [];
    assert.ok(
      viewTitle.some(
        (entry) => entry.command === 'axis.runScript' && entry.when?.includes('view == axis.desk'),
      ),
      'view/title runScript for the AXIS desk',
    );
    assert.ok(
      viewTitle.some(
        (entry) => entry.command === 'axis.stopRun' && entry.when?.includes('axis.run.running'),
      ),
      'view/title stopRun while a run is going',
    );
    assert.ok(
      viewTitle.some(
        (entry) =>
          entry.command === 'axis.logs.clear' && entry.when?.includes('view == axis.logs'),
      ),
      'view/title logs.clear for AXIS Logs',
    );
    assert.ok(
      viewTitle.some(
        (entry) =>
          entry.command === 'axis.strategy.copyCsv' &&
          entry.when?.includes('view == axis.strategy'),
      ),
      'view/title strategy.copyCsv for AXIS Strategy',
    );
    assert.ok(
      viewTitle.every((entry) => /view == axis\.(desk|logs|strategy)/.test(entry.when ?? '')),
      'view/title entries stay on desk / logs / strategy',
    );
    assert.strictEqual(menus?.['view/item/context'], undefined);
    assert.strictEqual(menus?.['webview/context'], undefined);
  });

  test('contributes the post language with grammar, snippets, and icon', () => {
    const raw = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8')) as {
      contributes?: {
        languages?: Array<{
          id: string;
          aliases?: string[];
          extensions?: string[];
          /** VS Code 1.95 requires a light/dark object, not a bare string. */
          icon?: string | { light?: string; dark?: string };
          configuration?: string;
        }>;
        grammars?: Array<{ language: string; scopeName: string; path: string }>;
        snippets?: Array<{ language: string; path: string }>;
        configurationDefaults?: Record<string, Record<string, unknown>>;
      };
    };
    const post = raw.contributes?.languages?.find((l) => l.id === 'post');
    assert.ok(post, 'languages must contribute the post language');
    assert.deepStrictEqual(post.aliases, ['AXIS Post', 'Post']);
    assert.deepStrictEqual(post.extensions, ['.post', '.tvpost']);
    const root = path.resolve(__dirname, '../..');
    const iconPaths =
      typeof post.icon === 'string'
        ? [post.icon]
        : [post.icon?.light, post.icon?.dark].filter((value): value is string => !!value);
    assert.ok(iconPaths.length > 0, 'post icon missing');
    for (const iconPath of iconPaths) {
      assert.ok(fs.existsSync(path.join(root, iconPath)), `post icon missing: ${iconPath}`);
    }
    assert.ok(
      post.configuration && fs.existsSync(path.join(root, post.configuration)),
      'language-configuration.json missing',
    );
    const grammar = raw.contributes?.grammars?.find((g) => g.language === 'post');
    assert.ok(grammar, 'grammar for post missing');
    assert.strictEqual(grammar?.scopeName, 'source.post');
    const grammarPath = grammar ? path.join(root, grammar.path) : '';
    assert.ok(fs.existsSync(grammarPath), 'grammar file missing');
    const grammarJson = JSON.parse(fs.readFileSync(grammarPath, 'utf8')) as {
      scopeName: string;
      repository: Record<string, unknown>;
    };
    assert.strictEqual(grammarJson.scopeName, 'source.post');
    assert.ok(grammarJson.repository['pine-block'], 'pine block rule missing');
    const snippets = raw.contributes?.snippets?.find((s) => s.language === 'post');
    assert.ok(snippets, 'snippets for post missing');
    assert.ok(fs.existsSync(path.join(root, snippets.path)), 'snippets file missing');
    assert.strictEqual(raw.contributes?.configurationDefaults?.['[post]']?.['editor.wordWrap'], 'on');
  });

  test('commandPalette includes axis.runScriptSilent for pinescript', () => {
    const menus = (pkg.contributes as { menus?: Record<string, Array<{ command: string; when?: string }>> })
      ?.menus;
    const palette = menus?.commandPalette ?? [];
    const silent = palette.find((e) => e.command === 'axis.runScriptSilent');
    assert.ok(silent, 'commandPalette must contribute axis.runScriptSilent');
    assert.ok(silent?.when?.includes('pinescript'));
    assert.ok(silent?.when?.includes('.pyne'));
    const show = palette.find((e) => e.command === 'axis.showRunOutput');
    assert.ok(show, 'commandPalette must contribute axis.showRunOutput');
  });
});

type ChartTabLocation = { tab: vscode.Tab; viewColumn: vscode.ViewColumn };

function chartTabLocations(): ChartTabLocation[] {
  return vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs
      .filter((tab) => (tab.input as { viewType?: string })?.viewType === CHART_VIEW_TYPE)
      .map((tab) => ({ tab, viewColumn: group.viewColumn })),
  );
}

function tabUriString(tab: vscode.Tab): string | undefined {
  return (tab.input as { uri?: vscode.Uri })?.uri?.toString();
}

async function closeChartTabs(): Promise<void> {
  for (const location of chartTabLocations()) {
    await vscode.window.tabGroups.close(location.tab);
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}

/** Open the chart for `pine` and leave the chart custom editor focused (no text editor). */
async function focusChartOnly(pine: string): Promise<string> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(pine));
  await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
  // Fixture setup: create the chart JSON the way Run Script would, then open it
  // directly. Open-on-run is covered by the Run Script tab tests.
  const chartPath = chartPathForPine(pine, 'tmp');
  assert.ok(chartPath, 'tmp chart path must resolve');
  if (!fs.existsSync(chartPath)) {
    const plan = planChartOpen({
      pinePath: pine,
      pineFileName: path.basename(pine),
      chartExists: false,
      chartPath,
    });
    assert.ok(plan.ok, 'chart plan must succeed');
    if (plan.ok && plan.writeBytes) {
      fs.mkdirSync(path.dirname(chartPath), { recursive: true });
      fs.writeFileSync(chartPath, plan.writeBytes);
    }
  }
  await vscode.commands.executeCommand(
    'vscode.openWith',
    vscode.Uri.file(chartPath),
    CHART_VIEW_TYPE,
    vscode.ViewColumn.Active,
  );
  await new Promise((resolve) => setTimeout(resolve, 600));
  const charts = chartTabLocations();
  assert.strictEqual(charts.length, 1, 'exactly one chart tab must be open');
  const chartUri = charts[0] ? tabUriString(charts[0].tab) : undefined;
  assert.ok(chartUri, 'chart tab must expose a URI');
  // Close the Pine tab so the chart custom editor is the only editor left.
  // A custom editor does not set activeTextEditor; the test harness cannot
  // click the webview to move keyboard focus the way a user does.
  const pineTab = vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .find((tab) => tab.label === path.basename(pine));
  if (pineTab) await vscode.window.tabGroups.close(pineTab);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.strictEqual(
    vscode.window.activeTextEditor,
    undefined,
    'chart tab must be focused for this test',
  );
  return chartUri as string;
}

suite('AXIS IDE Extension Activation', () => {
  test('activates and registers commands including axis.secrets.*', async () => {
    const ext = vscode.extensions.getExtension('hoox-sh.axis-ide');
    assert.ok(ext, 'hoox-sh.axis-ide should load under extensionDevelopmentPath');
    await ext.activate();
    assert.ok(ext.isActive);

    const commands = await vscode.commands.getCommands(true);
    for (const id of EXPECTED_COMMANDS) {
      assert.ok(commands.includes(id), `Command not registered: ${id}`);
    }
    // Palette contribution removed, but the command stays registered for
    // programmatic / LM-tool callers.
    assert.ok(
      commands.includes('axis.secrets.setWorkerKey'),
      'axis.secrets.setWorkerKey must stay registered (palette entry removed, command kept)',
    );

    // Activation is instrumented for the Extension Host profiler.
    const measures = performance.getEntriesByName('axis:activate');
    assert.ok(measures.length >= 1, 'axis:activate performance measure missing');
    assert.ok(measures[0]?.duration >= 0, 'axis:activate measure must carry a duration');
  });

  test('post language actually registers for .post files', async () => {
    // The manifest test only reads package.json. VS Code silently rejects a
    // language contribution when its schema is wrong (e.g. a string icon in
    // 1.95), which leaves .post files as plaintext. Open a real file.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axis-post-'));
    const file = path.join(dir, 'audit.post');
    fs.writeFileSync(file, '[b]hi[/b]');
    try {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      assert.strictEqual(doc.languageId, 'post');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    // Provider selectors must cover remote workspaces: extensionKind
    // `workspace` runs the extension on the remote host, where open files
    // carry the vscode-remote scheme.
    const schemes = POST_LANGUAGE_SELECTOR.map((entry) => entry.scheme);
    assert.ok(
      schemes.includes('file') && schemes.includes('untitled'),
      'post providers must cover file and untitled documents',
    );
    assert.ok(
      schemes.includes('vscode-remote'),
      'post providers must cover remote workspaces (vscode-remote)',
    );
  });

  test('axis.runScript without active Pine returns clear error (no await UI)', async () => {
    const result = await vscode.commands.executeCommand('axis.runScript');
    assert.strictEqual(result, RUN_NO_PINE_MESSAGE);
  });

  test('axis.runScript opens the chart as a tab in the script group', async () => {
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    await closeChartTabs();
    // Remove tmp charts from earlier runs so the legacy fallback cannot mask
    // the new readable `<hash>/<stem>.axis.json` layout.
    for (const candidate of [chartPathForPine(pine, 'tmp'), legacyChartPathForPine(pine)]) {
      if (candidate) fs.rmSync(candidate, { force: true });
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(pine));
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
    const config = vscode.workspace.getConfiguration('axis.engine');
    const previousMode = config.get<string>('mode');
    const previousAllowPyodide = config.get<boolean>('allowPyodide');
    await config.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', false, vscode.ConfigurationTarget.Global);
    try {
      const result = await vscode.commands.executeCommand('axis.runScript');
      assert.notStrictEqual(result, RUN_NO_PINE_MESSAGE);
      await new Promise((resolve) => setTimeout(resolve, 600));

      const groups = vscode.window.tabGroups.all;
      const pineGroup = groups.find((group) =>
        group.tabs.some((tab) => tab.label === path.basename(pine)),
      );
      const chartGroup = groups.find((group) =>
        group.tabs.some((tab) => {
          const input = tab.input as { viewType?: string };
          return input?.viewType === CHART_VIEW_TYPE;
        }),
      );
      assert.ok(pineGroup, 'Pine tab must stay open');
      assert.ok(chartGroup, 'chart tab must open');
      assert.strictEqual(
        pineGroup?.viewColumn,
        chartGroup?.viewColumn,
        'chart must open as a tab in the script group, never a split',
      );
      const chartTab = chartGroup?.tabs.find(
        (tab) => (tab.input as { viewType?: string })?.viewType === CHART_VIEW_TYPE,
      );
      assert.ok(chartTab?.label.includes('orb'), 'chart tab should name the script stem');
      assert.ok(
        !/[0-9a-f]{10}/.test(chartTab?.label ?? ''),
        'chart tab should not show the tmp hash',
      );
    } finally {
      await config.update('mode', previousMode, vscode.ConfigurationTarget.Global);
      await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    }
  });

  test('axis.runScript from the script reveals the chart tab in the same group', async () => {
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(pine));
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
    // Let the previous test's chart finish resolving before the run; the
    // custom editor is async and can otherwise race the focus assertion.
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(
      vscode.window.activeTextEditor?.document.uri.fsPath,
      pine,
      'Pine editor must be focused before the run',
    );

    const config = vscode.workspace.getConfiguration('axis.engine');
    const previousMode = config.get<string>('mode');
    const previousAllowPyodide = config.get<boolean>('allowPyodide');
    await config.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', false, vscode.ConfigurationTarget.Global);
    try {
      const result = await vscode.commands.executeCommand('axis.runScript');
      assert.notStrictEqual(result, RUN_NO_PINE_MESSAGE);
      await new Promise((resolve) => setTimeout(resolve, 300));
      // The run reveals the chart tab; a custom editor has no activeTextEditor.
      assert.strictEqual(
        vscode.window.activeTextEditor,
        undefined,
        'the run must reveal the chart tab',
      );
      const groups = vscode.window.tabGroups.all;
      const pineGroup = groups.find((group) =>
        group.tabs.some((tab) => tab.label === path.basename(pine)),
      );
      const chartGroup = groups.find((group) =>
        group.tabs.some((tab) => {
          const input = tab.input as { viewType?: string };
          return input?.viewType === CHART_VIEW_TYPE;
        }),
      );
      assert.ok(pineGroup && chartGroup, 'script and chart tabs must both be open');
      assert.strictEqual(
        pineGroup?.viewColumn,
        chartGroup?.viewColumn,
        'the run must not create a split',
      );
      const active = vscode.window.tabGroups.activeTabGroup.activeTab;
      assert.strictEqual(
        (active?.input as { viewType?: string })?.viewType,
        CHART_VIEW_TYPE,
        'the chart tab must be active after the run',
      );
    } finally {
      await config.update('mode', previousMode, vscode.ConfigurationTarget.Global);
      await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    }
  });

  test('axis.runScript from a focused chart resolves the chart script', async () => {
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    await focusChartOnly(pine);

    const config = vscode.workspace.getConfiguration('axis.engine');
    const previousMode = config.get<string>('mode');
    const previousAllowPyodide = config.get<boolean>('allowPyodide');
    await config.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', false, vscode.ConfigurationTarget.Global);
    try {
      const result = await vscode.commands.executeCommand('axis.runScript');
      assert.notStrictEqual(result, RUN_NO_PINE_MESSAGE);
      assert.ok(typeof result === 'string' && result.length > 0);
    } finally {
      await config.update('mode', previousMode, vscode.ConfigurationTarget.Global);
      await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    }
  });

  test('axis.runScript reuses the open chart tab (no duplicate tab)', async () => {
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    await closeChartTabs();
    for (const candidate of [chartPathForPine(pine, 'tmp'), legacyChartPathForPine(pine)]) {
      if (candidate) fs.rmSync(candidate, { force: true });
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(pine));
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
    const config = vscode.workspace.getConfiguration('axis.engine');
    const previousMode = config.get<string>('mode');
    const previousAllowPyodide = config.get<boolean>('allowPyodide');
    await config.update('mode', 'pyodide', vscode.ConfigurationTarget.Global);
    await config.update('allowPyodide', false, vscode.ConfigurationTarget.Global);
    try {
      await vscode.commands.executeCommand('axis.runScript');
      await new Promise((resolve) => setTimeout(resolve, 600));

      const first = chartTabLocations();
      assert.strictEqual(first.length, 1, 'one chart tab after the first run');
      const firstColumn = first[0]?.viewColumn;
      const firstUri = first[0] ? tabUriString(first[0].tab) : undefined;
      assert.ok(firstColumn !== undefined && firstUri, 'first chart must have a column and URI');

      await vscode.commands.executeCommand('axis.runScript');
      await new Promise((resolve) => setTimeout(resolve, 600));

      const second = chartTabLocations();
      assert.strictEqual(second.length, 1, 'a second run must not duplicate the chart tab');
      assert.strictEqual(second[0]?.viewColumn, firstColumn, 'the chart must stay in its column');
      assert.strictEqual(
        second[0] ? tabUriString(second[0].tab) : undefined,
        firstUri,
        'the second run must target the same chart file',
      );
    } finally {
      await config.update('mode', previousMode, vscode.ConfigurationTarget.Global);
      await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    }
  });

  test('axis.compareEngines on a focused chart resolves the chart script', async () => {
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    await focusChartOnly(pine);

    const config = vscode.workspace.getConfiguration('axis.engine');
    const previousAllowPyodide = config.get<boolean>('allowPyodide');
    await config.update('allowPyodide', false, vscode.ConfigurationTarget.Global);
    // No local engine is provisioned in the test workspace, so pickComparePair
    // has no second engine to compare.
    try {
      const result = (await vscode.commands.executeCommand('axis.compareEngines')) as {
        ok?: boolean;
        error?: string;
      };
      assert.notStrictEqual(result.error, RUN_NO_PINE_MESSAGE);
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error, COMPARE_NO_PAIR_ERROR);
    } finally {
      await config.update('allowPyodide', previousAllowPyodide, vscode.ConfigurationTarget.Global);
    }
  });

  test('Pick Data resolves a focused chart as the target (no activeTextEditor)', async () => {
    // VS Code 1.102's quick-input widget is not drivable through
    // `vscode.commands` from a test (accept commands resolve but never
    // submit headlessly), so the wizard itself cannot be walked from
    // Electron. What the wizard's first step consumes is the target
    // resolution — that is what previously fell through to "no Pine
    // editor" / defaults-only. Lock it here against real tab state; the
    // prompt -> persist -> apply chain stays covered by the 100%-covered
    // pure helpers (planDataPickPersist / applyDataPickToDoc) plus the
    // focused-chart run and compare tests.
    const pine = path.resolve(__dirname, '../../fixtures/orb.pine');
    const chartUri = await focusChartOnly(pine);

    const focused = vscode.window.tabGroups.activeTabGroup.activeTab;
    const input = (focused?.input as { viewType?: string; uri?: vscode.Uri }) ?? {};
    assert.strictEqual(input.viewType, CHART_VIEW_TYPE, 'the focused tab must be the chart');
    assert.strictEqual(vscode.window.activeTextEditor, undefined);

    const target = resolvePickDataTarget({
      activeEditor: undefined,
      activeChart: { scheme: input.uri?.scheme, fsPath: input.uri?.fsPath },
    });
    assert.strictEqual(target.kind, 'chart', 'a focused chart must be the pick target');
    if (target.kind === 'chart') {
      assert.strictEqual(
        vscode.Uri.file(target.chartPath).toString(),
        chartUri,
        'the pick target must be the focused chart document',
      );
    }
  });

  test('default axis.chart.useMockBars is true (Sample candles for Marketplace)', () => {
    const config = vscode.workspace.getConfiguration('axis.chart');
    assert.strictEqual(config.get('useMockBars'), true);
  });

  test('default axis.profiler.enabled is false (opt-in profiler)', () => {
    const config = vscode.workspace.getConfiguration('axis.profiler');
    assert.strictEqual(config.get('enabled'), false);
  });

  test('default axis.chart.location is tmp with tmp/file enum', () => {
    const config = vscode.workspace.getConfiguration('axis.chart');
    assert.strictEqual(config.get('location'), 'tmp');
    const cfg = (
      pkg as {
        contributes?: {
          configuration?: Array<{ properties?: Record<string, { enum?: string[]; default?: unknown }> }>;
        };
      }
    ).contributes?.configuration;
    const prop = cfg?.[0]?.properties?.['axis.chart.location'];
    assert.deepStrictEqual(prop?.enum, ['tmp', 'file']);
    assert.strictEqual(prop?.default, 'tmp');
  });

  test('axis.datafeed.source is not contributed', () => {
    const source = (
      pkg as {
        contributes?: {
          configuration?: Array<{
            properties?: Record<string, { enum?: string[]; default?: unknown }>;
          }>;
        };
      }
    ).contributes?.configuration
      ?.map((b) => b.properties?.['axis.datafeed.source'])
      .find(Boolean);
    assert.strictEqual(source, undefined);
  });

  test('default axis.datafeed.exchange is bybit (coinbase selectable)', () => {
    const config = vscode.workspace.getConfiguration('axis.datafeed');
    assert.strictEqual(config.get('exchange'), 'bybit');
    const prop = (
      pkg as {
        contributes?: {
          configuration?: Array<{
            properties?: Record<string, { enum?: string[] }>;
          }>;
        };
      }
    ).contributes?.configuration
      ?.map((b) => b.properties?.['axis.datafeed.exchange'])
      .find(Boolean);
    assert.deepStrictEqual(prop?.enum, ['coinbase', 'bybit']);
  });

  test('default axis.engine.endpoint / allowRemoteEndpoint', () => {
    const config = vscode.workspace.getConfiguration('axis.engine');
    assert.strictEqual(config.get('endpoint'), 'https://pynescript.online');
    assert.strictEqual(config.get('allowRemoteEndpoint'), false);
  });

  test('capabilities declare untrusted and virtual workspaces unsupported', () => {
    const caps = (
      pkg as {
        capabilities?: {
          untrustedWorkspaces?: { supported?: boolean };
          virtualWorkspaces?: { supported?: boolean };
        };
      }
    ).capabilities;
    assert.strictEqual(caps?.untrustedWorkspaces?.supported, false);
    assert.strictEqual(caps?.virtualWorkspaces?.supported, false);
  });

  test('axis.engine.allowRemoteEndpoint is application-scoped (not workspace)', () => {
    const configuration = Array.isArray(pkg.contributes?.configuration)
      ? pkg.contributes.configuration
      : pkg.contributes?.configuration
        ? [pkg.contributes.configuration]
        : [];
    const props = configuration.flatMap((group) =>
      Object.entries(group.properties ?? {}),
    );
    const entry = props.find(([key]) => key === 'axis.engine.allowRemoteEndpoint');
    assert.ok(entry, 'missing axis.engine.allowRemoteEndpoint');
    const meta = entry?.[1] as { scope?: string; default?: boolean };
    assert.strictEqual(meta.scope, 'application');
    assert.strictEqual(meta.default, false);
  });

  test('axis.engine.allowPyodide defaults true (Wave 1)', () => {
    const configuration = Array.isArray(pkg.contributes?.configuration)
      ? pkg.contributes.configuration
      : pkg.contributes?.configuration
        ? [pkg.contributes.configuration]
        : [];
    const props = configuration.flatMap((group) => Object.entries(group.properties ?? {}));
    const entry = props.find(([key]) => key === 'axis.engine.allowPyodide');
    assert.ok(entry, 'missing axis.engine.allowPyodide');
    const meta = entry?.[1] as { default?: boolean };
    assert.strictEqual(meta.default, true);
  });

  test('walkthrough axis.firstPlot ships fixtures', () => {
    const walks = (
      pkg.contributes as {
        walkthroughs?: Array<{
          id: string;
          description?: string;
          steps?: Array<{ id: string; description?: string }>;
        }>;
      }
    )?.walkthroughs ?? [];
    const first = walks.find((w) => w.id === 'axis.firstPlot');
    assert.ok(first, 'missing walkthrough axis.firstPlot');
    assert.ok(first?.steps?.some((s) => s.id === 'axis.firstPlot.open'));
    assert.ok(first?.steps?.some((s) => s.id === 'axis.firstPlot.run'));
    assert.ok(first?.steps?.some((s) => s.id === 'axis.firstPlot.local'));
    assert.match(String(first?.description ?? ''), /Sample|CSV|bars/i);
    const openStep = first?.steps?.find((s) => s.id === 'axis.firstPlot.open');
    assert.match(String(openStep?.description ?? ''), /Pick Data|Sample|CSV/i);
    const root = path.resolve(__dirname, '../../');
    assert.ok(fs.existsSync(path.join(root, 'fixtures', 'orb.pine')));
    assert.ok(fs.existsSync(path.join(root, 'fixtures', 'orb.axis.json')));
    assert.ok(fs.existsSync(path.join(root, 'fixtures', 'sample-bars.csv')));
    assert.ok(fs.existsSync(path.join(root, 'media', 'walkthrough-first-plot.md')));
    assert.ok(fs.existsSync(path.join(root, 'media', 'walkthrough-local-engine.md')));
    const walkMd = fs.readFileSync(path.join(root, 'media', 'walkthrough-first-plot.md'), 'utf8');
    assert.match(walkMd, /Sample candles/i);
    assert.match(walkMd, /Pick Data/i);
    const orb = JSON.parse(
      fs.readFileSync(path.join(root, 'fixtures', 'orb.axis.json'), 'utf8'),
    ) as { barsPath?: string };
    assert.strictEqual(orb.barsPath, 'sample-bars.csv');
  });

  test('walkthrough/examples *.axis.json engine matches hosted default (server)', () => {
    const root = path.resolve(__dirname, '../../');
    const paths = [
      path.join(root, 'fixtures', 'orb.axis.json'),
      path.join(root, 'fixtures', 'sample.axis.json'),
      path.join(root, 'examples', 'sma.axis.json'),
      path.join(root, 'examples', 'strategy.axis.json'),
    ];
    for (const p of paths) {
      assert.ok(fs.existsSync(p), `missing ${p}`);
      const doc = JSON.parse(fs.readFileSync(p, 'utf8')) as { engine?: string };
      assert.strictEqual(
        doc.engine,
        'server',
        `${path.relative(root, p)} engine must be hosted default "server" (got ${JSON.stringify(doc.engine)})`,
      );
    }
  });

  test('default axis.telemetry.offline is true', () => {
    const config = vscode.workspace.getConfiguration('axis');
    assert.strictEqual(config.get('telemetry.offline'), true);
  });

  test('warns (does not fail) if installed PYNE is older than recommended', () => {
    const pyne = vscode.extensions.getExtension(PYNE_EXT_ID);
    if (!pyne) {
      console.warn(
        `[axis-ide test] ${PYNE_EXT_ID} not present in this run; skip version warn check.`,
      );
      return;
    }
    const ver = String(pyne.packageJSON?.version ?? '');
    if (ver && isVersionOlderThan(ver, PYNE_RECOMMENDED_MIN)) {
      console.warn(
        `[axis-ide test] ${PYNE_EXT_ID} ${ver} < recommended ${PYNE_RECOMMENDED_MIN} (warn only).`,
      );
    }
    // Never hard-fail on PYNE semver — extensionDependencies is id-only.
    assert.ok(true);
  });
});
