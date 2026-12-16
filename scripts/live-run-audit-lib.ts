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
 * Pure verification + independent reference engine for the live-run audit.
 *
 * Everything here is independent of the AXIS extraction / report code except
 * where a check explicitly compares against the extension's
 * `buildStrategyReport` output. The reference broker mirrors the live engine's
 * documented contract: market orders fill at the next bar open, pending
 * stop/limit exits fill at the trigger price clamped by the bar open on a gap,
 * and `ta.supertrend` is PYNE's documented simplified mid ± factor·ATR form.
 */

export interface AuditBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AuditTrade {
  id: string;
  kind: string;
  direction?: string;
  qty?: number;
  time?: number;
  barIndex?: number;
  price?: number;
  comment?: string;
}

export type Side = 'long' | 'short';

export interface ReferenceFill {
  kind: 'entry' | 'close';
  id: string;
  direction: Side;
  barIndex: number;
  price: number;
  comment?: string;
}

export interface StrategyFixture {
  id: string;
  title: string;
  rule: string;
  script: string;
}

export interface StrategySpec extends StrategyFixture {
  source: 'catalog' | 'fixture';
}

export const AUDIT_FIXTURES: StrategyFixture[] = [
  {
    id: 'audit-short-cover',
    title: 'Audit Short + Cover',
    rule: 'SMA(5/13) crossunder enters Short; crossover covers via strategy.close("Short")',
    script: `//@version=6
// AXIS live-run audit fixture — short entry + cover.
strategy("Audit Short Cover", overlay=true, initial_capital=100000,
     default_qty_type=strategy.percent_of_equity, default_qty_value=10)
fast = ta.sma(close, 5)
slow = ta.sma(close, 13)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)
if ta.crossover(fast, slow)
    strategy.close("Short")
`,
  },
  {
    id: 'audit-bracket-exit',
    title: 'Audit Bracket strategy.exit',
    rule: 'SMA(5/13) crossover enters Long; while long, crossover updates strategy.exit stop=close-ATR14 / limit=close+ATR14; exit fills at trigger price clamped by open',
    script: `//@version=6
// AXIS live-run audit fixture — bracket strategy.exit with stop + limit.
strategy("Audit Bracket Exit", overlay=true, initial_capital=100000,
     default_qty_type=strategy.percent_of_equity, default_qty_value=10)
fast = ta.sma(close, 5)
slow = ta.sma(close, 13)
atr = ta.atr(14)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
    strategy.exit("X", from_entry="Long", stop=close - atr, limit=close + atr)
`,
  },
  {
    id: 'audit-close-all',
    title: 'Audit strategy.close_all',
    rule: 'SMA(5/13) crossover enters Long; crossunder calls strategy.close_all(); executed close is the next-bar fill, not the placement marker',
    script: `//@version=6
// AXIS live-run audit fixture — strategy.close_all.
strategy("Audit Close All", overlay=true, initial_capital=100000,
     default_qty_type=strategy.percent_of_equity, default_qty_value=10)
fast = ta.sma(close, 5)
slow = ta.sma(close, 13)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close_all()
`,
  },
  {
    id: 'audit-reversal',
    title: 'Audit Long→Short reversal',
    rule: 'SMA(5/13) crossover enters Long; crossunder enters Short while long (reversal closes old leg and opens short on the same next-bar open)',
    script: `//@version=6
// AXIS live-run audit fixture — long→short reversal via opposite strategy.entry.
strategy("Audit Reversal", overlay=true, initial_capital=100000,
     default_qty_type=strategy.percent_of_equity, default_qty_value=10)
fast = ta.sma(close, 5)
slow = ta.sma(close, 13)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)
`,
  },
];

export const STRATEGY_RULES: Record<string, string> = {
  'strat-ma-cross':
    'SMA(9/21): crossover enters Long; crossunder closes Long (next-bar open fills)',
  'strat-macd':
    'MACD(12/26/9): crossover(macd, signal) enters Long; crossunder closes Long',
  'strat-rsi': 'RSI(14): crossover(rsi, 30) enters Long; crossunder(rsi, 70) closes Long',
  'strat-bb':
    'Bollinger(20,2σ population): crossover(close, lower) enters Long; close > basis while long closes Long',
  'strat-supertrend':
    'PYNE documented simplified Supertrend (mid ± 3·ATR10, dir close>=mid ? -1 : 1): bull flip enters Long; bear flip closes Long',
  'strat-sar': 'Parabolic SAR(0.02,0.02,0.2): crossover(close, SAR) enters Long; crossunder closes Long',
  'strat-keltner':
    'Keltner(EMA20 ± 2·ATR10): crossover(close, upper) enters Long; crossunder(close, lower) closes Long',
  'strat-donchian':
    'Donchian(20): crossover(close, upper[1]) enters Long; crossunder(close, mid) closes Long',
  'strat-momentum':
    'Momentum(10) = close - close[10]: crossover(m, 0) enters Long; crossunder(m, 0) closes Long',
  'strat-stoch':
    'Stochastic(14,3,3): crossover(k, d) and k < 20 enters Long; crossunder(k, d) and k > 80 closes Long',
  'strat-bar-updown':
    'close > open enters Long; close < open closes Long (same-direction entries ignored, flat closes ignored)',
  'strat-consecutive':
    '3 consecutive higher closes enter Long; 3 consecutive lower closes close Long',
  'strat-inside':
    'inside[1] and close > high[1] enters Long; long and close < low[1] closes Long',
  'strat-outside':
    'bearish outside bar enters Long; long and close > high[1] closes Long',
  'strat-pivot-rev':
    'pivotlow(low,3,3) enters Long; long and close < last pivot low closes Long',
  'strat-atr-exp':
    '(high-low) > 1.5·ATR14 and strong close enters Long; crossunder(close, EMA20) closes Long',
  ...Object.fromEntries(AUDIT_FIXTURES.map((fixture) => [fixture.id, fixture.rule])),
};

export function loadStrategySpecs(catalog: unknown): StrategySpec[] {
  const scripts =
    catalog && typeof catalog === 'object' && Array.isArray((catalog as { scripts?: unknown }).scripts)
      ? ((catalog as { scripts: unknown[] }).scripts as Array<Record<string, unknown>>)
      : [];
  const builtins: StrategySpec[] = [];
  for (const item of scripts) {
    if (!item || typeof item !== 'object') continue;
    if (String(item.category ?? '') !== 'strategy') continue;
    const id = String(item.id ?? '').trim();
    const code = String(item.code ?? '');
    if (!id || !code) continue;
    builtins.push({
      id,
      title: String(item.title ?? id),
      rule: STRATEGY_RULES[id] ?? 'built-in strategy rule',
      script: code,
      source: 'catalog',
    });
  }
  const fixtures: StrategySpec[] = AUDIT_FIXTURES.map((fixture) => ({
    ...fixture,
    source: 'fixture' as const,
  }));
  return [...builtins, ...fixtures];
}

export const EXPECTED_STRATEGY_IDS = [
  'strat-ma-cross',
  'strat-macd',
  'strat-rsi',
  'strat-bb',
  'strat-supertrend',
  'strat-sar',
  'strat-keltner',
  'strat-donchian',
  'strat-momentum',
  'strat-stoch',
  'strat-bar-updown',
  'strat-consecutive',
  'strat-inside',
  'strat-outside',
  'strat-pivot-rev',
  'strat-atr-exp',
  'audit-short-cover',
  'audit-bracket-exit',
  'audit-close-all',
  'audit-reversal',
];

type Series = Array<number | null>;

function sma(src: Series, len: number): Series {
  const out: Series = Array(src.length).fill(null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const value = src[i] ?? null;
    if (value === null) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += value;
    count += 1;
    if (count > len) {
      const old = src[i - len];
      if (old !== null && old !== undefined) sum -= old;
    }
    if (count >= len) out[i] = sum / len;
  }
  return out;
}

