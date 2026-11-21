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

import { describe, expect, test } from 'bun:test';
import type { OhlcvBar } from '../mock-bars';
import {
  type CandleFetchLike,
  type SpotVenueConfig,
  clampCount,
  defaultFetch,
  fetchSpotKlines,
  finite,
  intervalNotSupported,
} from './vendor-bars';

const BAR: OhlcvBar = { time: 1_700_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 };

function barAt(time: number): OhlcvBar {
  return { ...BAR, time };
}

function makeVenue(overrides: Partial<SpotVenueConfig<string>> = {}): SpotVenueConfig<string> {
  return {
    tag: 'demo',
    maxBars: 10,
    timeoutMs: 1234,
    mapInterval: (interval) =>
      interval === 'bad'
        ? { ok: false, error: 'AXIS demo: interval bad is not supported.' }
        : { ok: true, value: interval.toUpperCase() },
    symbolToId: (symbol) => (symbol === 'ok' ? 'OKID' : ''),
    symbolError: 'AXIS demo: symbol must be pair form.',
    buildUrl: (id, interval, count, nowMs) =>
      `https://demo.test/${id}?i=${interval}&n=${count}&t=${nowMs}`,
    parseBody: () => ({ bars: [barAt(1), barAt(2), barAt(3)] }),
    ...overrides,
  };
}

function fetchReturning(status: number, body: string): CandleFetchLike {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  });
}

describe('finite', () => {
  test('accepts finite numbers and numeric strings', () => {
    expect(finite(5)).toBe(5);
    expect(finite('3.5')).toBe(3.5);
    expect(finite(0)).toBe(0);
  });

  test('rejects non-finite and non-numeric input', () => {
    expect(finite(Number.POSITIVE_INFINITY)).toBeNull();
    expect(finite(Number.NaN)).toBeNull();
    expect(finite('abc')).toBeNull();
    expect(finite('Infinity')).toBeNull();
  });
});

describe('clampCount', () => {
  test('falls back to maxBars for missing, non-finite, or non-positive input', () => {
    expect(clampCount(undefined, 300)).toBe(300);
    expect(clampCount(Number.NaN, 300)).toBe(300);
    expect(clampCount(Number.POSITIVE_INFINITY, 300)).toBe(300);
    expect(clampCount(0, 300)).toBe(300);
    expect(clampCount(-5, 300)).toBe(300);
  });

  test('floors and clamps to maxBars and the mock cap', () => {
    expect(clampCount(7.9, 300)).toBe(7);
    expect(clampCount(500, 300)).toBe(300);
    expect(clampCount(50000, 30000)).toBe(20_000);
  });
});

describe('intervalNotSupported', () => {
  test('uses the trimmed label', () => {
    expect(intervalNotSupported('bybit', ' 5x ')).toEqual({
      ok: false,
      error: 'AXIS bybit: interval 5x is not supported.',
    });
  });

  test('falls back to (empty) for blank input', () => {
    expect(intervalNotSupported('coinbase', '   ')).toEqual({
      ok: false,
      error: 'AXIS coinbase: interval (empty) is not supported.',
    });
  });
});

