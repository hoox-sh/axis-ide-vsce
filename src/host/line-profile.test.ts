// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, test } from 'bun:test';
import {
  formatPct,
  hottestLines,
  normalizeRunProfile,
  profileLineMap,
  runTotalMs,
} from './line-profile';

describe('normalizeRunProfile', () => {
  test('unwraps profile and meta.profile payloads', () => {
    const lines = [{ line: 3, ms: 4, execs: 2 }];
    expect(normalizeRunProfile({ profile: { lines } })?.lines[0]).toEqual({
      line: 3,
      ms: 4,
      execs: 2,
      pct: 100,
    });
    expect(normalizeRunProfile({ meta: { profile: { lines } } })?.lines.length).toBe(1);
    expect(normalizeRunProfile({ runProfile: { lines } })?.lines.length).toBe(1);
  });

  test('recomputes pct from Σ line ms instead of trusting inbound pct', () => {
    const profile = normalizeRunProfile({
      lines: [
        { line: 1, ms: 75, execs: 1, pct: 99 },
        { line: 2, ms: 25, execs: 1, pct: 1 },
      ],
    });
    expect(profile).not.toBeNull();
    expect(profile?.lines[0]?.pct).toBe(75);
    expect(profile?.lines[1]?.pct).toBe(25);
  });

  test('accepts map and tuple rows and merges duplicate lines', () => {
    const mapProfile = normalizeRunProfile({ line_stats: { '12': { ms: 2, execs: 1 } } });
    expect(mapProfile?.lines[0]?.line).toBe(12);
    const keyed = normalizeRunProfile({
      line_stats: { '12': { line: 99, ms: 2, execs: 1 } },
    });
    expect(keyed?.lines[0]?.line).toBe(12);
    const tupleProfile = normalizeRunProfile({
      lines: [
        [2, 3, 1],
        [2, 1, 1],
      ],
    });
    expect(tupleProfile?.lines[0]?.ms).toBe(4);
    expect(tupleProfile?.lines[0]?.execs).toBe(2);
  });

  test('accepts string numbers and alternate field names', () => {
    const profile = normalizeRunProfile({
      total_ms: '12.5',
      bar_count: '50',
      mode: 'interpret',
      run_id: 'run-7',
      lines: [
        { line_no: '4', time_ms: '2.5', executions: '3' },
        { ln: 5, time: 1, calls: 2 },
        { lineno: 6, elapsed_ms: 0.5, exec_count: 1 },
      ],
    });
    expect(profile?.totalMs).toBe(12.5);
    expect(profile?.bars).toBe(50);
    expect(profile?.mode).toBe('interpret');
    expect(profile?.runId).toBe('run-7');
    expect(profile?.lines.map((l) => l.line)).toEqual([4, 5, 6]);
    expect(profile?.lines[0]).toEqual({ line: 4, ms: 2.5, execs: 3, pct: 62.5 });
  });

  test('skips rows without a usable 1-based line', () => {
    const profile = normalizeRunProfile({
      lines: [
        { ms: 5 },
        { line: 0, ms: 5 },
        { line: -2, ms: 5 },
        { line: 2, ms: 10 },
        'not-a-row',
        null,
        [0, 1, 1],
      ],
    });
    expect(profile?.lines).toEqual([{ line: 2, ms: 10, execs: 0, pct: 100 }]);
  });

  test('keeps phase-only profiles but rejects empty payloads', () => {
    const phase = normalizeRunProfile({ total_ms: 12.5, phases: { parse_ms: 1, eval_ms: 10 } });
    expect(phase?.totalMs).toBe(12.5);
    expect(phase?.lines).toEqual([]);
    expect(phase?.phases).toEqual({ parse_ms: 1, eval_ms: 10 });
    expect(normalizeRunProfile({ status: 'success' })).toBeNull();
    expect(normalizeRunProfile({ phases: { bad: 'x' } })).toBeNull();
    expect(normalizeRunProfile(null)).toBeNull();
  });

  test('falls back to a supplied total when the payload has no line data', () => {
    const profile = normalizeRunProfile(null, 42.5);
    expect(profile).toEqual({ totalMs: 42.5, lines: [] });
    expect(normalizeRunProfile(undefined, -1)).toBeNull();
    expect(normalizeRunProfile(undefined, Number.NaN)).toBeNull();
    const withBars = normalizeRunProfile({ bars: 10 });
    expect(withBars).toEqual({
      totalMs: undefined,
      bars: 10,
      mode: undefined,
      phases: undefined,
      lines: [],
      runId: undefined,
    });
  });

  test('ignores non-numeric and negative timing fields', () => {
    const profile = normalizeRunProfile({
      total_ms: 'nope',
      bars: -3,
      lines: [{ line: 1, ms: 'bad', execs: 'bad' }],
    });
    expect(profile?.totalMs).toBeUndefined();
    expect(profile?.bars).toBeUndefined();
    expect(profile?.lines[0]).toEqual({ line: 1, ms: 0, execs: 0, pct: 0 });
  });

  test('accepts an array payload and primitive bodies', () => {
    const arrayProfile = normalizeRunProfile([{ line: 1, ms: 5 }]);
    expect(arrayProfile?.lines[0]?.line).toBe(1);
    const primitive = normalizeRunProfile('nope', 10);
    expect(primitive).toEqual({ totalMs: 10, lines: [] });
  });

  test('reads scalar map values and elapsedMs rows', () => {
    const scalarMap = normalizeRunProfile({ line_stats: { '3': 5 } });
    expect(scalarMap?.lines[0]).toEqual({ line: 3, ms: 5, execs: 0, pct: 100 });
    const elapsed = normalizeRunProfile({ lines: [{ line: 2, elapsedMs: 4 }] });
    expect(elapsed?.lines[0]?.ms).toBe(4);
  });
});

