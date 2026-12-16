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

import { describe, expect, test } from 'bun:test';
import { buildStrategyReport } from '../src/shared/strategy-metrics';
import {
  EXPECTED_STRATEGY_IDS,
  buildStrategyAuditReport,
  closeEnough,
  computeIndependentMetrics,
  loadStrategySpecs,
  referenceFills,
  verifyAuditReport,
  verifyEvents,
  verifyMetrics,
  verifyPairing,
  verifyRules,
  type AuditBar,
  type AuditTrade,
  type ReferenceFill,
} from './live-run-audit-lib';

function bar(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
): AuditBar {
  return { time: 1_700_000_000 + index * 3600, open, high, low, close, volume: 100 };
}

const BARS: AuditBar[] = [
  bar(0, 100, 102, 99, 101),
  bar(1, 101, 104, 100, 103),
  bar(2, 104, 105, 102, 104),
  bar(3, 104, 106, 101, 102),
];

function trade(
  id: string,
  kind: string,
  side: 'long' | 'short',
  qty: number,
  price: number,
  index: number,
): AuditTrade {
  return {
    id,
    kind,
    direction: side,
    qty,
    price,
    barIndex: index,
    time: BARS[index]!.time,
  };
}

const LONG_TRADES: AuditTrade[] = [
  trade('L', 'entry', 'long', 1, 100, 0),
  trade('L', 'close', 'long', 1, 104, 2),
];

function pairedReport(trades: AuditTrade[]) {
  const pairing = verifyPairing(trades);
  const independent = computeIndependentMetrics(pairing.trips);
  const extension = buildStrategyReport({ trades });
  return { pairing, independent, extension };
}

