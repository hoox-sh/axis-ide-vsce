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

/**
 * BBCode AST → allowlisted static HTML (spec §3.2).
 *
 * Every text node is escaped, every attribute is escaped after validation,
 * and no node outside the allowlist is ever emitted. There is no script,
 * no event handler, and no URL scheme other than `https:` (validated in the
 * parser via ./url.ts). This module never throws on hostile input.
 */

import { escapeHtml, escapeHtmlAttr } from '../host/html';
import {
  parseBbcode,
  type BlockNode,
  type InlineNode,
  type PreviewWarning,
} from './bbcode';

export interface RenderResult {
  /** Allowlisted HTML fragment (no <html>/<body> wrapper). Never contains scripts. */
  html: string;
  warnings: PreviewWarning[];
}

export function renderBbcode(source: string): RenderResult {
  const { blocks, warnings } = parseBbcode(source);
  return { html: blocks.map(renderBlock).join('\n'), warnings };
}

function renderBlock(block: BlockNode): string {
  switch (block.type) {
    case 'paragraph':
      return `<p>${renderInline(block.children)}</p>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const items = block.items.map((item) => `<li>${renderInline(item)}</li>`).join('');
      return `<${tag}>${items}</${tag}>`;
    }
    case 'quote':
      return `<blockquote>${block.children.map(renderBlock).join('\n')}</blockquote>`;
    case 'pine':
      return `<pre tabindex="0" role="region" aria-label="Pine code block"><code class="language-pine">${escapeHtml(block.content)}</code></pre>`;
    case 'image':
      return renderImage(block);
  }
}

function renderImage(block: Extract<BlockNode, { type: 'image' }>): string {
  // P0: no <img>, no network. A placeholder figure with the URL as escaped text.
  const url = escapeHtml(block.url);
  return (
    '<figure class="pv-image-placeholder">' +
    '<figcaption>TradingView image — not loaded in preview</figcaption>' +
    `<span class="pv-image-url">${url}</span>` +
    '</figure>'
  );
}

function renderInline(nodes: InlineNode[]): string {
  let out = '';
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        out += escapeHtml(node.text);
        break;
      case 'br':
        out += '<br>';
        break;
      case 'strong':
        out += `<strong>${renderInline(node.children)}</strong>`;
        break;
      case 'em':
        out += `<em>${renderInline(node.children)}</em>`;
        break;
      case 's':
        out += `<s>${renderInline(node.children)}</s>`;
        break;
      case 'url': {
        const label = renderInline(node.children);
        if (node.href === null) {
          out += `${label} (invalid link)`;
          break;
        }
        out += `<a href="${escapeHtmlAttr(node.href)}" rel="noopener noreferrer" target="_blank">${label}</a>`;
        break;
      }
      case 'symbol':
        out += `<span class="pv-symbol">${escapeHtml(node.text)}</span>`;
        break;
    }
  }
  return out;
}
