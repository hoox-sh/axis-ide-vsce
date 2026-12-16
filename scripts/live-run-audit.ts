// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 only.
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
 * Live-run audit: 20 Pine strategies on live public Bybit bars + hosted PYNE
 * engine, with exact event / pairing / metric / rule verification.
 *
 * Run: bun scripts/live-run-audit.ts
 * Optional: --json=<path> --md=<path>
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BYBIT_KLINE_ORIGIN, fetchBybitBars } from '../src/host/bybit-bars';
import { DEFAULT_ENGINE_ENDPOINT, postEngineRun } from '../src/run/engine-http';
import { extractStrategy } from '../src/run/run-envelope';
import { buildStrategyReport } from '../src/shared/strategy-metrics';
import {
  EXPECTED_STRATEGY_IDS,
  buildStrategyAuditReport,
  loadStrategySpecs,
  referenceFills,
  renderAuditMarkdown,
  summarizeReport,
  type AuditBar,
  type AuditTrade,
  type LiveAuditReport,
  type StrategyAuditReport,
} from './live-run-audit-lib';

const DEFAULT_JSON_PATH = '.oo/plans/live-run-audit-2026-12-16.json';
const DEFAULT_MD_PATH = '.oo/plans/live-run-audit-2026-12-16.md';
const SYMBOL = 'BTC/USDT';
const INTERVAL = '1h';
const BAR_LIMIT = 1000;
const ENGINE_ENDPOINT = DEFAULT_ENGINE_ENDPOINT;
const INITIAL_CAPITAL = 100_000;