function ema(src: Series, len: number): Series {
  const out: Series = Array(src.length).fill(null);
  const k = 2 / (len + 1);
  let prev: number | null = null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const value = src[i] ?? null;
    if (value === null) continue;
    if (prev === null) {
      sum += value;
      count += 1;
      if (count === len) {
        prev = sum / len;
        out[i] = prev;
      }
    } else {
      prev = value * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

function rma(src: Series, len: number): Series {
  const out: Series = Array(src.length).fill(null);
  let prev: number | null = null;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const value = src[i] ?? null;
    if (value === null) continue;
    if (prev === null) {
      sum += value;
      count += 1;
      if (count === len) {
        prev = sum / len;
        out[i] = prev;
      }
    } else {
      prev = (value + (len - 1) * prev) / len;
      out[i] = prev;
    }
  }
  return out;
}

function stdevPopulation(src: number[], len: number): Series {
  const out: Series = Array(src.length).fill(null);
  for (let i = len - 1; i < src.length; i++) {
    let mean = 0;
    for (let j = i - len + 1; j <= i; j++) mean += src[j]!;
    mean /= len;
    let sumSq = 0;
    for (let j = i - len + 1; j <= i; j++) {
      const d = src[j]! - mean;
      sumSq += d * d;
    }
    out[i] = Math.sqrt(sumSq / len);
  }
  return out;
}

function trueRange(bars: AuditBar[]): number[] {
  return bars.map((bar, i) => {
    if (i === 0) return bar.high - bar.low;
    const prevClose = bars[i - 1]!.close;
    return Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - prevClose),
      Math.abs(bar.low - prevClose),
    );
  });
}

function rsi(close: number[], len: number): Series {
  const gains: Series = [null];
  const losses: Series = [null];
  for (let i = 1; i < close.length; i++) {
    const diff = close[i]! - close[i - 1]!;
    gains.push(Math.max(diff, 0));
    losses.push(Math.max(-diff, 0));
  }
  const avgGain = rma(gains, len);
  const avgLoss = rma(losses, len);
  return avgGain.map((gain, i) => {
    const loss = avgLoss[i] ?? null;
    if (gain === null || loss === null) return null;
    if (loss === 0) return gain === 0 ? 50 : 100;
    return 100 - 100 / (1 + gain / loss);
  });
}

function highest(src: number[], len: number): Series {
  const out: Series = Array(src.length).fill(null);
  for (let i = len - 1; i < src.length; i++) {
    let max = Number.NEGATIVE_INFINITY;
    for (let j = i - len + 1; j <= i; j++) max = Math.max(max, src[j]!);
    out[i] = max;
  }
  return out;
}

function lowest(src: number[], len: number): Series {
  const out: Series = Array(src.length).fill(null);
  for (let i = len - 1; i < src.length; i++) {
    let min = Number.POSITIVE_INFINITY;
    for (let j = i - len + 1; j <= i; j++) min = Math.min(min, src[j]!);
    out[i] = min;
  }
  return out;
}

function momentum(src: number[], len: number): Series {
  return src.map((value, i) => (i < len ? null : value - src[i - len]!));
}

function macd(close: number[]): { line: Series; signal: Series } {
  const fast = ema(close, 12);
  const slow = ema(close, 26);
  const line = fast.map((value, i) => {
    const s = slow[i] ?? null;
    return value === null || s === null ? null : value - s;
  });
  return { line, signal: ema(line, 9) };
}

function stochastic(close: number[], high: number[], low: number[]): Series {
  const hh = highest(high, 14);
  const ll = lowest(low, 14);
  return close.map((c, i) => {
    const h = hh[i] ?? null;
    const l = ll[i] ?? null;
    if (h === null || l === null || h === l) return null;
    return (100 * (c - l)) / (h - l);
  });
}

/** PYNE documented simplified supertrend direction: close >= mid → -1 else +1. */
function supertrendDirection(close: number[], high: number[], low: number[]): Series {
  return close.map((c, i) => {
    const mid = (high[i]! + low[i]!) / 2;
    return c >= mid ? -1 : 1;
  });
}

/** Pine `_sar_full` reference: bar0 na, bar1 seed low[0], then Wilder step. */
function parabolicSar(high: number[], low: number[], start: number, increment: number, maximum: number): Series {
  const n = high.length;
  const out: Series = Array(n).fill(null);
  if (n < 2) return out;
  let sar = low[0]!;
  let ep = high[0]!;
  let trend = 1;
  let af = start;
  let seen = 1;
  for (let i = 1; i < n; i++) {
    const hi = high[i]!;
    const lo = low[i]!;
    if (seen < 2) {
      out[i] = sar;
      seen = 2;
      continue;
    }
    const previous = sar;
    sar = previous + af * (ep - previous);
    if (trend === 1) {
      if (hi > ep) {
        ep = hi;
        af = Math.min(af + increment, maximum);
      }
      if (lo < sar) {
        trend = -1;
        sar = ep;
        ep = lo;
        af = start;
      } else {
        sar = Math.min(sar, low[i - 1]!, low[i - 2]!);
      }
    } else {
      if (lo < ep) {
        ep = lo;
        af = Math.min(af + increment, maximum);
      }
      if (hi > sar) {
        trend = 1;
        sar = ep;
        ep = hi;
        af = start;
      } else {
        sar = Math.max(sar, high[i - 1]!, high[i - 2]!);
      }
    }
    out[i] = sar;
  }
  return out;
}

/** Pine/PYNE pivotlow: left tie confirms, right must be strict; first at left+right. */
function pivotLow(low: number[], left: number, right: number): Series {
  const n = low.length;
  const out: Series = Array(n).fill(null);
  for (let i = left + right; i < n; i++) {
    const center = i - right;
    const value = low[center]!;
    let ok = true;
    for (let j = center - left; j <= center + right; j++) {
      if (j === center) continue;
      const other = low[j]!;
      if (j < center) {
        if (other < value) {
          ok = false;
          break;
        }
      } else if (other <= value) {
        ok = false;
        break;
      }
    }
    if (ok) out[i] = value;
  }
  return out;
}

function crossUp(a: Series, b: Series): boolean[] {
  return a.map((value, i) => {
    if (i === 0 || value === null) return false;
    const prevA = a[i - 1] ?? null;
    const curB = b[i] ?? null;
    const prevB = b[i - 1] ?? null;
    if (prevA === null || curB === null || prevB === null) return false;
    return prevA <= prevB && value > curB;
  });
}

function crossDown(a: Series, b: Series): boolean[] {
  return a.map((value, i) => {
    if (i === 0 || value === null) return false;
    const prevA = a[i - 1] ?? null;
    const curB = b[i] ?? null;
    const prevB = b[i - 1] ?? null;
    if (prevA === null || curB === null || prevB === null) return false;
    return prevA >= prevB && value < curB;
  });
}

function crossUpValue(a: Series, value: number): boolean[] {
  return a.map((current, i) => {
    if (i === 0 || current === null) return false;
    const prev = a[i - 1] ?? null;
    return prev !== null && prev <= value && current > value;
  });
}

function crossDownValue(a: Series, value: number): boolean[] {
  return a.map((current, i) => {
    if (i === 0 || current === null) return false;
    const prev = a[i - 1] ?? null;
    return prev !== null && prev >= value && current < value;
  });
}

type Action =
  | { type: 'entry'; id: string; direction: Side }
  | { type: 'close'; id: string }
  | { type: 'close_all' }
  | { type: 'exit'; id: string; fromEntry: string; stop: number; limit: number };

interface PositionState {
  side: Side | null;
  entryId: string;
}

type PendingOrder =
  | { kind: 'entry'; orderId: string; placedBar: number; direction: Side }
  | {
      kind: 'close';
      orderId: string;
      closeId: string;
      placedBar: number;
      direction: Side;
    }
  | {
      kind: 'limit' | 'stop';
      orderId: string;
      base: string;
      placedBar: number;
      direction: Side;
      limit?: number;
      stop?: number;
      comment: string;
      fromEntry: string;
    };

interface StrategyDefinition {
  actions: (barIndex: number, position: PositionState) => Action[];
}