describe('live-run audit verification negative controls', () => {
  test('events pass for valid market fills and fail on wrong price/timestamp/side', () => {
    expect(verifyEvents(LONG_TRADES, BARS)).toEqual([]);
    const wrongPrice = [{ ...LONG_TRADES[0]!, price: 101.5 }, LONG_TRADES[1]!];
    expect(verifyEvents(wrongPrice, BARS).some((m) => m.includes('open'))).toBe(true);
    const outside = [{ ...LONG_TRADES[0]!, price: 200 }, LONG_TRADES[1]!];
    expect(verifyEvents(outside, BARS).some((m) => m.includes('outside bar'))).toBe(true);
    const badTime = [{ ...LONG_TRADES[0]!, time: 123 }, LONG_TRADES[1]!];
    expect(verifyEvents(badTime, BARS).some((m) => m.includes('timestamp'))).toBe(true);
    const badSide = [{ ...LONG_TRADES[0]!, direction: 'flat' }, LONG_TRADES[1]!];
    expect(verifyEvents(badSide, BARS).some((m) => m.includes('invalid side'))).toBe(true);
    const badQty = [{ ...LONG_TRADES[0]!, qty: 0 }, LONG_TRADES[1]!];
    expect(verifyEvents(badQty, BARS).some((m) => m.includes('qty not > 0'))).toBe(true);
    const bracket: AuditTrade[] = [
      trade('L', 'entry', 'long', 1, 100, 0),
      { ...trade('X:stop', 'close', 'long', 1, 102.5, 2) },
    ];
    // Stop trigger price sits inside the bar and is not required to equal open.
    expect(verifyEvents(bracket, BARS)).toEqual([]);
  });

  test('pairing catches orphan exits, over-close, direction conflicts, chronology', () => {
    const valid = verifyPairing(LONG_TRADES);
    expect(valid.mismatches).toEqual([]);
    expect(valid.trips).toHaveLength(1);
    expect(valid.trips[0]?.result).toBeCloseTo(4, 12);
    expect(valid.openLong).toBe(0);

    const orphan = verifyPairing([LONG_TRADES[1]!]);
    expect(orphan.mismatches.some((m) => m.includes('without an open position'))).toBe(true);

    const overClose = verifyPairing([
      trade('L', 'entry', 'long', 1, 100, 0),
      trade('L', 'close', 'long', 2, 104, 2),
    ]);
    expect(overClose.mismatches.some((m) => m.includes('over-close'))).toBe(true);

    const conflict = verifyPairing([
      trade('L', 'entry', 'long', 1, 100, 0),
      trade('L', 'close', 'short', 1, 104, 2),
    ]);
    expect(conflict.mismatches.some((m) => m.includes('conflicts'))).toBe(true);

    const backwards = verifyPairing([
      trade('L', 'entry', 'long', 1, 100, 2),
      trade('L', 'close', 'long', 1, 104, 0),
    ]);
    expect(backwards.mismatches.some((m) => m.includes('chronological'))).toBe(true);

    const closeAll = verifyPairing([
      trade('A', 'entry', 'long', 1, 100, 0),
      trade('B', 'entry', 'long', 2, 101, 1),
      { id: 'all', kind: 'close_all', direction: 'long', qty: 3, price: 103, barIndex: 2, time: BARS[2]!.time },
    ]);
    expect(closeAll.mismatches).toEqual([]);
    expect(closeAll.trips).toHaveLength(2);
    expect(closeAll.openLong).toBe(0);
  });

  test('independent metrics match extension report and fail when either is tampered', () => {
    const { pairing, independent, extension } = pairedReport(LONG_TRADES);
    expect(independent.netProfit).toBeCloseTo(4, 12);
    expect(independent.grossProfit).toBeCloseTo(4, 12);
    expect(independent.grossLoss).toBe(0);
    expect(independent.winRate).toBe(1);
    expect(independent.profitFactor).toBe(Number.POSITIVE_INFINITY);
    expect(independent.averageTrade).toBeCloseTo(4, 12);
    expect(independent.maxDrawdown).toBe(0);
    expect(independent.finalEquity).toBeCloseTo(100_004, 9);
    expect(
      verifyMetrics(
        LONG_TRADES,
        extension,
        { trades: 2, entries: 1, exits: 1 },
        independent,
        pairing.trips,
      ),
    ).toEqual([]);

    const tamperedReport = { ...extension, netProfit: extension.netProfit! + 1 };
    expect(
      verifyMetrics(
        LONG_TRADES,
        tamperedReport,
        { trades: 2, entries: 1, exits: 1 },
        independent,
        pairing.trips,
      ).some((m) => m.includes('netProfit')),
    ).toBe(true);

    const tamperedStats = verifyMetrics(
      LONG_TRADES,
      extension,
      { trades: 2, entries: 2, exits: 1 },
      independent,
      pairing.trips,
    );
    expect(tamperedStats.some((m) => m.includes('stats.entries'))).toBe(true);

    const tamperedTrip = {
      ...extension,
      roundTrips: extension.roundTrips.map((trip) => ({ ...trip, result: 999 })),
    };
    expect(
      verifyMetrics(
        LONG_TRADES,
        tamperedTrip,
        { trades: 2, entries: 1, exits: 1 },
        independent,
        pairing.trips,
      ).some((m) => m.includes('roundTrip[0]')),
    ).toBe(true);

    const mixed = verifyPairing([
      trade('A', 'entry', 'long', 1, 100, 0),
      trade('A', 'close', 'long', 1, 110, 1),
      trade('B', 'entry', 'short', 2, 50, 2),
      trade('B', 'close', 'short', 2, 60, 3),
      trade('C', 'entry', 'long', 1, 100, 0),
      trade('C', 'close', 'long', 1, 90, 1),
    ]);
    const metrics = computeIndependentMetrics(mixed.trips);
    expect(metrics.netProfit).toBeCloseTo(-20, 12);
    expect(metrics.grossProfit).toBeCloseTo(10, 12);
    expect(metrics.grossLoss).toBeCloseTo(-30, 12);
    expect(metrics.profitFactor).toBeCloseTo(1 / 3, 12);
    expect(metrics.winRate).toBeCloseTo(1 / 3, 12);
    expect(metrics.maxDrawdown).toBeCloseTo(30, 12);
  });

  test('rule check fails on wrong bar, side, id, or price', () => {
    const reference: ReferenceFill[] = [
      { kind: 'entry', id: 'L', direction: 'long', barIndex: 0, price: 100 },
      { kind: 'close', id: 'L', direction: 'long', barIndex: 2, price: 104 },
    ];
    expect(verifyRules(LONG_TRADES, reference)).toEqual([]);
    expect(
      verifyRules([{ ...LONG_TRADES[0]!, barIndex: 1 }, LONG_TRADES[1]!], reference).some((m) =>
        m.includes('bar:1'),
      ),
    ).toBe(true);
    expect(
      verifyRules([{ ...LONG_TRADES[0]!, direction: 'short' }, LONG_TRADES[1]!], reference).some(
        (m) => m.includes('side:short'),
      ),
    ).toBe(true);
    expect(
      verifyRules([{ ...LONG_TRADES[0]!, price: 100.25 }, LONG_TRADES[1]!], reference).some((m) =>
        m.includes('price:100.25'),
      ),
    ).toBe(true);
    expect(verifyRules([LONG_TRADES[0]!], reference).some((m) => m.includes('fill count'))).toBe(
      true,
    );
  });

  test('reference simulator rejects unknown strategy and produces open-price fills', () => {
    expect(() => referenceFills('nope', BARS)).toThrow('no reference definition');
    const synthetic: AuditBar[] = Array.from({ length: 40 }, (_, i) => {
      const open = Number((100 + Math.sin(i / 2) * 8).toFixed(2));
      const close = Number((100 + Math.sin((i + 1) / 2) * 8).toFixed(2));
      return bar(i, open, Math.max(open, close) + 1, Math.min(open, close) - 1, close);
    });
    const fills = referenceFills('audit-short-cover', synthetic);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) {
      expect(fill.price).toBeCloseTo(synthetic[fill.barIndex]!.open, 9);
    }
  });

  test('catalog loader returns the 16 built-ins plus 4 fixtures', () => {
    const specs = loadStrategySpecs({
      scripts: EXPECTED_STRATEGY_IDS.slice(0, 16).map((id) => ({
        id,
        title: id,
        category: 'strategy',
        code: 'strategy("x")',
      })),
    });
    expect(specs).toHaveLength(20);
    expect(specs.map((spec) => spec.id)).toEqual(EXPECTED_STRATEGY_IDS);
    expect(specs.filter((spec) => spec.source === 'fixture')).toHaveLength(4);
  });

  test('strategy audit builder marks PASS or quotes exact mismatches', () => {
    const pairing = verifyPairing(LONG_TRADES);
    const independent = computeIndependentMetrics(pairing.trips);
    const extension = buildStrategyReport({ trades: LONG_TRADES });
    const reference: ReferenceFill[] = [
      { kind: 'entry', id: 'L', direction: 'long', barIndex: 0, price: 100 },
      { kind: 'close', id: 'L', direction: 'long', barIndex: 2, price: 104 },
    ];
    const pass = buildStrategyAuditReport({
      id: 'test',
      title: 'test',
      source: 'fixture',
      rule: 'rule',
      bars: BARS,
      engine: {
        status: 'success',
        httpStatus: 200,
        ms: 1,
        runId: 'r',
        scriptId: 's',
        scriptName: 'n',
        scriptType: 'strategy',
        eventCounts: {},
        seriesKeys: [],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      trades: LONG_TRADES,
      extensionReport: extension,
      reference,
      rawEventsHash: 'a'.repeat(64),
    });
    expect(pass.status).toBe('PASS');
    expect(pass.mismatches).toEqual([]);
    expect(pass.metrics.netProfit).toBeCloseTo(independent.netProfit!, 12);
    expect(pass.samples.entries).toHaveLength(1);
    expect(pass.samples.exits).toHaveLength(1);

    const fail = buildStrategyAuditReport({
      id: 'test',
      title: 'test',
      source: 'fixture',
      rule: 'rule',
      bars: BARS,
      engine: {
        status: 'success',
        httpStatus: 200,
        ms: 1,
        runId: 'r',
        scriptId: 's',
        scriptName: 'n',
        scriptType: 'strategy',
        eventCounts: {},
        seriesKeys: [],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      trades: [{ ...LONG_TRADES[0]!, price: 101.5 }, LONG_TRADES[1]!],
      extensionReport: buildStrategyReport({
        trades: [{ ...LONG_TRADES[0]!, price: 101.5 }, LONG_TRADES[1]!],
      }),
      reference,
      rawEventsHash: 'a'.repeat(64),
    });
    expect(fail.status).toBe('FAIL');
    expect(fail.mismatches.some((m) => m.check === 'events')).toBe(true);
    expect(fail.mismatches.some((m) => m.check === 'rules')).toBe(true);
  });

  test('report verifier requires 20/20 PASS and 0 mismatches', () => {
    const hash = 'a'.repeat(64);
    const strategies = EXPECTED_STRATEGY_IDS.map((id) => ({
      id,
      title: id,
      source: 'fixture',
      rule: 'rule',
      status: 'PASS',
      mismatches: [],
      bars: { count: 100, firstTime: 1, lastTime: 2, windowStart: 'a', windowEnd: 'b' },
      engine: {
        status: 'success',
        httpStatus: 200,
        ms: 1,
        runId: 'r',
        scriptId: 's',
        scriptName: 'n',
        scriptType: 'strategy',
        eventCounts: {},
        seriesKeys: [],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      entries: 1,
      exits: 1,
      closedTrades: 1,
      openPosition: { long: 0, short: 0, signed: 0 },
      metrics: {
        initialCapital: 100000,
        netProfit: 1,
        grossProfit: 1,
        grossLoss: 0,
        winRate: 1,
        profitFactor: null,
        profitFactorInfinite: true,
        averageTrade: 1,
        maxDrawdown: 0,
        maxDrawdownSource: 'realized',
        finalEquity: 100001,
        equityCurve: [100000, 100001],
      },
      extensionReport: {
        netProfit: 1,
        netProfitSource: 'trades',
        grossProfit: 1,
        grossLoss: 0,
        closedTrades: 1,
        winRate: 1,
        profitFactor: null,
        averageTrade: 1,
        maxDrawdown: 0,
        maxDrawdownSource: 'realized',
        resultUnit: 'money',
        ambiguous: false,
      },
      samples: { entries: [], exits: [] },
      trades: [LONG_TRADES[0]!],
      referenceFills: [referenceFills('audit-short-cover', BARS)[0] ?? { kind: 'entry', id: 'L', direction: 'long', barIndex: 0, price: 100 }],
      rawEventsHash: hash,
    }));
    const base = {
      schema: 'axis.live-run-audit.v1',
      generatedAt: '2026-12-16T00:00:00.000Z',
      metadata: {
        exchange: 'bybit',
        venueUrl: 'https://api.bybit.com',
        symbol: 'BTC/USDT',
        interval: '1h',
        barCount: 100,
        window: { startTime: 1, endTime: 2, startIso: 'a', endIso: 'b' },
        barsSha256: hash,
        engineEndpoint: 'https://pynescript.online',
        engineClientHeader: 'X-AXIS-Client: ide',
        engineMode: 'auto',
        initialCapital: 100000,
        commissionAssumption: '0',
        fillRule: 'rule',
        ruleSemantics: 'rule',
      },
      strategies,
      summary: { total: 20, passed: 20, failed: 0, mismatches: 0, status: 'PASS' },
    };
    const ok = verifyAuditReport(base);
    expect(ok.ok).toBe(true);
    expect(ok.token).toContain('LIVE_RUN_AUDIT_OK strategies=20 passed=20 failed=0 mismatches=0');

    const failed = verifyAuditReport({
      ...base,
      strategies: strategies.map((strategy, i) =>
        i === 0 ? { ...strategy, status: 'FAIL' } : strategy,
      ),
    });
    expect(failed.ok).toBe(false);
    expect(failed.token).toBe('LIVE_RUN_AUDIT_FAIL errors=1');

    const mismatched = verifyAuditReport({
      ...base,
      strategies: strategies.map((strategy, i) =>
        i === 0 ? { ...strategy, mismatches: [{ check: 'events', message: 'x' }] } : strategy,
      ),
    });
    expect(mismatched.ok).toBe(false);
    expect(mismatched.errors.some((e) => e.includes('mismatch'))).toBe(true);

    const missing = verifyAuditReport({ ...base, strategies: strategies.slice(0, 19) });
    expect(missing.ok).toBe(false);
    expect(missing.errors.some((e) => e.includes('strategy count'))).toBe(true);

    expect(verifyAuditReport(null).ok).toBe(false);
    expect(closeEnough(1, 1 + 1e-12)).toBe(true);
    expect(closeEnough(1, 1.001)).toBe(false);
  });
});