function argPath(flag: string, fallback: string): string {
  const found = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return found ? found.slice(flag.length + 1) : fallback;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function eventCounts(events: unknown[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const kind = String((event as { kind?: unknown }).kind ?? 'unknown');
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

async function main(): Promise<number> {
  const jsonPath = argPath('--json', DEFAULT_JSON_PATH);
  const mdPath = argPath('--md', DEFAULT_MD_PATH);

  console.log(`LIVE_RUN_AUDIT fetch bybit ${SYMBOL} ${INTERVAL} limit=${BAR_LIMIT}`);
  const barsResult = await fetchBybitBars({
    symbol: SYMBOL,
    timeframe: INTERVAL,
    limit: BAR_LIMIT,
  });
  if (!barsResult.ok) {
    console.error(`BLOCKED: live venue fetch failed: ${barsResult.error}`);
    return 1;
  }
  const bars = barsResult.bars as AuditBar[];
  if (bars.length < 50) {
    console.error(`BLOCKED: live venue returned only ${bars.length} bars`);
    return 1;
  }
  const barsSha256 = sha256(JSON.stringify(bars));
  const firstBar = bars[0]!;
  const lastBar = bars[bars.length - 1]!;
  console.log(
    `LIVE_RUN_AUDIT bars=${bars.length} window=${new Date(firstBar.time * 1000).toISOString()}..${new Date(lastBar.time * 1000).toISOString()} sha256=${barsSha256}`,
  );

  const catalog = (await Bun.file('media/builtins/catalog.json').json()) as unknown;
  const specs = loadStrategySpecs(catalog);
  if (specs.length !== 20) {
    console.error(`BLOCKED: expected 20 strategy specs, loaded ${specs.length}`);
    return 1;
  }
  const specIds = specs.map((spec) => spec.id);
  for (const expected of EXPECTED_STRATEGY_IDS) {
    if (!specIds.includes(expected)) {
      console.error(`BLOCKED: missing expected strategy ${expected}`);
      return 1;
    }
  }
  if (new Set(specIds).size !== 20) {
    console.error('BLOCKED: duplicate strategy ids in audit set');
    return 1;
  }

  const strategies: StrategyAuditReport[] = [];
  for (const spec of specs) {
    process.stdout.write(`LIVE_RUN_AUDIT run ${spec.id} ... `);
    const result = await postEngineRun({
      endpoint: ENGINE_ENDPOINT,
      script: spec.script,
      bars,
      mode: 'auto',
      symbol: SYMBOL,
      timeframe: INTERVAL,
      allowRemote: true,
    });
    if (result.status !== 'success') {
      console.log('FAIL');
      console.error(
        `BLOCKED: live engine run failed for ${spec.id}: ${result.error ?? 'unknown error'} (http ${result.httpStatus ?? 'n/a'})`,
      );
      return 1;
    }
    const raw =
      result.raw && typeof result.raw === 'object'
        ? (result.raw as Record<string, unknown>)
        : {};
    const rawEvents = Array.isArray(raw.events) ? raw.events : [];
    const extracted = extractStrategy(raw);
    const trades = (extracted?.trades ?? []) as AuditTrade[];
    const extensionReport = buildStrategyReport({
      trades,
      equity: extracted?.equity,
      stats: extracted?.stats,
    });
    const reference = referenceFills(spec.id, bars);
    const rawMeta =
      raw.meta && typeof raw.meta === 'object' ? (raw.meta as Record<string, unknown>) : {};
    const stats = extracted?.stats ?? { trades: 0, entries: 0, exits: 0 };
    const audit = buildStrategyAuditReport({
      id: spec.id,
      title: spec.title,
      source: spec.source,
      rule: spec.rule,
      bars,
      engine: {
        status: result.status,
        httpStatus: result.httpStatus ?? null,
        ms: finiteNumber(result.meta?.ms),
        runId: stringOrNull(raw.run_id),
        scriptId: stringOrNull(raw.script_id),
        scriptName: stringOrNull(result.scriptName ?? raw.script_name),
        scriptType: stringOrNull(result.scriptType ?? rawMeta.script_type),
        eventCounts: eventCounts(rawEvents),
        seriesKeys: raw.series && typeof raw.series === 'object' ? Object.keys(raw.series) : [],
        stats: {
          trades: stats.trades,
          entries: stats.entries,
          exits: stats.exits,
        },
      },
      trades,
      extensionReport,
      reference,
      rawEventsHash: sha256(JSON.stringify(rawEvents)),
    });
    strategies.push(audit);
    console.log(
      `${audit.status} entries=${audit.entries} exits=${audit.exits} closed=${audit.closedTrades} mismatches=${audit.mismatches.length}`,
    );
    if (audit.status === 'FAIL') {
      for (const mismatch of audit.mismatches.slice(0, 5)) {
        console.log(`  [${mismatch.check}] ${mismatch.message}`);
      }
    }
  }

  const summary = summarizeReport(strategies);
  const report: LiveAuditReport = {
    schema: 'axis.live-run-audit.v1',
    generatedAt: new Date().toISOString(),
    metadata: {
      exchange: 'bybit',
      venueUrl: barsResult.endpoint || BYBIT_KLINE_ORIGIN,
      symbol: SYMBOL,
      interval: INTERVAL,
      barCount: bars.length,
      window: {
        startTime: firstBar.time,
        endTime: lastBar.time,
        startIso: new Date(firstBar.time * 1000).toISOString(),
        endIso: new Date(lastBar.time * 1000).toISOString(),
      },
      barsSha256,
      engineEndpoint: ENGINE_ENDPOINT,
      engineClientHeader: 'X-AXIS-Client: ide',
      engineMode: 'auto',
      initialCapital: INITIAL_CAPITAL,
      commissionAssumption: '0 (no commission configured; engine default none)',
      fillRule:
        'Market entries/closes/reversals/close_all fill at the next bar open; strategy.exit stop/limit brackets fill at the trigger price clamped by the bar open on a gap (engine pending-order rule).',
      ruleSemantics:
        'Independent references implement Pine/PYNE documented ta.* contracts (population stdev, Wilder RMA/ATR/RSI, pivotlow left-tie/right-strict; PYNE ta.supertrend is the documented simplified mid ± factor·ATR form, not the TV final-band ratchet).',
    },
    strategies,
    summary,
  };

  await mkdir(dirname(jsonPath), { recursive: true });
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await mkdir(dirname(mdPath), { recursive: true });
  await writeFile(mdPath, renderAuditMarkdown(report, jsonPath), 'utf8');

  console.log('');
  for (const strategy of strategies) {
    const net = strategy.metrics.netProfit;
    const wr = strategy.metrics.winRate;
    const pf = strategy.metrics.profitFactorInfinite
      ? 'inf'
      : strategy.metrics.profitFactor === null
        ? 'n/a'
        : strategy.metrics.profitFactor.toFixed(4);
    console.log(
      `${strategy.status} ${strategy.id} entries=${strategy.entries} exits=${strategy.exits} closed=${strategy.closedTrades} net=${net === null ? 'n/a' : net.toFixed(4)} winRate=${wr === null ? 'n/a' : (wr * 100).toFixed(2) + '%'} pf=${pf} maxDD=${strategy.metrics.maxDrawdown === null ? 'n/a' : strategy.metrics.maxDrawdown.toFixed(4)}`,
    );
  }
  console.log(`LIVE_RUN_AUDIT report=${jsonPath} markdown=${mdPath}`);
  console.log(
    `LIVE_RUN_AUDIT ${summary.status} strategies=${summary.total} passed=${summary.passed} failed=${summary.failed} mismatches=${summary.mismatches} sha256=${barsSha256}`,
  );
  return summary.status === 'PASS' ? 0 : 1;
}

const code = await main();
if (code !== 0) process.exit(code);
