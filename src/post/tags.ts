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
 * Tag vocabulary for the AXIS Post BBCode dialect, mirroring exactly what
 * `src/preview/bbcode.ts` accepts. This module is the single source for
 * completions, hover docs and the TextMate grammar cross-checks.
 *
 * Supported syntax (parser-enforced, case-insensitive but lowercase is canonical):
 *   [b]…[/b]  [i]…[/i]  [s]…[/s]          inline emphasis, no attributes
 *   [url=https://…]label[/url]            inline link; https only; label may not nest tags
 *   [pine]…[/pine]                        raw code block, contents are not parsed as tags
 *   [list]…[/list] / [list=1]…[/list]     unordered / ordered list; items are `[*]` lines
 *   [quote]…[/quote]                      block quote
 *   [image]https://…[/image]              https image URL (renders as a placeholder)
 *
 * There is NO attribute syntax (`[tag attr="v"]` is not supported), no comments,
 * and no entity decoding; `&amp;` renders literally.
 */

export interface PostTagDoc {
  /** Canonical lowercase tag name (`list` covers `[list]` and `[list=1]`). */
  readonly tag: string;
  /** One-line summary for completion detail. */
  readonly detail: string;
  /** Markdown body for hover. */
  readonly documentation: string;
  /**
   * LSP-style snippet body inserted on completion. The leading `[` is NOT
   * included: the completion replaces only the tag name the user typed after
   * the bracket already in the document.
   */
  readonly snippet: string;
  /** True for block-level tags. */
  readonly block: boolean;
}

export const POST_TAGS: readonly PostTagDoc[] = [
  {
    tag: 'b',
    detail: 'Bold text',
    documentation: '`[b]text[/b]` renders **bold**. No attributes.',
    snippet: 'b]${1:text}[/b]$0',
    block: false,
  },
  {
    tag: 'i',
    detail: 'Italic text',
    documentation: '`[i]text[/i]` renders *italic*. No attributes.',
    snippet: 'i]${1:text}[/i]$0',
    block: false,
  },
  {
    tag: 's',
    detail: 'Strikethrough text',
    documentation: '`[s]text[/s]` renders ~~struck-through~~ text. No attributes.',
    snippet: 's]${1:text}[/s]$0',
    block: false,
  },
  {
    tag: 'url',
    detail: 'HTTPS link with a label',
    documentation:
      '`[url=https://example.com]label[/url]` renders a link. The label may not contain other tags. The URL must be a valid `https:` URL; anything else renders as literal text. `[url]` without `=URL` is not supported.',
    snippet: 'url=${1:https://}]${2:label}[/url]$0',
    block: false,
  },
  {
    tag: 'pine',
    detail: 'Pine code block (raw, not parsed)',
    documentation:
      '`[pine]…[/pine]` renders a `<pre><code>` block. The contents are treated as raw text: tags inside are not parsed and need no escaping.',
    snippet: 'pine]\n$0\n[/pine]',
    block: true,
  },
  {
    tag: 'list',
    detail: 'Bullet or numbered list',
    documentation:
      '`[list]…[/list]` for a bullet list, `[list=1]…[/list]` for a numbered list. Items start with `[*]` at the start of a line. Nesting a list inside a list flattens it into the outer list.',
    snippet: 'list]\n[*] ${1:item}\n[/list]$0',
    block: true,
  },
  {
    tag: 'quote',
    detail: 'Block quote',
    documentation:
      '`[quote]…[/quote]` renders a blockquote. Nesting is flattened into the outer quote.',
    snippet: 'quote]\n$0\n[/quote]',
    block: true,
  },
  {
    tag: 'image',
    detail: 'Image by URL (placeholder in preview)',
    documentation:
      '`[image]https://…[/image]` references an image. The preview never fetches it: it renders a placeholder figure with the URL as text. The URL must be a valid `https:` URL.',
    snippet: 'image]${1:https://}[/image]$0',
    block: true,
  },
];

/** `[*]` list item marker (not a paired tag). */
/** Inserted after the `[` already in the document. */
export const LIST_MARKER_SNIPPET = '*] $0';

const byTag = new Map(POST_TAGS.map((doc) => [doc.tag, doc]));

export function tagDoc(tag: string): PostTagDoc | undefined {
  return byTag.get(tag.toLowerCase());
}

/** Canonical tag names, in completion order. */
export const POST_TAG_NAMES: readonly string[] = POST_TAGS.map((doc) => doc.tag);