const TICK = 0.01;

function roundTick(price: number, mode: 'nearest' | 'up' | 'down'): number {
  const scaled = price / TICK;
  if (mode === 'up') return Math.ceil(scaled - 1e-9) * TICK;
  if (mode === 'down') return Math.floor(scaled + 1e-9) * TICK;
  return (scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5)) * TICK;
}

function roundOrderPrice(price: number, mark: number): number {
  if (price > mark) return roundTick(price, 'up');
  if (price < mark) return roundTick(price, 'down');
  return roundTick(price, 'nearest');
}

function buildDefinition(id: string, bars: AuditBar[]): StrategyDefinition {
  const close = bars.map((bar) => bar.close);
  const open = bars.map((bar) => bar.open);
  const high = bars.map((bar) => bar.high);
  const low = bars.map((bar) => bar.low);
  const atrSeries = (len: number): Series => rma(trueRange(bars), len);

  if (id === 'strat-ma-cross') {
    const fast = sma(close, 9);
    const slow = sma(close, 21);
    const up = crossUp(fast, slow);
    const down = crossDown(fast, slow);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-macd') {
    const { line, signal } = macd(close);
    const up = crossUp(line, signal);
    const down = crossDown(line, signal);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-rsi') {
    const r = rsi(close, 14);
    const up = crossUpValue(r, 30);
    const down = crossDownValue(r, 70);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-bb') {
    const basis = sma(close, 20);
    const sd = stdevPopulation(close, 20);
    const lower = basis.map((value, i) => {
      const s = sd[i] ?? null;
      return value === null || s === null ? null : value - 2 * s;
    });
    const up = crossUp(close, lower);
    return {
      actions: (i, position) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        const b = basis[i] ?? null;
        if (b !== null && close[i]! > b && position.side === 'long') {
          actions.push({ type: 'close', id: 'Long' });
        }
        return actions;
      },
    };
  }
  if (id === 'strat-supertrend') {
    const dir = supertrendDirection(close, high, low);
    const bull = dir.map((d) => d !== null && d < 0);
    const bear = dir.map((d) => d !== null && d > 0);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        // At bar 0, `bull[1]` / `bear[1]` is na; `not na` is falsy in an if.
        if (i > 0 && bull[i] && !bull[i - 1]) {
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        }
        if (i > 0 && bear[i] && !bear[i - 1]) {
          actions.push({ type: 'close', id: 'Long' });
        }
        return actions;
      },
    };
  }
  if (id === 'strat-sar') {
    const sar = parabolicSar(high, low, 0.02, 0.02, 0.2);
    const up = crossUp(close, sar);
    const down = crossDown(close, sar);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-keltner') {
    const basis = ema(close, 20);
    const atr = atrSeries(10);
    const upper = basis.map((value, i) => {
      const a = atr[i] ?? null;
      return value === null || a === null ? null : value + 2 * a;
    });
    const lower = basis.map((value, i) => {
      const a = atr[i] ?? null;
      return value === null || a === null ? null : value - 2 * a;
    });
    const up = crossUp(close, upper);
    const down = crossDown(close, lower);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-donchian') {
    const upper = highest(high, 20);
    const lower = lowest(low, 20);
    const mid = upper.map((value, i) => {
      const l = lower[i] ?? null;
      return value === null || l === null ? null : (value + l) / 2;
    });
    const upperPrev = upper.map((value, i) => (i === 0 ? null : (upper[i - 1] ?? null)));
    const up = crossUp(close, upperPrev);
    const down = crossDown(close, mid);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-momentum') {
    const m = momentum(close, 10);
    const up = crossUpValue(m, 0);
    const down = crossDownValue(m, 0);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-stoch') {
    const st = stochastic(close, high, low);
    const k = sma(st, 3);
    const d = sma(k, 3);
    const up = crossUp(k, d);
    const down = crossDown(k, d);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        const kv = k[i] ?? null;
        if (up[i] && kv !== null && kv < 20) {
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        }
        if (down[i] && kv !== null && kv > 80) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-bar-updown') {
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (close[i]! > open[i]!) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (close[i]! < open[i]!) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-consecutive') {
    const up = close.map((value, i) => (i < 1 ? false : value > close[i - 1]!));
    const down = close.map((value, i) => (i < 1 ? false : value < close[i - 1]!));
    return {
      actions: (i) => {
        const actions: Action[] = [];
        let ups = 0;
        let downs = 0;
        for (let j = 0; j < 3; j++) {
          if (i - j >= 0 && up[i - j]) ups += 1;
          if (i - j >= 0 && down[i - j]) downs += 1;
        }
        if (ups === 3) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (downs === 3) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'strat-inside') {
    const inside = high.map((h, i) => (i < 1 ? false : h < high[i - 1]! && low[i]! > low[i - 1]!));
    return {
      actions: (i, position) => {
        const actions: Action[] = [];
        if (i >= 1 && inside[i - 1] && close[i]! > high[i - 1]!) {
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        }
        if (i >= 1 && position.side === 'long' && close[i]! < low[i - 1]!) {
          actions.push({ type: 'close', id: 'Long' });
        }
        return actions;
      },
    };
  }
  if (id === 'strat-outside') {
    const outside = high.map((h, i) =>
      i < 1 ? false : h > high[i - 1]! && low[i]! < low[i - 1]!,
    );
    return {
      actions: (i, position) => {
        const actions: Action[] = [];
        if (outside[i] && close[i]! < open[i]!) {
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        }
        if (i >= 1 && position.side === 'long' && close[i]! > high[i - 1]!) {
          actions.push({ type: 'close', id: 'Long' });
        }
        return actions;
      },
    };
  }
  if (id === 'strat-pivot-rev') {
    const pl = pivotLow(low, 3, 3);
    let lastPl: number | null = null;
    return {
      actions: (i, position) => {
        const actions: Action[] = [];
        const pivot = pl[i] ?? null;
        if (pivot !== null) {
          lastPl = pivot;
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        }
        if (position.side === 'long' && lastPl !== null && close[i]! < lastPl) {
          actions.push({ type: 'close', id: 'Long' });
        }
        return actions;
      },
    };
  }
  if (id === 'strat-atr-exp') {
    const atr = atrSeries(14);
    const e = ema(close, 20);
    const down = crossDown(close, e);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        const a = atr[i] ?? null;
        const wide = a !== null && high[i]! - low[i]! > a * 1.5;
        const strong = close[i]! > open[i]! && close[i]! > (high[i]! + low[i]!) / 2;
        if (wide && strong) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close', id: 'Long' });
        return actions;
      },
    };
  }
  if (id === 'audit-short-cover') {
    const fast = sma(close, 5);
    const slow = sma(close, 13);
    const down = crossDown(fast, slow);
    const up = crossUp(fast, slow);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (down[i]) actions.push({ type: 'entry', id: 'Short', direction: 'short' });
        if (up[i]) actions.push({ type: 'close', id: 'Short' });
        return actions;
      },
    };
  }
  if (id === 'audit-close-all') {
    const fast = sma(close, 5);
    const slow = sma(close, 13);
    const up = crossUp(fast, slow);
    const down = crossDown(fast, slow);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'close_all' });
        return actions;
      },
    };
  }
  if (id === 'audit-reversal') {
    const fast = sma(close, 5);
    const slow = sma(close, 13);
    const up = crossUp(fast, slow);
    const down = crossDown(fast, slow);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) actions.push({ type: 'entry', id: 'Long', direction: 'long' });
        if (down[i]) actions.push({ type: 'entry', id: 'Short', direction: 'short' });
        return actions;
      },
    };
  }
  if (id === 'audit-bracket-exit') {
    const fast = sma(close, 5);
    const slow = sma(close, 13);
    const atr = atrSeries(14);
    const up = crossUp(fast, slow);
    return {
      actions: (i) => {
        const actions: Action[] = [];
        if (up[i]) {
          actions.push({ type: 'entry', id: 'Long', direction: 'long' });
          const a = atr[i] ?? null;
          if (a !== null) {
            actions.push({
              type: 'exit',
              id: 'X',
              fromEntry: 'Long',
              stop: close[i]! - a,
              limit: close[i]! + a,
            });
          }
        }
        return actions;
      },
    };
  }
  throw new Error(`live-run audit: no reference definition for ${id}`);
}