describe('profileLineMap', () => {
  test('merges duplicate rows and recomputes shares', () => {
    const map = profileLineMap({
      lines: [
        { line: 1, ms: 10, execs: 1, pct: 1 },
        { line: 1, ms: 10, execs: 1, pct: 1 },
        { line: 2, ms: 20, execs: 2, pct: 1 },
        { line: 0, ms: 99, execs: 9, pct: 1 },
      ],
    });
    expect(map.get(1)).toEqual({ line: 1, ms: 20, execs: 2, pct: 50 });
    expect(map.get(2)).toEqual({ line: 2, ms: 20, execs: 2, pct: 50 });
    expect(map.has(0)).toBe(false);
  });

  test('returns an empty map without lines', () => {
    expect(profileLineMap(undefined).size).toBe(0);
    expect(profileLineMap({ lines: [] }).size).toBe(0);
  });

  test('keeps zero totals at 0%', () => {
    const map = profileLineMap({ lines: [{ line: 3, ms: 0, execs: 4, pct: 0 }] });
    expect(map.get(3)?.pct).toBe(0);
  });
});

describe('formatPct', () => {
  test('formats compact percentages', () => {
    expect(formatPct(0)).toBe('0%');
    expect(formatPct(-1)).toBe('0%');
    expect(formatPct(Number.NaN)).toBe('0%');
    expect(formatPct(0.05)).toBe('<0.1%');
    expect(formatPct(4.26)).toBe('4.3%');
    expect(formatPct(42.6)).toBe('43%');
    // The 10% boundary must not render as "10.0%" while 10 renders "10%".
    expect(formatPct(9.94)).toBe('9.9%');
    expect(formatPct(9.96)).toBe('10%');
    expect(formatPct(10)).toBe('10%');
  });
});

describe('hottestLines', () => {
  test('ranks by share then ms and caps the list', () => {
    const profile = normalizeRunProfile({
      lines: [
        { line: 1, ms: 10 },
        { line: 2, ms: 30 },
        { line: 3, ms: 20 },
        { line: 4, ms: 5 },
      ],
    });
    expect([...hottestLines(profile, 2)]).toEqual([2, 3]);
    expect([...hottestLines(profile)]).toEqual([2, 3, 1]);
    expect([...hottestLines(profile, 0)]).toEqual([]);
    expect([...hottestLines(undefined)]).toEqual([]);
  });

  test('breaks pct ties with ms', () => {
    const profile = normalizeRunProfile({
      lines: [
        { line: 1, ms: 10 },
        { line: 2, ms: 10 },
        { line: 3, ms: 5 },
      ],
    });
    // Lines 1 and 2 tie at 40%; line 3 is 20%.
    const hot = hottestLines(profile, 3);
    expect(hot.has(1)).toBe(true);
    expect(hot.has(2)).toBe(true);
    expect(hot.has(3)).toBe(true);
  });
});

describe('runTotalMs', () => {
  test('reads a run total from the result envelope as the hover fallback', () => {
    expect(runTotalMs({ meta: { ms: 42.5 } })).toBe(42.5);
    expect(runTotalMs({ ms: 7 })).toBe(7);
    expect(runTotalMs({ totalMs: 9 })).toBe(9);
    expect(runTotalMs({ total_ms: '11' })).toBe(11);
    expect(runTotalMs({ meta: { profile: { lines: [] } } })).toBeUndefined();
    expect(runTotalMs(null)).toBeUndefined();
    expect(runTotalMs('ok')).toBeUndefined();
    expect(runTotalMs({ ms: -2 })).toBeUndefined();
    expect(runTotalMs({ ms: -2, meta: { ms: 30 } })).toBe(30);
    expect(runTotalMs({ ms: 'bad', totalMs: 9 })).toBe(9);
  });

  test('prefers line ms over the envelope total', () => {
    const withFallback = normalizeRunProfile(
      { profile: { lines: [{ line: 2, ms: 5 }] } },
      runTotalMs({ meta: { ms: 30 } }),
    );
    expect(withFallback?.totalMs).toBe(5);
    const phaseOnly = normalizeRunProfile({ phases: { eval_ms: 3 } }, runTotalMs({ ms: 30 }));
    expect(phaseOnly?.totalMs).toBe(30);
  });
});
