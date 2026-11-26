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
 * Pure completion logic for the Post language. No `vscode` imports — the
 * provider in `post-language.ts` maps the returned items onto the API.
 */

import { LIST_MARKER_SNIPPET, POST_TAGS, tagDoc } from './tags';

export interface PostCompletion {
  label: string;
  insertText: string;
  /** LSP InsertTextFormat: 1 = plain text, 2 = snippet. */
  insertTextFormat: 1 | 2;
  detail: string;
  documentation: string;
  sortText: string;
}

export interface PostCompletionResult {
  /** Absolute offset of the `[` that opens the tag being completed. */
  replaceStart: number;
  items: PostCompletion[];
}

interface TagPrefix {
  /** Index of the `[` that opens the tag being typed. */
  start: number;
  /** Text between `[` and the cursor, e.g. `"/ur"` or `"ur"`. */
  inner: string;
  /** True when the user typed `[/` (closing-tag position). */
  closing: boolean;
}

/**
 * Find the tag fragment being typed at the end of `textBefore`, if any.
 * Returns null when the cursor is not inside a `[...]` tag opener on the
 * current line (BBCode tags never span lines).
 */
export function tagPrefixAt(textBefore: string): TagPrefix | null {
  const lineStart = textBefore.lastIndexOf('\n') + 1;
  const line = textBefore.slice(lineStart);
  const open = line.lastIndexOf('[');
  if (open === -1) return null;
  const close = line.lastIndexOf(']');
  if (close > open) return null; // cursor is past a complete tag
  const inner = line.slice(open + 1);
  if (!/^\/?[A-Za-z0-9*]*$/.test(inner)) return null;
  const closing = inner.startsWith('/');
  const name = closing ? inner.slice(1) : inner;
  if (name.length > 12) return null;
  return { start: lineStart + open, inner, closing };
}

/**
 * Ordered-list shorthand completion, mirroring the `list1` snippet in
 * `snippets/post.json`. Not a tag (there is no `[list1]`), so it lives here
 * and not in `POST_TAGS` — closing context must not offer `/list1`.
 */
const LIST1_COMPLETION: PostCompletion = {
  label: 'list1',
  insertText: 'list=1]\n\t[*] ${1:item}\n[/list]$0',
  insertTextFormat: 2,
  detail: 'Numbered list',
  documentation: '`[list=1]…[/list]` renders a numbered list. Items start with `[*]`.',
  sortText: '0list1',
};

/**
 * Compute completions for the cursor at the end of `textBefore`.
 * Returns null outside a tag context. In a closing context (`[/`) only
 * closing tags are offered; otherwise opening tags, the `list1` ordered-list
 * shorthand, plus the `[*]` marker.
 * `replaceStart` is the absolute offset where the replacement starts —
 * the `[` for opening tags, just past the `[/` for closing tags. The caller
 * replaces [replaceStart, cursor) with the insert text.
 */
export function postCompletions(textBefore: string): PostCompletionResult | null {
  const prefix = tagPrefixAt(textBefore);
  if (!prefix) return null;
  if (prefix.closing) {
    const typed = prefix.inner.slice(1).toLowerCase();
    const items = POST_TAGS.filter((doc) => doc.tag.startsWith(typed)).map((doc) => ({
      label: `/${doc.tag}`,
      insertText: `${doc.tag}]$0`,
      insertTextFormat: 2 as const,
      detail: `Close [${doc.tag}]`,
      documentation: doc.documentation,
      sortText: `0${doc.tag}`,
    }));
    return { replaceStart: prefix.start + 2, items };
  }
  const typed = prefix.inner.toLowerCase();
  const items: PostCompletion[] = POST_TAGS.filter((doc) => doc.tag.startsWith(typed)).map(
    (doc) => ({
      label: doc.tag,
      insertText: doc.snippet,
      insertTextFormat: 2 as const,
      detail: doc.detail,
      documentation: doc.documentation,
      sortText: `0${doc.tag}`,
    }),
  );
  if ('list1'.startsWith(typed)) {
    items.push({ ...LIST1_COMPLETION });
  }
  if ('*'.startsWith(typed)) {
    items.push({
      label: '*',
      insertText: LIST_MARKER_SNIPPET,
      insertTextFormat: 2,
      detail: 'List item marker (inside [list])',
      documentation: 'Starts a list item inside `[list]…[/list]`.',
      sortText: '1*',
    });
  }
  return { replaceStart: prefix.start + 1, items };
}

/** Human-facing tag docs for hover. Unknown tag → null. */
export function hoverForTag(tag: string): string | null {
  if (tag === '*') {
    return '**`[*]`** — List item marker\n\nStarts an item inside `[list]…[/list]`.';
  }
  const doc = tagDoc(tag);
  if (!doc) return null;
  return `**\`[${doc.tag}]\`** — ${doc.detail}\n\n${doc.documentation}`;
}

const TAG_RE = /\[\/?[A-Za-z][A-Za-z0-9]*(?:=[^\]\n]*)?\s*\]|\[\*\]/g;

/**
 * The tag token whose brackets enclose `offset`, or null. Used by hover.
 * Offsets are absolute into `text`.
 */
export function tagAtOffset(text: string, offset: number): { tag: string; start: number; end: number } | null {
  if (offset < 0 || offset > text.length) return null;
  TAG_RE.lastIndex = 0;
  for (;;) {
    const m = TAG_RE.exec(text);
    if (!m) return null;
    const start = m.index;
    const end = m.index + m[0].length;
    if (offset >= start && offset <= end) {
      const inner = m[0].slice(1, -1).replace(/^\//, '').split('=')[0].trim().toLowerCase();
      if (inner === '*') return { tag: '*', start, end };
      return { tag: inner, start, end };
    }
    if (start > offset) return null;
  }
}
