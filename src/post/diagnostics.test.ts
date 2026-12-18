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
import { diagnosePost, pineRanges } from './diagnostics';

describe('diagnosePost', () => {
  test('clean document produces no diagnostics', () => {
    expect(diagnosePost('[b]hi[/b]\n\n[list]\n[*] one\n[/list]\n')).toEqual([]);
  });

  test('unclosed tag is an error on the tag line', () => {
    const diags = diagnosePost('[b]bold\nplain');
    const unclosed = diags.find((d) => d.code === 'unclosed-tag');
    expect(unclosed).toBeDefined();
    expect(unclosed?.severity).toBe('error');
    expect(unclosed?.line).toBe(0);
  });

  test('mismatched close is an error', () => {
    const diags = diagnosePost('[b]x[/i]');
    expect(diags.some((d) => d.code === 'mismatched-close' && d.severity === 'error')).toBe(true);
  });

  test('orphan close is an error', () => {
    const diags = diagnosePost('hello [/b]');
    expect(diags.some((d) => d.code === 'orphan-close' && d.severity === 'error')).toBe(true);
  });

  test('unknown tag is a warning, not an error', () => {
    const diags = diagnosePost('[blink]hi[/blink]');
    const hit = diags.find((d) => d.code === 'unknown-tag');
    expect(hit?.severity).toBe('warning');
  });

  test('invalid list value is a warning with the dedicated code', () => {
    const diags = diagnosePost('[list=2]\n[*] x\n[/list]');
    const hit = diags.find((d) => d.code === 'invalid-list-value');
    expect(hit?.severity).toBe('warning');
    expect(diags.some((d) => d.code === 'unknown-tag')).toBe(false);
  });

  test('[list] and [list=1] produce no invalid-list-value diagnostic', () => {
    expect(diagnosePost('[list]\n[*] x\n[/list]').some((d) => d.code === 'invalid-list-value')).toBe(false);
    expect(diagnosePost('[list=1]\n[*] x\n[/list]').some((d) => d.code === 'invalid-list-value')).toBe(false);
  });

  test('uppercase tags produce an information hint, not an error', () => {
    const diags = diagnosePost('[B]hi[/B]');
    const hit = diags.find((d) => d.code === 'tag-case');
    expect(hit?.severity).toBe('information');
    expect(diags.every((d) => d.severity !== 'error')).toBe(true);
  });

  test('tags inside [pine] blocks produce nothing (raw content)', () => {
    const diags = diagnosePost('[pine]\n[UNCLOSED [tag\ncontent\n[/pine]\n[b]ok[/b]');
    expect(diags).toEqual([]);
  });

  test('pine range detection is unterminated-safe', () => {
    expect(pineRanges('[pine]never closed\n[b]')).toEqual([[0, '[pine]never closed\n[b]'.length]]);
    expect(pineRanges('no blocks here')).toEqual([]);
  });

  test('maps diagnostics back across CRLF, CR-only, and BOM normalization', () => {
    const crlf = 'ok\r\nsay [wat]x[/wat]\r\n';
    const crlfHit = diagnosePost(crlf).find((d) => d.code === 'unknown-tag');
    expect(crlfHit?.line).toBe(1);
    expect(crlf.split('\r\n')[1]?.slice(crlfHit!.character, crlfHit!.endCharacter)).toBe('[wat]');

    const cr = 'ok\rsay [wat]x[/wat]';
    const crHit = diagnosePost(cr).find((d) => d.code === 'unknown-tag');
    expect(crHit?.line).toBe(1);
    expect(cr.split('\r')[1]?.slice(crHit!.character, crHit!.endCharacter)).toBe('[wat]');

    const bom = '\uFEFFok\n[wat]';
    const bomHit = diagnosePost(bom).find((d) => d.code === 'unknown-tag');
    expect(bomHit?.line).toBe(1);
    expect(bomHit?.character).toBe(0);
    expect(bomHit?.endCharacter).toBe(5);
  });

  test('diagnostic ranges cover the offending tag', () => {
    const text = 'ok\nsay [wat]x[/wat] please';
    const diags = diagnosePost(text);
    const hit = diags.find((d) => d.code === 'unknown-tag');
    expect(hit?.line).toBe(1);
    const line = text.split('\n')[1];
    expect(line.slice(hit!.character, hit!.endCharacter)).toBe('[wat]');
  });
});

describe('diagnosePost ranges', () => {
  test('unterminated tag on the line falls back to a single-char range', () => {
    const text = 'intro\n[b bold\noutro';
    const diags = diagnosePost(text);
    const hit = diags.find((d) => d.code === 'unclosed-tag');
    expect(hit).toBeDefined();
    expect(hit?.line).toBe(1);
    // The `[` at the start of the line: no `]` on the line, so the range is one char.
    expect(hit?.character).toBe(0);
    expect(hit?.endCharacter).toBe(1);
  });
});