/** Independent reference broker simulation → expected fill events. */
export function referenceFills(strategyId: string, bars: AuditBar[]): ReferenceFill[] {
  const definition = buildDefinition(strategyId, bars);
  const fills: ReferenceFill[] = [];
  let position: PositionState = { side: null, entryId: '' };
  const pending = new Map<string, PendingOrder>();

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    const open = bar.open;
    const high = bar.high;
    const low = bar.low;

    for (const key of [...pending.keys()]) {
      const order = pending.get(key);
      if (!order) continue;
      if (order.placedBar === i) continue;

      if (order.kind === 'entry') {
        pending.delete(key);
        const price = roundTick(open, 'nearest');
        if (position.side && position.side !== order.direction) {
          fills.push({
            kind: 'close',
            id: order.orderId,
            direction: position.side,
            barIndex: i,
            price,
            comment: 'reverse',
          });
          position = { side: null, entryId: '' };
        }
        fills.push({
          kind: 'entry',
          id: order.orderId,
          direction: order.direction,
          barIndex: i,
          price,
        });
        position = { side: order.direction, entryId: order.orderId };
        continue;
      }

      if (order.kind === 'close') {
        pending.delete(key);
        if (position.side) {
          fills.push({
            kind: 'close',
            id: order.closeId,
            direction: position.side,
            barIndex: i,
            price: roundTick(open, 'nearest'),
          });
          position = { side: null, entryId: '' };
        }
        continue;
      }

      let triggered: number | null = null;
      if (order.kind === 'limit') {
        const limit = order.limit!;
        if (order.direction === 'short') {
          if (high >= limit) triggered = Math.max(limit, open);
        } else if (low <= limit) {
          triggered = Math.min(limit, open);
        }
      } else {
        const stop = order.stop!;
        if (order.direction === 'short') {
          if (low <= stop) triggered = Math.min(stop, open);
        } else if (high >= stop) {
          triggered = Math.max(stop, open);
        }
      }
      if (triggered !== null && position.side) {
        pending.delete(key);
        fills.push({
          kind: 'close',
          id: order.orderId,
          direction: position.side,
          barIndex: i,
          price: roundTick(triggered, 'nearest'),
          comment: order.comment,
        });
        position = { side: null, entryId: '' };
        for (const [otherKey, other] of [...pending.entries()]) {
          if (
            other.kind !== 'entry' &&
            other.kind !== 'close' &&
            other.base === order.base
          ) {
            pending.delete(otherKey);
          }
        }
      }
    }

    const actions = definition.actions(i, position);
    for (const action of actions) {
      if (action.type === 'entry') {
        if (position.side === action.direction) continue;
        pending.set(action.id, {
          kind: 'entry',
          orderId: action.id,
          placedBar: i,
          direction: action.direction,
        });
        continue;
      }
      if (action.type === 'close') {
        if (!position.side) continue;
        pending.set(`${action.id}:close`, {
          kind: 'close',
          orderId: `${action.id}:close`,
          closeId: action.id,
          placedBar: i,
          direction: position.side === 'long' ? 'short' : 'long',
        });
        continue;
      }
      if (action.type === 'close_all') {
        if (!position.side) continue;
        pending.set('close:close', {
          kind: 'close',
          orderId: 'close:close',
          closeId: 'close',
          placedBar: i,
          direction: position.side === 'long' ? 'short' : 'long',
        });
        continue;
      }
      if (!position.side || position.entryId !== action.fromEntry) continue;
      const mark = bar.close;
      const limit = roundOrderPrice(action.limit, mark);
      const stop = roundOrderPrice(action.stop, mark);
      for (const existing of [...pending.keys()]) {
        if (existing === action.id || existing.startsWith(`${action.id}:`)) {
          pending.delete(existing);
        }
      }
      const exitDirection: Side = position.side === 'long' ? 'short' : 'long';
      pending.set(`${action.id}:limit`, {
        kind: 'limit',
        orderId: `${action.id}:limit`,
        base: action.id,
        placedBar: i,
        direction: exitDirection,
        limit,
        comment: action.id,
        fromEntry: action.fromEntry,
      });
      pending.set(`${action.id}:stop`, {
        kind: 'stop',
        orderId: `${action.id}:stop`,
        base: action.id,
        placedBar: i,
        direction: exitDirection,
        stop,
        comment: action.id,
        fromEntry: action.fromEntry,
      });
    }
  }
  return fills;
}

function parseSide(direction: string | undefined): Side | null {
  if (!direction) return null;
  const side = direction.trim().toLowerCase();
  if (side === 'long' || side === 'strategy.long') return 'long';
  if (side === 'short' || side === 'strategy.short') return 'short';
  return null;
}

function tradeSide(kind: string): 'entry' | 'exit' | 'other' {
  const name = kind.trim().toLowerCase();
  if (name === 'entry') return 'entry';
  if (name === 'exit' || name === 'close' || name === 'close_all') return 'exit';
  return 'other';
}

export function closeEnough(actual: number | null, expected: number | null, rel = 1e-9): boolean {
  if (actual === null || expected === null) return actual === expected;
  if (actual === expected) return true;
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false;
  const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
  return Math.abs(actual - expected) <= rel * scale;
}

function isBracketId(id: string): boolean {
  return id.endsWith(':stop') || id.endsWith(':limit');
}

/** Check 1 — trade event validity + fill rule against fetched bars. */
export function verifyEvents(trades: AuditTrade[], bars: AuditBar[]): string[] {
  const mismatches: string[] = [];
  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i]!;
    const side = parseSide(trade.direction);
    if (tradeSide(trade.kind) === 'other') {
      mismatches.push(`trade[${i}] invalid kind ${JSON.stringify(trade.kind)}`);
    }
    if (side === null) {
      mismatches.push(`trade[${i}] invalid side ${JSON.stringify(trade.direction)}`);
    }
    if (typeof trade.qty !== 'number' || !Number.isFinite(trade.qty) || trade.qty <= 0) {
      mismatches.push(`trade[${i}] qty not > 0: ${String(trade.qty)}`);
    }
    if (typeof trade.price !== 'number' || !Number.isFinite(trade.price) || trade.price <= 0) {
      mismatches.push(`trade[${i}] price not > 0: ${String(trade.price)}`);
    }
    if (typeof trade.barIndex !== 'number' || !Number.isInteger(trade.barIndex)) {
      mismatches.push(`trade[${i}] missing integer barIndex`);
      continue;
    }
    const bar = bars[trade.barIndex];
    if (!bar) {
      mismatches.push(`trade[${i}] barIndex ${trade.barIndex} outside dataset (${bars.length})`);
      continue;
    }
    if (typeof trade.time !== 'number' || trade.time !== bar.time) {
      mismatches.push(
        `trade[${i}] timestamp ${String(trade.time)} != bar[${trade.barIndex}].time ${bar.time}`,
      );
    }
    if (typeof trade.price === 'number' && Number.isFinite(trade.price)) {
      const eps = 1e-9 * Math.max(1, Math.abs(bar.high));
      if (trade.price < bar.low - eps || trade.price > bar.high + eps) {
        mismatches.push(
          `trade[${i}] price ${trade.price} outside bar[${trade.barIndex}] [${bar.low}, ${bar.high}]`,
        );
      }
      if (!isBracketId(trade.id) && !closeEnough(trade.price, bar.open)) {
        mismatches.push(
          `trade[${i}] market fill price ${trade.price} != bar[${trade.barIndex}].open ${bar.open}`,
        );
      }
    }
  }
  return mismatches;
}

export interface IndependentRoundTrip {
  id: string;
  direction: Side;
  entryPrice: number;
  exitPrice: number;
  qty: number;
  result: number;
  entryBar: number | null;
  exitBar: number | null;
  entryTime: number | null;
  exitTime: number | null;
}

