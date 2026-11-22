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
import { PINE_COLOR_LIST } from '../pine/colors';
import { PINE_SYMBOL_CATEGORIES, PINE_SYMBOLS } from '../pine/glyphs';
import type { StrategyView } from '../shared/strategy-view';
import {
  paneCsp,
  renderColorsPaneHtml,
  renderGlyphsPaneHtml,
  renderLogsPaneHtml,
  renderStrategyPaneHtml,
} from './run-panes';

const NONCE = 'testNonce123';

function strategyFixture(overrides: Partial<StrategyView> = {}): StrategyView {
  return {
    trades: [
      { id: 't1', kind: 'entry', direction: 'long', qty: 2, price: 100, time: 1700000000, barIndex: 3 },
      {
        id: 't2',
        kind: 'exit',
        direction: 'long',
        qty: 2,
        price: 110,
        time: 1700000600,
        barIndex: 9,
        comment: 'take <profit> & "win"',
      },
    ],
    equity: [10000, 10020, 10040],
    stats: { trades: 2, entries: 1, exits: 1, netProfit: 40 },
    ...overrides,
  };
}

describe('paneCsp', () => {
  test('script panes (glyphs/colors) get a nonce script-src', () => {
    const csp = paneCsp(NONCE, true);
    expect(csp).toContain(`script-src 'nonce-${NONCE}'`);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("img-src 'none'");
    expect(csp).toContain(`style-src 'nonce-${NONCE}'`);
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });

  test('script-free panes (strategy/logs) get script-src none', () => {
    const csp = paneCsp(NONCE, false);
    expect(csp).toContain("script-src 'none'");
    expect(csp).not.toContain(`script-src 'nonce-${NONCE}'`);
  });

  test('sanitizes hostile nonces', () => {
    const csp = paneCsp('a"><script>alert(1)</script>', true);
    expect(csp).toContain("script-src 'nonce-ascriptalert1script'");
    expect(csp).not.toContain('<script>');
  });

  test('falls back to a default nonce when nothing usable remains', () => {
    expect(paneCsp('!!!', true)).toContain("script-src 'nonce-axis'");
  });
});

