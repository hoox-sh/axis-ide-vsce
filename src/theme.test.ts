// Copyright (C) 2026 jango_blockchained
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

const root = join(import.meta.dir, '..');

type ThemeFile = {
  name?: string;
  type?: string;
  colors?: Record<string, string>;
  tokenColors?: Array<{ scope?: string | string[]; settings?: { foreground?: string } }>;
  semanticTokenColors?: Record<string, string>;
};

function load(name: string): ThemeFile {
  return JSON.parse(readFileSync(join(root, 'themes', name), 'utf8')) as ThemeFile;
}

function scopesOf(theme: ThemeFile): string[] {
  const out: string[] = [];
  for (const rule of theme.tokenColors ?? []) {
    const scope = rule.scope;
    if (typeof scope === 'string') out.push(scope);
    else if (Array.isArray(scope)) out.push(...scope);
  }
  return out;
}

function foreground(theme: ThemeFile, scope: string): string | undefined {
  for (const rule of theme.tokenColors ?? []) {
    const scopes = typeof rule.scope === 'string' ? [rule.scope] : (rule.scope ?? []);
    if (scopes.includes(scope)) return rule.settings?.foreground;
  }
  return undefined;
}

/** Every distinct syntax foreground across TextMate rules + semantic tokens. */
function syntaxPalette(theme: ThemeFile): Set<string> {
  const out = new Set<string>();
  for (const rule of theme.tokenColors ?? []) {
    const fg = rule.settings?.foreground;
    if (fg) out.add(fg.toLowerCase());
  }
  for (const value of Object.values(theme.semanticTokenColors ?? {})) {
    if (typeof value === 'string') out.add(value.toLowerCase());
  }
  return out;
}

describe('HOOX AXIS color themes', () => {
  test('package contributes a dark and a light theme', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      contributes?: { themes?: Array<{ label: string; uiTheme: string; path: string }> };
    };
    const themes = pkg.contributes?.themes ?? [];
    expect(themes.map((t) => t.label)).toEqual(['HOOX AXIS', 'HOOX AXIS Light']);
    expect(themes.map((t) => t.uiTheme)).toEqual(['vs-dark', 'vs']);
    expect(themes.map((t) => t.path)).toEqual([
      './themes/hoox-axis-dark-color-theme.json',
      './themes/hoox-axis-light-color-theme.json',
    ]);
  });

  test('dark theme colors pine scopes, series tokens, and chart greens/reds', () => {
    const theme = load('hoox-axis-dark-color-theme.json');
    expect(theme.name).toBe('HOOX AXIS');
    expect(theme.type).toBe('dark');
    expect(theme.colors?.['editor.background']).toBe('#030304');
    expect(theme.colors?.['editor.foreground']).toBe('#eeeeee');
    expect(theme.colors?.['charts.green']).toBe('#2f9e90');
    expect(theme.colors?.['charts.red']).toBe('#e0706c');
    const scopes = scopesOf(theme);
    for (const scope of [
      'variable.language.series.pinescript',
      'support.function.plot.pinescript',
      'keyword.control.flow.pinescript',
      'constant.language.na.pinescript',
      'comment.line.double-slash.pinescript',
    ]) {
      expect(scopes).toContain(scope);
    }
    expect(foreground(theme, 'keyword.control.flow.pinescript')).toBe('#939fff');
    expect(foreground(theme, 'string.quoted.double.pinescript')).toBe('#bcc3f7');
    expect(foreground(theme, 'constant.numeric.integer.pinescript')).toBe('#cacef5');
    expect(foreground(theme, 'support.function.builtin.pinescript')).toBe('#939fff');
    expect(foreground(theme, 'variable.language.series.pinescript')).toBe('#eeeeee');
    expect(foreground(theme, 'comment.line.double-slash.pinescript')).toBe('#7c7d7f');
    expect(theme.semanticTokenColors?.keyword).toBe('#939fff');
    expect(theme.semanticTokenColors?.string).toBe('#bcc3f7');
    expect(theme.semanticTokenColors?.number).toBe('#cacef5');
    expect(theme.semanticTokenColors?.series).toBe('#cacef5');
    expect(theme.semanticTokenColors?.['*.simple']).toBe('#939fff');
    // The syntax palette stays small: text, comment, accent, string,
    // number/type/series, and `na`. New token colors must join one of these.
    expect(syntaxPalette(theme).size).toBe(6);
  });

  test('light theme keeps the same pine scopes on a light surface', () => {
    const theme = load('hoox-axis-light-color-theme.json');
    expect(theme.type).toBe('light');
    expect(theme.colors?.['editor.background']).toBe('#fbfbfe');
    expect(theme.colors?.['editor.foreground']).toBe('#1a1b24');
    expect(theme.colors?.['charts.green']).toBe('#2f9e90');
    expect(theme.colors?.['charts.red']).toBe('#e0706c');
    expect(scopesOf(theme)).toContain('support.function.builtin.pinescript');
    expect(foreground(theme, 'keyword.control.flow.pinescript')).toBe('#4a59c4');
    expect(foreground(theme, 'string.quoted.double.pinescript')).toBe('#2e9e58');
    expect(foreground(theme, 'constant.numeric.integer.pinescript')).toBe('#c1a069');
    expect(foreground(theme, 'support.function.builtin.pinescript')).toBe('#4a59c4');
    expect(foreground(theme, 'variable.language.series.pinescript')).toBe('#1a1b24');
    expect(theme.semanticTokenColors?.series).toBe('#c1a069');
    expect(theme.semanticTokenColors?.keyword).not.toBe('#c4b5fd');
    // Same six-color budget as the dark theme.
    expect(syntaxPalette(theme).size).toBe(6);
  });
});