export interface IndependentPairing {
  trips: IndependentRoundTrip[];
  openLong: number;
  openShort: number;
  mismatches: string[];
}

interface OpenLeg {
  id: string;
  direction: Side;
  price: number;
  qty: number;
  barIndex: number | null;
  time: number | null;
}

/** Check 2 — chronology, FIFO pairing, quantity/direction reconciliation. */
export function verifyPairing(trades: AuditTrade[]): IndependentPairing {
  const mismatches: string[] = [];
  const open: OpenLeg[] = [];
  const trips: IndependentRoundTrip[] = [];
  let lastBar = -1;
  let lastTime = -1;
  let signedEntries = 0;
  let signedExits = 0;

  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i]!;
    const side = parseSide(trade.direction);
    const barIndex = typeof trade.barIndex === 'number' ? trade.barIndex : null;
    const time = typeof trade.time === 'number' ? trade.time : null;
    if (barIndex !== null) {
      if (barIndex < lastBar) {
        mismatches.push(
          `trade[${i}] chronological barIndex ${barIndex} < previous ${lastBar}`,
        );
      }
      lastBar = Math.max(lastBar, barIndex);
    }
    if (time !== null) {
      if (time < lastTime) {
        mismatches.push(`trade[${i}] chronological time ${time} < previous ${lastTime}`);
      }
      lastTime = Math.max(lastTime, time);
    }
    if (side === null) {
      mismatches.push(`trade[${i}] exit/entry without valid side`);
      continue;
    }
    if (
      typeof trade.qty !== 'number' ||
      !Number.isFinite(trade.qty) ||
      trade.qty <= 0 ||
      typeof trade.price !== 'number' ||
      !Number.isFinite(trade.price) ||
      trade.price <= 0
    ) {
      mismatches.push(`trade[${i}] missing qty/price for pairing`);
      continue;
    }
    const qty = trade.qty;
    const price = trade.price;

    if (tradeSide(trade.kind) === 'entry') {
      open.push({ id: trade.id, direction: side, price, qty, barIndex, time });
      signedEntries += side === 'long' ? qty : -qty;
      continue;
    }

    if (trade.kind.trim().toLowerCase() === 'close_all') {
      if (open.length === 0) {
        mismatches.push(`trade[${i}] close_all with no open position`);
        continue;
      }
      signedExits += side === 'long' ? qty : -qty;
      for (const leg of open.splice(0, open.length)) {
        trips.push(makeIndependentTrip(leg, trade, side, price, leg.qty, mismatches));
      }
      continue;
    }

    if (open.length === 0) {
      mismatches.push(`trade[${i}] exit ${trade.id} without an open position`);
      continue;
    }
    let candidates: number[] = [];
    for (let j = 0; j < open.length; j++) {
      if (open[j]!.id === trade.id) candidates.push(j);
    }
    if (candidates.length === 0) candidates = open.map((_, j) => j);
    const exitQty = qty;
    let remaining = exitQty;
    const closes: Array<{ index: number; qty: number }> = [];
    for (const index of candidates) {
      if (remaining <= 0) break;
      const leg = open[index]!;
      if (leg.qty <= remaining + 1e-12) {
        closes.push({ index, qty: leg.qty });
        remaining -= leg.qty;
      } else {
        closes.push({ index, qty: remaining });
        remaining = 0;
      }
    }
    if (remaining > 1e-9) {
      mismatches.push(
        `trade[${i}] over-close exit qty ${exitQty} exceeds open legs by ${remaining}`,
      );
      continue;
    }
    signedExits += side === 'long' ? exitQty : -exitQty;
    closes.sort((a, b) => b.index - a.index);
    for (const { index, qty: closedQty } of closes) {
      const leg = open[index]!;
      if (closedQty < leg.qty - 1e-12) {
        trips.push(makeIndependentTrip(leg, trade, side, price, closedQty, mismatches));
        open[index] = { ...leg, qty: leg.qty - closedQty };
      } else {
        trips.push(makeIndependentTrip(leg, trade, side, price, leg.qty, mismatches));
        open.splice(index, 1);
      }
    }
  }

  let openLong = 0;
  let openShort = 0;
  for (const leg of open) {
    if (leg.direction === 'long') openLong += leg.qty;
    else openShort += leg.qty;
  }
  if (!closeEnough(signedEntries - signedExits, openLong - openShort)) {
    mismatches.push(
      `open position ${signedEntries - signedExits} != open legs ${openLong - openShort} (entries ${signedEntries} - exits ${signedExits})`,
    );
  }
  return { trips, openLong, openShort, mismatches };
}

function makeIndependentTrip(
  leg: OpenLeg,
  exitTrade: AuditTrade,
  exitSide: Side,
  exitPrice: number,
  qty: number,
  mismatches: string[],
): IndependentRoundTrip {
  if (exitSide !== leg.direction) {
    mismatches.push(
      `exit ${exitTrade.id} side ${exitSide} conflicts with entry ${leg.id} side ${leg.direction}`,
    );
  }
  const direction = leg.direction;
  const entryPrice = leg.price;
  const points = direction === 'long' ? exitPrice - entryPrice : entryPrice - exitPrice;
  if (
    leg.barIndex !== null &&
    typeof exitTrade.barIndex === 'number' &&
    exitTrade.barIndex < leg.barIndex
  ) {
    mismatches.push(
      `exit ${exitTrade.id} bar ${exitTrade.barIndex} precedes entry ${leg.id} bar ${leg.barIndex}`,
    );
  }
  return {
    id: leg.id,
    direction,
    entryPrice,
    exitPrice,
    qty,
    result: points * qty,
    entryBar: leg.barIndex,
    exitBar: typeof exitTrade.barIndex === 'number' ? exitTrade.barIndex : null,
    entryTime: leg.time,
    exitTime: typeof exitTrade.time === 'number' ? exitTrade.time : null,
  };
}

export interface IndependentMetrics {
  initialCapital: number;
  closedTrades: number;
  netProfit: number | null;
  grossProfit: number | null;
  grossLoss: number | null;
  winRate: number | null;
  profitFactor: number | null;
  averageTrade: number | null;
  maxDrawdown: number | null;
  maxDrawdownSource: 'realized';
  finalEquity: number | null;
  equityCurve: number[];
}

/** Check 3 — independent PnL + metric recomputation (no commission configured). */
export function computeIndependentMetrics(
  trips: IndependentRoundTrip[],
  initialCapital = 100_000,
): IndependentMetrics {
  if (trips.length === 0) {
    return {
      initialCapital,
      closedTrades: 0,
      netProfit: null,
      grossProfit: null,
      grossLoss: null,
      winRate: null,
      profitFactor: null,
      averageTrade: null,
      maxDrawdown: null,
      maxDrawdownSource: 'realized',
      finalEquity: null,
      equityCurve: [],
    };
  }
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let sum = 0;
  let peak = 0;
  let maxDrop = 0;
  const equityCurve = [initialCapital];
  for (const trip of trips) {
    sum += trip.result;
    if (trip.result > 0) {
      grossProfit += trip.result;
      wins += 1;
    } else if (trip.result < 0) {
      grossLoss += trip.result;
    }
    if (sum > peak) peak = sum;
    const drop = peak - sum;
    if (drop > maxDrop) maxDrop = drop;
    equityCurve.push(initialCapital + sum);
  }
  let profitFactor: number | null = null;
  if (grossLoss < 0) profitFactor = grossProfit / Math.abs(grossLoss);
  else if (grossProfit > 0) profitFactor = Number.POSITIVE_INFINITY;
  return {
    initialCapital,
    closedTrades: trips.length,
    netProfit: sum,
    grossProfit,
    grossLoss,
    winRate: wins / trips.length,
    profitFactor,
    averageTrade: sum / trips.length,
    maxDrawdown: maxDrop,
    maxDrawdownSource: 'realized',
    finalEquity: initialCapital + sum,
    equityCurve,
  };
}

