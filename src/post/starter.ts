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
 * Starter content for `AXIS: Create Post (Preview)`. An untitled `post`
 * document is seeded with this scaffold so the preview has something real to
 * render on the first paint.
 *
 * The `[pine]` block is a raw block: its text renders verbatim as a code
 * block and is skipped by diagnostics, so the usage hints can name tag
 * syntax without being parsed as tags themselves. Everything outside it is
 * live BBCode and must stay balanced — `starter.test.ts` parses this exact
 * string and fails on any diagnostic.
 */

/** 10 lines: title line, raw hint block, one live inline tag, one live block tag. */
export const POST_STARTER_TEMPLATE = [
  'Your Title Here',
  '',
  '[pine]',
  'Scaffold — replace everything, including this block.',
  '[b]bold[/b] [i]italic[/i] [s]strike[/s] [url=https://example.com]link[/url]',
  '[quote]quote[/quote] [list] [*] item [/list] [image]https://example.com/x.png[/image]',
  '[/pine]',
  '',
  '[b]Your opening line.[/b] Body text goes here.',
  '[quote]A pull-quote worth sharing.[/quote]',
  '',
].join('\n');
