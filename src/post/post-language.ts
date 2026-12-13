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
 * Editor features for the `post` language: tag completions, hover docs, and
 * diagnostics from the preview's own BBCode parser (so the editor can never
 * disagree with what the preview does). Shared state lives behind
 * {@link registerPostLanguage}; pure logic lives in `completions.ts`,
 * `diagnostics.ts` and `tags.ts`.
 */

import {
  type ExtensionContext,
  type TextDocument,
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  MarkdownString,
  Position,
  Range,
  SnippetString,
  languages,
  workspace,
} from 'vscode';
import { hoverForTag, postCompletions, tagAtOffset } from './completions';
import { diagnosePost, type PostDiagnosticSeverity } from './diagnostics';

const DIAGNOSTIC_SOURCE = 'axis-post';
const DIAGNOSTIC_DEBOUNCE_MS = 250;

const SEVERITY: Record<PostDiagnosticSeverity, DiagnosticSeverity> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  information: DiagnosticSeverity.Information,
};

/**
 * Explicit schemes (a bare `{ language }` selector triggers the
 * "document selector without scheme" warning): `file` for on-disk posts,
 * `untitled` for `Create Post`, and `vscode-remote` for SSH / WSL /
 * dev-container workspaces — the extension runs on the remote host
 * (`extensionKind: workspace`), where open files carry the
 * `vscode-remote` scheme. Without it, remote posts keep highlighting and
 * snippets (scheme-independent) but silently lose completions, hover, and
 * diagnostics. Diff editors (`git` scheme) stay excluded; they are
 * read-only.
 */
export const POST_LANGUAGE_SELECTOR = [
  { scheme: 'file', language: 'post' },
  { scheme: 'untitled', language: 'post' },
  { scheme: 'vscode-remote', language: 'post' },
] as const;

function isPostDocument(doc: TextDocument): boolean {
  return doc.languageId === 'post';
}

export function registerPostLanguage(context: ExtensionContext): void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  // First in `subscriptions` so pending timers are cleared before the
  // diagnostic collection below is disposed; a timer firing inside the
  // 250 ms deactivation window would otherwise touch a disposed collection.
  context.subscriptions.push({
    dispose() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  });
  const diagnostics = languages.createDiagnosticCollection('post');
  context.subscriptions.push(diagnostics);

  const refresh = (doc: TextDocument): void => {
    if (!isPostDocument(doc)) return;
    const key = doc.uri.toString();
    const pending = timers.get(key);
    if (pending) clearTimeout(pending);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        // Skip documents that were closed or changed language meanwhile.
        const open = workspace.textDocuments.find((d) => d.uri.toString() === key);
        if (!open || !isPostDocument(open)) return;
        diagnostics.set(open.uri, toDiagnostics(open));
      }, DIAGNOSTIC_DEBOUNCE_MS),
    );
  };
  const refreshNow = (doc: TextDocument): void => {
    if (!isPostDocument(doc)) return;
    diagnostics.set(doc.uri, toDiagnostics(doc));
  };

  context.subscriptions.push(
    workspace.onDidOpenTextDocument(refreshNow),
    workspace.onDidChangeTextDocument((event) => refresh(event.document)),
    workspace.onDidCloseTextDocument((doc) => {
      const pending = timers.get(doc.uri.toString());
      if (pending) clearTimeout(pending);
      timers.delete(doc.uri.toString());
      diagnostics.delete(doc.uri);
    }),
  );
  for (const doc of workspace.textDocuments) refreshNow(doc);

  context.subscriptions.push(
    languages.registerCompletionItemProvider(
      POST_LANGUAGE_SELECTOR,
      {
        provideCompletionItems(document, position) {
          const textBefore = document.getText(new Range(new Position(0, 0), position));
          const result = postCompletions(textBefore);
          if (!result) return undefined;
          const replaceRange = new Range(document.positionAt(result.replaceStart), position);
          return result.items.map((item) => {
            const completion = new CompletionItem(item.label, CompletionItemKind.Snippet);
            completion.insertText = new SnippetString(item.insertText);
            completion.detail = item.detail;
            completion.documentation = new MarkdownString(item.documentation);
            completion.sortText = item.sortText;
            completion.range = replaceRange;
            return completion;
          });
        },
      },
      '[',
      '/',
    ),
    languages.registerHoverProvider(POST_LANGUAGE_SELECTOR, {
      provideHover(document, position) {
        const text = document.getText();
        const offset = document.offsetAt(position);
        const found = tagAtOffset(text, offset);
        if (!found) return undefined;
        const markdown = hoverForTag(found.tag);
        if (!markdown) return undefined;
        const range = new Range(document.positionAt(found.start), document.positionAt(found.end));
        return new Hover(new MarkdownString(markdown), range);
      },
    }),
  );
}

function toDiagnostics(doc: TextDocument): Diagnostic[] {
  return diagnosePost(doc.getText()).map((entry) => {
    const range = new Range(
      new Position(entry.line, entry.character),
      new Position(entry.line, Math.max(entry.endCharacter, entry.character + 1)),
    );
    const diagnostic = new Diagnostic(range, entry.message, SEVERITY[entry.severity]);
    diagnostic.source = DIAGNOSTIC_SOURCE;
    diagnostic.code = entry.code;
    return diagnostic;
  });
}