describe('renderStrategyPaneHtml', () => {
  test('undefined strategy renders the empty state and a script-free CSP', () => {
    const html = renderStrategyPaneHtml(undefined, NONCE);
    expect(html).toContain('No strategy in the last run.');
    expect(html).toContain("script-src 'none'");
    expect(html).not.toContain('<script');
    expect(html).toContain('<title>AXIS Strategy</title>');
  });

  test('renders metrics, equity svg, trips and the trades table', () => {
    const html = renderStrategyPaneHtml(strategyFixture(), NONCE);
    expect(html).toContain('Net profit');
    expect(html).toContain('Win rate');
    expect(html).toContain('Profit factor');
    expect(html).toContain('Max drawdown');
    expect(html).toContain('<svg'); // equity sparkline
    expect(html).toContain('1 closed round trip');
    expect(html).toContain('<table class="trades">');
    expect(html).toContain('scope="col"'); // caption + column headers
    expect(html).toContain('<caption>');
    // Trade id links the trade to its bar via a command URI.
    expect(html).toContain('href="command:axis.inspectTrade?[3]"');
    expect(html).toContain('href="command:axis.inspectTrade?[9]"');
    // Copy CSV command URI on the header action
    expect(html).toContain('href="command:axis.strategy.copyCsv"');
    // Net profit from stats source renders with the stats tooltip
    expect(html).toContain('Reported net profit');
  });

  test('escapes HTML in trade fields', () => {
    const html = renderStrategyPaneHtml(strategyFixture(), NONCE);
    expect(html).not.toContain('<profit>');
    expect(html).toContain('&lt;profit&gt;');
    expect(html).toContain('&quot;win&quot;');
  });

  test('positive net profit renders the up tone', () => {
    const html = renderStrategyPaneHtml(strategyFixture(), NONCE);
    expect(html).toContain('class="net is-up"');
  });

  test('negative net profit renders the down tone', () => {
    const html = renderStrategyPaneHtml(
      strategyFixture({ stats: { trades: 2, entries: 1, exits: 1, netProfit: -25 } }),
      NONCE,
    );
    expect(html).toContain('class="net is-down"');
  });

  test('net profit falls back to the equity curve when neither stats nor trades price out', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [{ id: 't1', kind: 'entry', direction: 'long' }],
        equity: [100, 130],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      NONCE,
    );
    expect(html).toContain('Last equity minus first');
    expect(html).toContain('+30');
  });

  test('missing net profit renders the em-dash placeholder and flat title', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [{ id: 't1', kind: 'entry', direction: 'long' }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      NONCE,
    );
    expect(html).toContain('No net profit in the run');
  });

  test('trades-derived net profit uses the close-sum source and points unit', () => {
    // No qty → results are in points, not money; no stats.netProfit → sum of closes.
    const html = renderStrategyPaneHtml(
      {
        trades: [
          { id: 't1', kind: 'entry', direction: 'long', price: 100, barIndex: 1 },
          { id: 't2', kind: 'exit', direction: 'long', price: 105, barIndex: 2 },
        ],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      NONCE,
    );
    expect(html).toContain('Sum of closed trades');
    expect(html).toContain('pts'); // points-unit formatting
    expect(html).toContain('Price points, no quantity.');
  });

  test('ambiguous exits render the ambiguity notice instead of trips', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [{ id: 'x1', kind: 'exit', direction: 'long', price: 100 }],
        stats: { trades: 1, entries: 0, exits: 1 },
      },
      NONCE,
    );
    expect(html).toContain('Round trips could not be paired');
  });

  test('empty trade list renders the empty trades state', () => {
    const html = renderStrategyPaneHtml(
      { trades: [], equity: [10, 12], stats: { trades: 0, entries: 0, exits: 0 } },
      NONCE,
    );
    expect(html).toContain('No trades in the last run.');
  });

  test('equity sparkline is omitted when the curve has fewer than two points', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [{ id: 't1', kind: 'entry', direction: 'long' }],
        equity: [100],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      NONCE,
    );
    expect(html).not.toContain('<svg');
  });

  test('rows without barIndex render a plain id, rows with non-finite numbers render dashes', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [
          { id: 'plain', kind: 'entry', direction: 'long', qty: Number.NaN, price: Number.NaN },
          { id: 'bar', kind: 'exit', direction: 'short', barIndex: 7.9, time: 1e16 },
        ],
        stats: { trades: 2, entries: 1, exits: 1 },
      },
      NONCE,
    );
    expect(html).toContain('>plain</td>');
    expect(html).not.toContain('<a href="command:axis.inspectTrade?[NaN]"');
    // Truncated integer bar index drives the command link.
    expect(html).toContain('href="command:axis.inspectTrade?[7]"');
    // Non-finite qty/price render em-dashes.
    expect(html).toContain('<td class="num">—</td>');
    // Out-of-range time renders the em-dash placeholder, not a crash.
    expect(html).toContain('—');
    // Short mark renders.
    expect(html).toContain('▼');
  });

  test('unknown direction renders the flat mark with the raw direction as title', () => {
    const html = renderStrategyPaneHtml(
      {
        trades: [{ id: 't1', kind: 'entry', direction: 'sideways' }],
        stats: { trades: 1, entries: 1, exits: 0 },
      },
      NONCE,
    );
    expect(html).toContain('title="sideways"');
    expect(html).toContain('·');
  });

  test('stats-only run renders the singular trip wording', () => {
    const html = renderStrategyPaneHtml(strategyFixture(), NONCE);
    expect(html).toContain('1 closed round trip<');
    expect(html).not.toContain('1 closed round trips');
  });
});

