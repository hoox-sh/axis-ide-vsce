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
 * `AXIS: Create Post (Preview)` — open an untitled `post` document seeded
 * with the starter scaffold, then reveal the Post preview beside it.
 *
 * The preview binds to the active editor, so showing the document first and
 * reusing `axis.post.openPreviewToSide` keeps one code path for the panel.
 * The preview resolves untitled `post` documents via their language id (see
 * `resolvePreviewSource`), so no save is required first.
 */

import { commands, ViewColumn, window, workspace } from 'vscode';
import { logError } from '../host/logger';
import { errorMessage } from '../shared/guards';
import { POST_STARTER_TEMPLATE } from './starter';

export async function createPostPreview(): Promise<void> {
  try {
    const doc = await workspace.openTextDocument({
      language: 'post',
      content: POST_STARTER_TEMPLATE,
    });
    await window.showTextDocument(doc, ViewColumn.Active);
  } catch (error) {
    logError(`create post document failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not create the post document.');
    return;
  }
  try {
    await commands.executeCommand('axis.post.openPreviewToSide');
  } catch (error) {
    logError(`open post preview failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not open the post preview.');
  }
}
