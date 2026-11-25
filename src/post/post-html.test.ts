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
import { LAYOUT_CHOICES } from './layout';
import { previewPostBody, renderPostHtml } from './post-html';

describe('renderPostHtml', () => {
  const html = () => renderPostHtml('abc', { layout: null, openLayout: true });

  test('dialog is native, labelled, and lists the four layouts with per-post last', () => {
    const page = html();
    expect(page).toContain('<dialog id="layout-dialog" aria-labelledby="layout-title"');
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain('aria-modal');
    expect(page).toContain('<h1 id="layout-title">Where should posts be saved?</h1>');
    expect(page).toContain(
      'This choice is kept for this workspace. It does not move posts you already saved.',
    );
    expect(page).toContain('<fieldset id="layout-choices"><legend>Layout</legend>');
    expect(page).toContain('method="dialog"');
    expect(page).toContain('>Save here</button>');
    expect(page).toContain('>Cancel</button>');
    expect(page).toContain('showModal()');
    expect(page).toContain('dialog:modal { overscroll-behavior: contain; }');
    expect(page).not.toMatch(/<input[^>]*\schecked/);
    const values = [...page.matchAll(/name="layout" value="([^"]+)"/g)].map((match) => match[1]);
    expect(values).toEqual(['root', 'media', 'post', 'per-post']);
    let cursor = 0;
    for (const choice of LAYOUT_CHOICES) {
      const at = page.indexOf(choice.label.replaceAll('<', '&lt;').replaceAll('>', '&gt;'), cursor);
      expect(at).toBeGreaterThan(cursor - 1);
      cursor = at;
    }
    expect(page).toContain('Recommended: this is the versioned layout.');
  });

  test('preview webview stays offline and scripted only by a nonce', () => {
    const page = html();
    expect(page).toContain("connect-src 'none'");
    expect(page).toContain("img-src 'none'");
    expect(page).toContain("script-src 'nonce-abc'");
    expect(page).toContain("form-action 'none'");
    expect(page).not.toContain('tradingview.com');
    expect(page).not.toContain('http://');
    expect(page).not.toContain('https://');
    expect(page).toContain('<label for="body">Post body</label>');
    expect(page).toContain('id="notice" role="status"');
    expect(page).toContain('data-open-layout="1"');
  });
});

describe('previewPostBody', () => {
  test('reuses the BBCode renderer and keeps images as placeholders', () => {
    const bold = previewPostBody('[b]hi[/b]');
    expect(bold.html).toContain('<strong>hi</strong>');
    const image = previewPostBody('[image]https://cdn.example.com/chart.png[/image]');
    expect(image.html).toContain('TradingView image — not loaded in preview');
    expect(image.html).not.toContain('<img');
  });
});