export interface ExtensionReportLike {
  ambiguous: boolean;
  closedTrades: number | null;
  netProfit: number | null;
  netProfitSource: string | null;
  grossProfit: number | null;
  grossLoss: number | null;
  winRate: number | null;
  profitFactor: number | null;
  averageTrade: number | null;
  maxDrawdown: number | null;
  maxDrawdownSource: string | null;
  resultUnit: string | null;
  roundTrips: Array<{
    id: string;
    direction: string | null;
    entryPrice: number | null;
    exitPrice: number | null;
    result: number | null;
  }>;
  spark: number[] | null;
}

/** Compare independent recomputation with extension buildStrategyReport + engine stats. */
export function verifyMetrics(
  trades: AuditTrade[],
  extension: ExtensionReportLike,
  engineStats: { trades: number; entries: number; exits: number },
  independent: IndependentMetrics,
  trips: IndependentRoundTrip[],
): string[] {
  const mismatches: string[] = [];
  const entries = trades.filter((trade) => tradeSide(trade.kind) === 'entry').length;
  const exits = trades.filter((trade) => tradeSide(trade.kind) === 'exit').length;
  if (engineStats.trades !== trades.length) {
    mismatches.push(`engine stats.trades ${engineStats.trades} != trades ${trades.length}`);
  }
  if (engineStats.entries !== entries) {
    mismatches.push(`engine stats.entries ${engineStats.entries} != entries ${entries}`);
  }
  if (engineStats.exits !== exits) {
    mismatches.push(`engine stats.exits ${engineStats.exits} != exits ${exits}`);
  }
  if (extension.ambiguous) mismatches.push('extension report is ambiguous');
  if (extension.closedTrades !== independent.closedTrades) {
    mismatches.push(
      `closedTrades extension ${extension.closedTrades} != independent ${independent.closedTrades}`,
    );
  }
  if (extension.resultUnit !== 'money') {
    mismatches.push(`resultUnit extension ${extension.resultUnit} != money`);
  }
  if (extension.netProfitSource !== 'trades') {
    mismatches.push(`netProfitSource extension ${extension.netProfitSource} != trades`);
  }
  if (extension.maxDrawdownSource !== independent.maxDrawdownSource) {
    mismatches.push(
      `maxDrawdownSource extension ${extension.maxDrawdownSource} != ${independent.maxDrawdownSource}`,
    );
  }
  const compare = (label: string, actual: number | null, expected: number | null): void => {
    if (!closeEnough(actual, expected)) {
      mismatches.push(`${label} extension ${String(actual)} != independent ${String(expected)}`);
    }
  };
  compare('netProfit', extension.netProfit, independent.netProfit);
  compare('grossProfit', extension.grossProfit, independent.grossProfit);
  compare('grossLoss', extension.grossLoss, independent.grossLoss);
  compare('winRate', extension.winRate, independent.winRate);
  compare('profitFactor', extension.profitFactor, independent.profitFactor);
  compare('averageTrade', extension.averageTrade, independent.averageTrade);
  compare('maxDrawdown', extension.maxDrawdown, independent.maxDrawdown);
  if (extension.roundTrips.length !== trips.length) {
    mismatches.push(
      `roundTrips extension ${extension.roundTrips.length} != independent ${trips.length}`,
    );
  } else {
    for (let i = 0; i < trips.length; i++) {
      const a = extension.roundTrips[i]!;
      const e = trips[i]!;
      if (
        a.id !== e.id ||
        a.direction !== e.direction ||
        !closeEnough(a.entryPrice, e.entryPrice) ||
        !closeEnough(a.exitPrice, e.exitPrice) ||
        !closeEnough(a.result, e.result)
      ) {
        mismatches.push(
          `roundTrip[${i}] extension ${JSON.stringify(a)} != independent ${JSON.stringify({ id: e.id, direction: e.direction, entryPrice: e.entryPrice, exitPrice: e.exitPrice, result: e.result })}`,
        );
      }
    }
  }
  return mismatches;
}

/** Check 4 — reference rule/fill sequence match (bars, ids, sides, prices). */
export function verifyRules(trades: AuditTrade[], reference: ReferenceFill[]): string[] {
  const mismatches: string[] = [];
  if (trades.length !== reference.length) {
    mismatches.push(`fill count actual ${trades.length} != reference ${reference.length}`);
  }
  const length = Math.min(trades.length, reference.length);
  for (let i = 0; i < length; i++) {
    const actual = trades[i]!;
    const expected = reference[i]!;
    const actualKind = actual.kind.trim().toLowerCase();
    const actualSide = parseSide(actual.direction);
    const actualBar = typeof actual.barIndex === 'number' ? actual.barIndex : null;
    const actualPrice = typeof actual.price === 'number' ? actual.price : null;
    if (
      actualKind !== expected.kind ||
      actual.id !== expected.id ||
      actualSide !== expected.direction ||
      actualBar !== expected.barIndex ||
      !closeEnough(actualPrice, expected.price)
    ) {
      mismatches.push(
        `fill[${i}] actual {kind:${actual.kind}, id:${actual.id}, side:${String(actualSide)}, bar:${String(actualBar)}, price:${String(actualPrice)}} != reference {kind:${expected.kind}, id:${expected.id}, side:${expected.direction}, bar:${expected.barIndex}, price:${expected.price}}`,
      );
    }
  }
  return mismatches;
}

export interface ReportCheckSummary {
  events: string[];
  pairing: string[];
  metrics: string[];
  rules: string[];
}

export interface StrategyAuditReport {
  id: string;
  title: string;
  source: 'catalog' | 'fixture';
  rule: string;
  status: 'PASS' | 'FAIL';
  mismatches: Array<{ check: string; message: string }>;
  bars: {
    count: number;
    firstTime: number;
    lastTime: number;
    windowStart: string;
    windowEnd: string;
  };
  engine: {
    status: string;
    httpStatus: number | null;
    ms: number | null;
    runId: string | null;
    scriptId: string | null;
    scriptName: string | null;
    scriptType: string | null;
    eventCounts: Record<string, number>;
    seriesKeys: string[];
    stats: { trades: number; entries: number; exits: number };
  };
  entries: number;
  exits: number;
  closedTrades: number;
  openPosition: { long: number; short: number; signed: number };
  metrics: {
    initialCapital: number;
    netProfit: number | null;
    grossProfit: number | null;
    grossLoss: number | null;
    winRate: number | null;
    profitFactor: number | null;
    profitFactorInfinite: boolean;
    averageTrade: number | null;
    maxDrawdown: number | null;
    maxDrawdownSource: string;
    finalEquity: number | null;
    equityCurve: number[];
  };
  extensionReport: {
    netProfit: number | null;
    netProfitSource: string | null;
    grossProfit: number | null;
    grossLoss: number | null;
    closedTrades: number | null;
    winRate: number | null;
    profitFactor: number | null;
    averageTrade: number | null;
    maxDrawdown: number | null;
    maxDrawdownSource: string | null;
    resultUnit: string | null;
    ambiguous: boolean;
  };
  samples: {
    entries: AuditTrade[];
    exits: AuditTrade[];
  };
  trades: AuditTrade[];
  referenceFills: ReferenceFill[];
  rawEventsHash: string;
}

export interface LiveAuditReport {
  schema: 'axis.live-run-audit.v1';
  generatedAt: string;
  metadata: {
    exchange: string;
    venueUrl: string;
    symbol: string;
    interval: string;
    barCount: number;
    window: { startTime: number; endTime: number; startIso: string; endIso: string };
    barsSha256: string;
    engineEndpoint: string;
    engineClientHeader: string;
    engineMode: string;
    initialCapital: number;
    commissionAssumption: string;
    fillRule: string;
    ruleSemantics: string;
  };
  strategies: StrategyAuditReport[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    mismatches: number;
    status: 'PASS' | 'FAIL';
  };
}