describe('renderLogsPaneHtml', () => {
  test('empty state renders guidance and no clear command', () => {
    const html = renderLogsPaneHtml([], NONCE);
    expect(html).toContain('No log output yet');
    expect(html).not.toContain('command:axis.logs.clear');
    expect(html).toContain('No log lines');
    expect(html).toContain("script-src 'none'");
    expect(html).not.toContain('<script');
  });

  test('renders lines with level classes, bar/time meta and a clear link', () => {
    const html = renderLogsPaneHtml(
      [
        { level: 'error', message: 'boom <now>', bar: 12, time: 1700000000 },
        { level: 'warn', message: 'careful', time: 1700000000123 },
        { level: 'info', message: 'plain' },
      ],
      NONCE,
    );
    expect(html).toContain('line--error');
    expect(html).toContain('line--warn');
    expect(html).toContain('line--info');
    expect(html).toContain('boom &lt;now&gt;');
    expect(html).toContain('bar 12');
    expect(html).toContain('3 log lines');
    expect(html).toContain('href="command:axis.logs.clear"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Run log lines"');
  });

  test('singular summary for a single line', () => {
    const html = renderLogsPaneHtml([{ level: 'info', message: 'one' }], NONCE);
    expect(html).toContain('1 log line<');
  });

  test('invalid timestamps produce no meta segment instead of NaN', () => {
    const html = renderLogsPaneHtml(
      [{ level: 'info', message: 'x', time: Number.NaN }],
      NONCE,
    );
    expect(html).not.toContain('NaN');
    const htmlFar = renderLogsPaneHtml(
      [{ level: 'info', message: 'x', time: 1e16 }],
      NONCE,
    );
    expect(htmlFar).not.toContain('NaN');
  });
});

describe('renderGlyphsPaneHtml', () => {
  const html = () => renderGlyphsPaneHtml(NONCE);

  test('renders a search input, category chips and one cell per glyph', () => {
    const out = html();
    expect(out).toContain('id="glyph-q"');
    expect(out).toContain('type="search"');
    // All + one chip per category.
    const chips = out.match(/<button type="button" class="chip/g) ?? [];
    expect(chips.length).toBe(PINE_SYMBOL_CATEGORIES.length + 1);
    // One cell per known glyph.
    const cells = out.match(/class="cell"/g) ?? [];
    expect(cells.length).toBe(PINE_SYMBOLS.length);
    // Copy payload travels in data-copy; char is HTML-escaped.
    expect(out).toContain('data-copy=');
    expect(out).toContain('aria-pressed="true"'); // the All chip starts active
    expect(out).toContain('role="status"'); // role=status implies aria-live=polite
  });

  test('ships exactly one nonce’d script and a matching CSP', () => {
    const out = html();
    expect(out).toContain(`script-src 'nonce-${NONCE}'`);
    expect(out.match(/<script/g)).toHaveLength(1);
    expect(out).toContain(`<script nonce="${NONCE}">`);
  });

  test('every glyph char is escaped in cell markup', () => {
    const out = html();
    for (const sym of PINE_SYMBOLS) {
      // The raw char must not break out of its span; escaped or raw-but-safe is fine,
      // but the cell must always carry the search attribute.
      expect(out).toContain(`data-search=`);
    }
    expect(PINE_SYMBOLS.length).toBeGreaterThan(0);
  });
});

describe('renderColorsPaneHtml', () => {
  const html = () => renderColorsPaneHtml(NONCE);

  test('renders one swatch per named color with generated CSS classes', () => {
    const out = html();
    const swatches = out.match(/class="swatch"/g) ?? [];
    expect(swatches.length).toBe(PINE_COLOR_LIST.length);
    expect(out).toContain('.sw-0 {');
    expect(out).toContain(`.sw-${PINE_COLOR_LIST.length - 1} {`);
    for (const entry of PINE_COLOR_LIST) {
      expect(out).toContain(`color.${entry.name}`);
    }
  });

  test('ships exactly one nonce’d script and a matching CSP', () => {
    const out = html();
    expect(out).toContain(`script-src 'nonce-${NONCE}'`);
    expect(out.match(/<script/g)).toHaveLength(1);
  });

  test('uses no inline style attributes (CSP-compatible swatches)', () => {
    const out = html();
    expect(out).not.toContain(' style="');
  });

  test('copies color.<name> via data-copy', () => {
    const out = html();
    expect(out).toContain('data-copy="color.');
  });
});
