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
 * The preview is bound to the document returned by `openTextDocument`, not to
 * "whatever editor is active when the preview opens". That distinction keeps
 * the preview on the same source as the editor even when another preview is
 * already open or focus moves while the panel is revealed.
 */

import { commands, ViewColumn, window, workspace, type TextDocument } from 'vscode';
import { logError } from '../host/logger';
import { errorMessage } from '../shared/guards';
import type { PreviewPanel } from '../preview/preview-panel';
import { POST_STARTER_TEMPLATE } from './starter';

export async function createPostPreview(preview?: PreviewPanel): Promise<void> {
  let doc: TextDocument;
  try {
    doc = await workspace.openTextDocument({
      language: 'post',
      content: POST_STARTER_TEMPLATE,
    });
    await window.showTextDocument(doc, {
      viewColumn: ViewColumn.Active,
      preview: false,
    });
  } catch (error) {
    logError(`create post document failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not create the post document.');
    return;
  }
  try {
    if (preview) {
      preview.reveal(doc, ViewColumn.Beside);
      return;
    }
    // Defensive fallback for callers that run before the panel exists.
    await commands.executeCommand('axis.post.openPreviewToSide');
  } catch (error) {
    logError(`open post preview failed: ${errorMessage(error)}`);
    void window.showErrorMessage('AXIS: could not open the post preview.');
  }
}