export function buildStrategyAuditReport(input: {
  id: string;
  title: string;
  source: 'catalog' | 'fixture';
  rule: string;
  bars: AuditBar[];
  engine: StrategyAuditReport['engine'];
  trades: AuditTrade[];
  extensionReport: ExtensionReportLike;
  reference: ReferenceFill[];
  rawEventsHash: string;
}): StrategyAuditReport {
  const { bars, trades, extensionReport, reference } = input;
  const eventMismatches = verifyEvents(trades, bars);
  const pairing = verifyPairing(trades);
  const independent = computeIndependentMetrics(pairing.trips);
  const metricMismatches = verifyMetrics(
    trades,
    extensionReport,
    input.engine.stats,
    independent,
    pairing.trips,
  );
  const ruleMismatches = verifyRules(trades, reference);
  const checks: ReportCheckSummary = {
    events: eventMismatches,
    pairing: pairing.mismatches,
    metrics: metricMismatches,
    rules: ruleMismatches,
  };
  const mismatches: Array<{ check: string; message: string }> = [];
  for (const check of ['events', 'pairing', 'metrics', 'rules'] as const) {
    for (const message of checks[check]) mismatches.push({ check, message });
  }
  const entries = trades.filter((trade) => tradeSide(trade.kind) === 'entry');
  const exits = trades.filter((trade) => tradeSide(trade.kind) === 'exit');
  const signedOpen = pairing.openLong - pairing.openShort;
  const first = bars[0];
  const last = bars[bars.length - 1];
  return {
    id: input.id,
    title: input.title,
    source: input.source,
    rule: input.rule,
    status: mismatches.length === 0 ? 'PASS' : 'FAIL',
    mismatches,
    bars: {
      count: bars.length,
      firstTime: first?.time ?? 0,
      lastTime: last?.time ?? 0,
      windowStart: first ? new Date(first.time * 1000).toISOString() : '',
      windowEnd: last ? new Date(last.time * 1000).toISOString() : '',
    },
    engine: input.engine,
    entries: entries.length,
    exits: exits.length,
    closedTrades: independent.closedTrades,
    openPosition: {
      long: pairing.openLong,
      short: pairing.openShort,
      signed: signedOpen,
    },
    metrics: {
      initialCapital: independent.initialCapital,
      netProfit: independent.netProfit,
      grossProfit: independent.grossProfit,
      grossLoss: independent.grossLoss,
      winRate: independent.winRate,
      profitFactor: Number.isFinite(independent.profitFactor)
        ? independent.profitFactor
        : null,
      profitFactorInfinite: independent.profitFactor === Number.POSITIVE_INFINITY,
      averageTrade: independent.averageTrade,
      maxDrawdown: independent.maxDrawdown,
      maxDrawdownSource: independent.maxDrawdownSource,
      finalEquity: independent.finalEquity,
      equityCurve: independent.equityCurve,
    },
    extensionReport: {
      netProfit: extensionReport.netProfit,
      netProfitSource: extensionReport.netProfitSource,
      grossProfit: extensionReport.grossProfit,
      grossLoss: extensionReport.grossLoss,
      closedTrades: extensionReport.closedTrades,
      winRate: extensionReport.winRate,
      profitFactor: Number.isFinite(extensionReport.profitFactor)
        ? extensionReport.profitFactor
        : null,
      averageTrade: extensionReport.averageTrade,
      maxDrawdown: extensionReport.maxDrawdown,
      maxDrawdownSource: extensionReport.maxDrawdownSource,
      resultUnit: extensionReport.resultUnit,
      ambiguous: extensionReport.ambiguous,
    },
    samples: {
      entries: entries.slice(0, 3),
      exits: exits.slice(0, 3),
    },
    trades,
    referenceFills: reference,
    rawEventsHash: input.rawEventsHash,
  };
}

export function summarizeReport(strategies: StrategyAuditReport[]): LiveAuditReport['summary'] {
  const passed = strategies.filter((strategy) => strategy.status === 'PASS').length;
  const failed = strategies.length - passed;
  const mismatches = strategies.reduce((sum, strategy) => sum + strategy.mismatches.length, 0);
  return {
    total: strategies.length,
    passed,
    failed,
    mismatches,
    status: failed === 0 && mismatches === 0 && strategies.length === 20 ? 'PASS' : 'FAIL',
  };
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null) return '—';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '—';
  return value.toFixed(digits);
}

function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(2)}%`;
}

function formatProfitFactor(metrics: StrategyAuditReport['metrics']): string {
  if (metrics.profitFactorInfinite) return '∞';
  if (metrics.profitFactor === null) return '—';
  return metrics.profitFactor.toFixed(4);
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function renderAuditMarkdown(report: LiveAuditReport, rawJsonPath: string): string {
  const lines: string[] = [];
  lines.push('# Live run audit — 20 strategies (live Bybit bars + hosted PYNE engine)');
  lines.push('');
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`Schema: \`${report.schema}\``);
  lines.push(`Raw JSON report: \`${rawJsonPath}\``);
  lines.push('');
  lines.push('## Live data / engine');
  lines.push('');
  lines.push(`- Exchange / venue: **${report.metadata.exchange}** (${report.metadata.venueUrl})`);
  lines.push(`- Symbol / interval: **${report.metadata.symbol}** / **${report.metadata.interval}**`);
  lines.push(
    `- Bars: **${report.metadata.barCount}** — ${report.metadata.window.startIso} → ${report.metadata.window.endIso} (unix ${report.metadata.window.startTime} → ${report.metadata.window.endTime})`,
  );
  lines.push(`- Bars SHA-256 (JSON of fetched OHLCV array): \`${report.metadata.barsSha256}\``);
  lines.push(
    `- Engine: \`${report.metadata.engineEndpoint}\` (keyless, ${report.metadata.engineClientHeader}, mode ${report.metadata.engineMode})`,
  );
  lines.push(`- Initial capital: ${report.metadata.initialCapital}`);
  lines.push(`- Commission/fees: ${report.metadata.commissionAssumption}`);
  lines.push(`- Fill rule verified: ${report.metadata.fillRule}`);
  lines.push(`- Rule reference semantics: ${report.metadata.ruleSemantics}`);
  lines.push('');
  lines.push('## Root causes surfaced and fixed');
  lines.push('');
  lines.push(
    '- `src/run/run-envelope.ts` fill detection: `strategy.close_all` placement markers / null-comment placement events were counted as fills; long→short reversal closes were dropped because the reversal close shares an id with the new entry fill echo; an unfilled close placement on the final bar became a phantom trade.',
  );
  lines.push(
    '- `src/run/run-envelope.ts` fill pricing: bracket `strategy.exit` stop/limit fills were priced at the bar open instead of the engine pending-order trigger price (clamped by bar open on gaps). Market fills remain at the next bar open.',
  );
  lines.push(
    '- `strat-supertrend`: PYNE `ta.supertrend` is the documented simplified `mid ± factor·ATR` contract (not the TV final-band ratchet); the independent reference matches that documented engine contract and the strategy flip condition (`bull and not bull[1]`, na previous bar is falsy).',
  );
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(
    `**${report.summary.status}** — ${report.summary.passed}/${report.summary.total} strategies PASS, ${report.summary.failed} FAIL, ${report.summary.mismatches} mismatches.`,
  );
  lines.push('');
  lines.push('## Per-strategy results');
  lines.push('');
  lines.push(
    '| Strategy | Source | Bars / window | Entries | Exits | Closed | Net profit | Win rate | Profit factor | Max DD | Verdict |',
  );
  lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const strategy of report.strategies) {
    const windowLabel = `${strategy.bars.count} bars · ${strategy.bars.windowStart} → ${strategy.bars.windowEnd}`;
    lines.push(
      `| \`${strategy.id}\` | ${strategy.source} | ${windowLabel} | ${strategy.entries} | ${strategy.exits} | ${strategy.closedTrades} | ${formatNumber(strategy.metrics.netProfit, 4)} | ${formatPercent(strategy.metrics.winRate)} | ${formatProfitFactor(strategy.metrics)} | ${formatNumber(strategy.metrics.maxDrawdown, 4)} | **${strategy.status}** |`,
    );
  }
  lines.push('');
  lines.push('## Sample entry / exit rows');
  lines.push('');
  lines.push(
    '| Strategy | First entry (id, side, bar, time, qty, price) | First exit (id, side, bar, time, qty, price) |',
  );
  lines.push('| --- | --- | --- |');
  for (const strategy of report.strategies) {
    const entry = strategy.samples.entries[0];
    const exit = strategy.samples.exits[0];
    const entryText = entry
      ? `${entry.id} · ${entry.direction} · bar ${entry.barIndex} · ${new Date((entry.time ?? 0) * 1000).toISOString()} · qty ${entry.qty} · ${entry.price}`
      : '—';
    const exitText = exit
      ? `${exit.id} · ${exit.direction} · bar ${exit.barIndex} · ${new Date((exit.time ?? 0) * 1000).toISOString()} · qty ${exit.qty} · ${exit.price}`
      : '—';
    lines.push(`| \`${strategy.id}\` | ${escapeCell(entryText)} | ${escapeCell(exitText)} |`);
  }
  lines.push('');
  lines.push('## Rule descriptions');
  lines.push('');
  for (const strategy of report.strategies) {
    lines.push(`- \`${strategy.id}\`: ${strategy.rule}`);
  }
  lines.push('');
  const failures = report.strategies.filter((strategy) => strategy.status === 'FAIL');
  if (failures.length > 0) {
    lines.push('## Failures (exact mismatches)');
    lines.push('');
    for (const strategy of failures) {
      lines.push(`### \`${strategy.id}\` — FAIL`);
      lines.push('');
      for (const mismatch of strategy.mismatches) {
        lines.push(`- [${mismatch.check}] ${mismatch.message}`);
      }
      lines.push('');
    }
  }
  lines.push('## Checks applied to all 20 strategies');
  lines.push('');
  lines.push(
    '1. **Events**: every entry/exit has valid side/kind, qty > 0, price > 0, timestamp/barIndex matching a fetched bar, price inside that bar [low, high], market fills at bar open (bracket stop/limit at trigger price per engine pending-order rule).',
  );
  lines.push(
    '2. **Chronology + pairing**: non-decreasing bars/times, entries precede exits, no orphan/over-closing exit, FIFO/partial/close_all/reversal pairing per `src/shared/strategy-metrics.ts`, direction and quantity reconciliation, open position = signed entries − signed exits.',
  );
  lines.push(
    '3. **Independent recomputation**: per-round-trip PnL (long qty×(exit−entry), short qty×(entry−exit), commission 0), net profit, gross profit, gross loss, closed trades, win rate, profit factor, average trade, max drawdown (realized peak-to-trough), final equity (initial capital + realized PnL); compared exactly (relative 1e-9 float noise) against engine fill stats and extension `buildStrategyReport` output.',
  );
  lines.push(
    '4. **Rule check**: independent reference indicator + broker simulation per strategy verifies every actual fill bar/id/side/price against the strategy condition, next-bar-open market fills, bracket trigger prices, reversal and close_all semantics.',
  );
  lines.push('');
  return lines.join('\n');
}