describe('fetchSpotKlines', () => {
  test('happy path returns bars sliced to the clamped count and the built url', async () => {
    const bars = await fetchSpotKlines(
      makeVenue({ parseBody: () => ({ bars: [barAt(1), barAt(2), barAt(3), barAt(4), barAt(5), barAt(6)] }) }),
      { symbol: 'ok', timeframe: '1h', limit: 3, nowMs: 1_700_000_000_000, fetchImpl: fetchReturning(200, '{}') },
    );
    expect(bars.ok).toBe(true);
    if (bars.ok) {
      expect(bars.bars.map((b) => b.time)).toEqual([4, 5, 6]);
      expect(bars.endpoint).toBe('https://demo.test/OKID?i=1H&n=3&t=1700000000000');
    }
  });

  test('rejects an unresolvable symbol before fetching', async () => {
    let called = false;
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'nope',
      timeframe: '1h',
      fetchImpl: async () => {
        called = true;
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    expect(called).toBe(false);
    expect(result).toEqual({ ok: false, error: 'AXIS demo: symbol must be pair form.' });
  });

  test('rejects an unsupported interval', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: 'bad',
      fetchImpl: fetchReturning(200, '{}'),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: interval bad is not supported.' });
  });

  test('pre-aborted signal short-circuits without fetching', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    let called = false;
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      signal: ctrl.signal,
      fetchImpl: async () => {
        called = true;
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    expect(called).toBe(false);
    expect(result).toEqual({ ok: false, error: 'AXIS demo: fetch aborted.', reason: 'aborted' });
  });

  test('a fetch that throws after the caller aborted reports aborted', async () => {
    const ctrl = new AbortController();
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      signal: ctrl.signal,
      fetchImpl: async () => {
        ctrl.abort();
        throw new Error('boom');
      },
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: fetch aborted.', reason: 'aborted' });
  });

  test('a throwing fetch becomes a request-failed error', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: async () => {
        throw new Error('socket hangup');
      },
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: request failed (socket hangup).' });
  });

  test('a failing text() becomes a response-read error', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => {
          throw new Error('stream gone');
        },
      }),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: response read failed (stream gone).' });
  });

  test('non-2xx echoes the body slice by default', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: fetchReturning(503, 'upstream broke'),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: HTTP 503: upstream broke' });
  });

  test('non-2xx with empty body omits the detail suffix', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: fetchReturning(500, ''),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: HTTP 500' });
  });

  test('non-2xx uses the venue httpErrorDetail hook when provided', async () => {
    const result = await fetchSpotKlines(
      makeVenue({ httpErrorDetail: (text) => (text.includes('x') ? 'parsed detail' : '') }),
      { symbol: 'ok', timeframe: '1h', fetchImpl: fetchReturning(418, 'x') },
    );
    expect(result).toEqual({ ok: false, error: 'AXIS demo: HTTP 418: parsed detail' });
  });

  test('non-JSON body is reported', async () => {
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: fetchReturning(200, 'not json'),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: non-JSON body.' });
  });

  test('parseBody error is surfaced verbatim', async () => {
    const result = await fetchSpotKlines(
      makeVenue({ parseBody: () => ({ error: 'AXIS demo: bad shape.' }) }),
      { symbol: 'ok', timeframe: '1h', fetchImpl: fetchReturning(200, '{}') },
    );
    expect(result).toEqual({ ok: false, error: 'AXIS demo: bad shape.' });
  });

  test('zero parsed bars reports no candles', async () => {
    const result = await fetchSpotKlines(makeVenue({ parseBody: () => ({ bars: [] }) }), {
      symbol: 'ok',
      timeframe: '1h',
      fetchImpl: fetchReturning(200, '{}'),
    });
    expect(result).toEqual({ ok: false, error: 'AXIS demo: no candles.' });
  });

  test('a throwing parseBody is caught by the outer guard', async () => {
    const result = await fetchSpotKlines(
      makeVenue({
        parseBody: () => {
          throw new Error('kaboom');
        },
      }),
      { symbol: 'ok', timeframe: '1h', fetchImpl: fetchReturning(200, '{}') },
    );
    expect(result).toEqual({ ok: false, error: 'AXIS demo: unexpected failure: kaboom' });
  });

  test('passes timeout and nowMs through (invalid timeout falls back to venue default)', async () => {
    const seen: string[] = [];
    const result = await fetchSpotKlines(makeVenue(), {
      symbol: 'ok',
      timeframe: '1h',
      timeoutMs: Number.NaN,
      nowMs: 4242,
      fetchImpl: async (input) => {
        seen.push(String(input));
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    expect(result.ok).toBe(true);
    expect(seen[0]).toBe('https://demo.test/OKID?i=1H&n=10&t=4242');
  });
});

describe('defaultFetch', () => {
  test('wraps globalThis.fetch and exposes text()', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) =>
      new Response(`ok:${String(input)}`, { status: 201 })) as typeof fetch;
    try {
      const res = await defaultFetch('https://example.test/x', { method: 'GET' });
      expect(res.status).toBe(201);
      expect(res.ok).toBe(true);
      expect(await res.text()).toBe('ok:https://example.test/x');
    } finally {
      globalThis.fetch = original;
    }
  });
});