export interface VerificationResult {
  ok: boolean;
  token: string;
  errors: string[];
}

/** Machine-checkable verifier for the persisted live audit report. */
export function verifyAuditReport(report: unknown): VerificationResult {
  const errors: string[] = [];
  if (!report || typeof report !== 'object') {
    return {
      ok: false,
      token: 'LIVE_RUN_AUDIT_INVALID',
      errors: ['report is not an object'],
    };
  }
  const data = report as Partial<LiveAuditReport>;
  if (data.schema !== 'axis.live-run-audit.v1') {
    errors.push(`schema ${String(data.schema)} != axis.live-run-audit.v1`);
  }
  const metadata = data.metadata;
  if (!metadata) {
    errors.push('missing metadata');
  } else {
    if (metadata.exchange !== 'bybit') errors.push(`exchange ${String(metadata.exchange)} != bybit`);
    if (metadata.symbol !== 'BTC/USDT') errors.push(`symbol ${String(metadata.symbol)} != BTC/USDT`);
    if (metadata.interval !== '1h') errors.push(`interval ${String(metadata.interval)} != 1h`);
    if (!Number.isFinite(metadata.barCount) || metadata.barCount < 50) {
      errors.push(`barCount ${String(metadata.barCount)} too small`);
    }
    if (!/^[0-9a-f]{64}$/.test(String(metadata.barsSha256 ?? ''))) {
      errors.push('barsSha256 missing/invalid');
    }
    if (metadata.engineEndpoint !== 'https://pynescript.online') {
      errors.push(`engineEndpoint ${String(metadata.engineEndpoint)} != https://pynescript.online`);
    }
  }
  const strategies = Array.isArray(data.strategies) ? data.strategies : [];
  if (strategies.length !== 20) errors.push(`strategy count ${strategies.length} != 20`);
  const ids = strategies.map((strategy) => strategy.id);
  if (new Set(ids).size !== ids.length) errors.push('duplicate strategy ids');
  for (const expected of EXPECTED_STRATEGY_IDS) {
    if (!ids.includes(expected)) errors.push(`missing strategy ${expected}`);
  }
  let mismatchCount = 0;
  let passed = 0;
  for (const strategy of strategies) {
    if (strategy.status !== 'PASS') {
      errors.push(`strategy ${strategy.id} status ${strategy.status}`);
    } else {
      passed += 1;
    }
    const mismatches = Array.isArray(strategy.mismatches) ? strategy.mismatches : [];
    mismatchCount += mismatches.length;
    if (mismatches.length > 0) {
      errors.push(`strategy ${strategy.id} has ${mismatches.length} mismatch(es)`);
    }
    if (!Array.isArray(strategy.trades) || strategy.trades.length === 0) {
      errors.push(`strategy ${strategy.id} has no trades`);
    }
    if (!Array.isArray(strategy.referenceFills) || strategy.referenceFills.length === 0) {
      errors.push(`strategy ${strategy.id} has no reference fills`);
    }
    if (strategy.entries < 1 || strategy.exits < 1) {
      errors.push(`strategy ${strategy.id} has entries=${strategy.entries} exits=${strategy.exits}`);
    }
    if (typeof strategy.rawEventsHash !== 'string' || !/^[0-9a-f]{64}$/.test(strategy.rawEventsHash)) {
      errors.push(`strategy ${strategy.id} rawEventsHash missing/invalid`);
    }
    if (strategy.extensionReport?.ambiguous !== false) {
      errors.push(`strategy ${strategy.id} extension report ambiguous`);
    }
    if (
      strategy.trades &&
      strategy.referenceFills &&
      strategy.trades.length !== strategy.referenceFills.length
    ) {
      errors.push(
        `strategy ${strategy.id} trades ${strategy.trades.length} != referenceFills ${strategy.referenceFills.length}`,
      );
    }
  }
  const summary = data.summary;
  if (!summary) {
    errors.push('missing summary');
  } else {
    if (summary.total !== 20) errors.push(`summary.total ${summary.total} != 20`);
    if (summary.passed !== 20) errors.push(`summary.passed ${summary.passed} != 20`);
    if (summary.failed !== 0) errors.push(`summary.failed ${summary.failed} != 0`);
    if (summary.mismatches !== 0) errors.push(`summary.mismatches ${summary.mismatches} != 0`);
    if (summary.status !== 'PASS') errors.push(`summary.status ${summary.status} != PASS`);
  }
  const ok =
    errors.length === 0 &&
    strategies.length === 20 &&
    passed === 20 &&
    mismatchCount === 0;
  return {
    ok,
    token: ok
      ? `LIVE_RUN_AUDIT_OK strategies=20 passed=20 failed=0 mismatches=0 bars=${metadata?.barCount} sha256=${metadata?.barsSha256}`
      : `LIVE_RUN_AUDIT_FAIL errors=${errors.length}`,
    errors,
  };
}
