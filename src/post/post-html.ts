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
 * Post sidebar document. One nonce script, no network.
 * The live preview HTML is `renderBbcode` output posted by the host.
 */

import { buildHtmlDoc, escapeHtml, escapeHtmlAttr, nonce as sanitizeNonce } from '../host/html';
import { renderBbcode } from '../preview/render';
import {
  LAYOUT_CHOICES,
  LAYOUT_DIALOG_BODY,
  LAYOUT_DIALOG_TITLE,
  type PostLayoutMode,
} from './layout';

export function postCsp(nonceValue: string): string {
  const safe = sanitizeNonce(nonceValue);
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `script-src 'nonce-${safe}'`,
    `style-src 'nonce-${safe}'`,
    "img-src 'none'",
    "connect-src 'none'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
  ].join('; ');
}

export function previewPostBody(source: string): { html: string; warnings: { message: string }[] } {
  const rendered = renderBbcode(source);
  return {
    html: rendered.html,
    warnings: rendered.warnings.map((warning) => ({ message: warning.message })),
  };
}

const POST_CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 12px;
  font-family: var(--vscode-font-family, system-ui, sans-serif);
  font-size: var(--vscode-font-size, 13px);
  color: var(--vscode-foreground, CanvasText);
  background: var(--vscode-sideBar-background, Canvas);
}
h1, h2, h3 { font-size: 1rem; line-height: 1.3; margin: 0 0 0.5rem; }
.field, .editor-actions, .dialog-actions { margin-block-end: 1rem; }
.field { display: flex; flex-direction: column; align-items: flex-start; gap: 0.25rem; }
.hint { margin: 0 0 0.5rem; }
input, textarea, select, button {
  font: inherit;
  font-size: max(1rem, 1em);
}
input[type="text"], select, textarea, button { min-block-size: 48px; }
input[type="text"], select, textarea {
  inline-size: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--vscode-input-border, #767676);
  background: var(--vscode-input-background, Canvas);
  color: var(--vscode-input-foreground, CanvasText);
}
textarea { min-block-size: 8rem; resize: vertical; }
button {
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--vscode-button-border, #767676);
  background: var(--vscode-button-secondaryBackground, transparent);
  color: var(--vscode-button-secondaryForeground, inherit);
}
button.primary {
  background: var(--vscode-button-background, #0e639c);
  color: var(--vscode-button-foreground, #ffffff);
  border-color: transparent;
}
.editor-actions, .dialog-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
fieldset { border: 1px solid var(--vscode-widget-border, #767676); margin: 0 0 1rem; padding: 0.75rem; }
.choice { display: flex; align-items: flex-start; gap: 0.5rem; min-block-size: 48px; }
.choice input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin-block-start: 0.2rem;
  accent-color: var(--vscode-focusBorder, #0b57d0);
}
#preview {
  border: 1px solid var(--vscode-widget-border, #767676);
  padding: 0.5rem;
  overflow-wrap: break-word;
}
.layout-error { min-block-size: 1.5rem; visibility: hidden; margin: 0 0 0.5rem; }
.layout-error.is-shown { visibility: visible; }
dialog:modal { overscroll-behavior: contain; }
dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: color-mix(in srgb, CanvasText 40%, transparent);
}
dialog[open] {
  color: inherit;
  background: var(--vscode-editor-background, Canvas);
  border: 1px solid var(--vscode-widget-border, #767676);
  padding: 1rem;
  max-inline-size: min(28rem, 100%);
}
:focus-visible { outline: 2px solid var(--vscode-focusBorder, #0b57d0); outline-offset: 2px; }
@media (forced-colors: active) {
  button, input, select, textarea, dialog[open], #preview { border: 1px solid CanvasText; }
}
@media (prefers-reduced-motion: reduce) {
  * { transition: none; animation: none; }
}
`;

/** Static script. No user text is interpolated. `form-action 'none'` blocks navigation, so close is `dialog.close`. */
const POST_SCRIPT = `(function () {
  var vscode = acquireVsCodeApi();
  var root = document.getElementById('post-app');
  var dialog = document.getElementById('layout-dialog');
  var form = document.getElementById('layout-form');
  var fieldset = document.getElementById('layout-choices');
  var layoutError = document.getElementById('layout-error');
  var editor = document.getElementById('editor');
  var title = document.getElementById('title');
  var body = document.getElementById('body');
  var status = document.getElementById('status');
  var image = document.getElementById('image');
  var preview = document.getElementById('preview');
  var warnings = document.getElementById('warnings');
  var warningsHeading = document.getElementById('warnings-heading');
  var notice = document.getElementById('notice');
  var versionLine = document.getElementById('version-line');
  var timer = 0;
  if (!root || !dialog || !form || !title || !body || !status || !image || !preview || !editor) return;

  var saved = vscode.getState() || {};
  if (typeof saved.title === 'string') title.value = saved.title;
  if (typeof saved.body === 'string') body.value = saved.body;
  if (typeof saved.imageName === 'string') image.value = saved.imageName;
  if (typeof saved.status === 'string') status.value = saved.status;

  function persist() {
    vscode.setState({ title: title.value, body: body.value, imageName: image.value, status: status.value });
  }
  function selectedLayout() {
    var picked = form.querySelector('input[name="layout"]:checked');
    return picked ? picked.value : '';
  }
  function clearLayoutError() {
    if (!layoutError) return;
    layoutError.textContent = '';
    layoutError.classList.remove('is-shown');
    if (fieldset) fieldset.removeAttribute('aria-invalid');
  }
  function showLayoutError() {
    if (!layoutError) return;
    layoutError.textContent = 'Choose a layout first.';
    layoutError.classList.add('is-shown');
    if (fieldset) fieldset.setAttribute('aria-invalid', 'true');
    var first = form.querySelector('input[name="layout"]');
    if (first) first.focus();
  }
  function openLayout() {
    if (dialog.open) return;
    clearLayoutError();
    dialog.showModal();
  }
  function commit(value) {
    if (!dialog.open) return;
    if (value === 'confirm' && !selectedLayout()) {
      showLayoutError();
      return;
    }
    dialog.close(value === 'confirm' ? 'confirm' : 'cancel');
  }
  dialog.addEventListener('close', function () {
    var value = dialog.returnValue;
    dialog.returnValue = '';
    if (value === 'confirm') {
      var mode = selectedLayout();
      if (!mode) return;
      vscode.postMessage({ type: 'layoutConfirm', mode: mode });
      return;
    }
    vscode.postMessage({ type: 'layoutCancel' });
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var submitter = event.submitter;
    commit(submitter && submitter.value === 'cancel' ? 'cancel' : 'confirm');
  });
  form.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!button || button.type !== 'submit') return;
    event.preventDefault();
    commit(button.value === 'cancel' ? 'cancel' : 'confirm');
  });
  form.addEventListener('change', function () {
    if (selectedLayout()) clearLayoutError();
  });
  editor.addEventListener('submit', function (event) { event.preventDefault(); });
  function schedulePreview() {
    window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      vscode.postMessage({ type: 'preview', body: body.value });
    }, 200);
  }
  title.addEventListener('input', persist);
  image.addEventListener('input', persist);
  body.addEventListener('input', function () { persist(); schedulePreview(); });
  status.addEventListener('change', function () {
    persist();
    vscode.postMessage({ type: 'setStatus', status: status.value, title: title.value });
  });
  document.getElementById('save').addEventListener('click', function () {
    vscode.postMessage({ type: 'save', title: title.value, body: body.value, imageName: image.value });
  });
  document.getElementById('save-version').addEventListener('click', function () {
    vscode.postMessage({ type: 'saveVersion', title: title.value, body: body.value, imageName: image.value });
  });
  document.getElementById('choose-layout').addEventListener('click', openLayout);
  document.getElementById('attach').addEventListener('click', function () {
    vscode.postMessage({ type: 'attachImage' });
  });
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'preview' && typeof msg.html === 'string') {
      preview.innerHTML = msg.html;
      if (warnings) warnings.replaceChildren();
      var list = Array.isArray(msg.warnings) ? msg.warnings : [];
      for (var i = 0; i < list.length; i++) {
        var li = document.createElement('li');
        li.textContent = String(list[i] && list[i].message || '');
        if (warnings) warnings.appendChild(li);
      }
      var hasWarnings = list.length > 0;
      if (warnings) warnings.hidden = !hasWarnings;
      if (warningsHeading) warningsHeading.hidden = !hasWarnings;
      return;
    }
    if (msg.type === 'state') {
      if (typeof msg.version === 'number' && versionLine) versionLine.textContent = 'Version ' + String(msg.version);
      if (typeof msg.status === 'string') status.value = msg.status;
      if (typeof msg.notice === 'string' && notice) notice.textContent = msg.notice;
      persist();
      return;
    }
    if (msg.type === 'showLayout') openLayout();
    if (msg.type === 'image' && typeof msg.name === 'string') {
      image.value = msg.name;
      persist();
    }
  });
  if (root.getAttribute('data-open-layout') === '1') openLayout();
  vscode.postMessage({ type: 'ready' });
  if (body.value) vscode.postMessage({ type: 'preview', body: body.value });
})();`;

function layoutRadios(): string {
  return LAYOUT_CHOICES.map((choice, index) => {
    const id = `layout-${choice.id}`;
    const focus = index === 0 ? ' autofocus' : '';
    return `<div class="choice"><input type="radio" id="${id}" name="layout" value="${choice.id}" required${focus}><label for="${id}">${escapeHtml(choice.label)}</label></div>`;
  }).join('');
}

export function renderPostHtml(
  nonceValue: string,
  options: { layout: PostLayoutMode | null; openLayout: boolean },
): string {
  const safe = sanitizeNonce(nonceValue);
  const layoutAttr = options.layout ? escapeHtmlAttr(options.layout) : '';
  const openAttr = options.openLayout ? '1' : '0';
  const body = `<main id="post-app" data-layout="${layoutAttr}" data-open-layout="${openAttr}">
<h1 id="post-heading">Post</h1>
<form id="editor" aria-labelledby="post-heading">
<div class="field"><label for="title">Title</label><input id="title" name="title" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" required></div>
<div class="field"><label for="body">Post body</label><textarea id="body" name="body" spellcheck="true"></textarea></div>
<div class="field"><label for="status">Status</label><select id="status" name="status"><option value="draft">Draft</option><option value="review">Review</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
<p id="version-line">Version 1</p>
<div class="field"><label for="image">Image file name</label><span id="image-hint" class="hint">Basename only, such as chart.png.</span><input id="image" name="image" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" aria-describedby="image-hint"></div>
<div class="editor-actions"><button type="button" id="save" class="primary">Save</button><button type="button" id="save-version">Save version</button><button type="button" id="choose-layout">Where to save</button><button type="button" id="attach">Attach image</button></div>
</form>
<section aria-labelledby="preview-heading">
<h2 id="preview-heading">Preview</h2>
<p id="preview-hint" class="hint">Images stay as placeholders. Nothing is fetched.</p>
<div id="preview" aria-describedby="preview-hint"></div>
<h3 id="warnings-heading" hidden>Warnings</h3>
<ul id="warnings" hidden></ul>
</section>
<p id="notice" role="status"></p>
</main>
<dialog id="layout-dialog" aria-labelledby="layout-title" aria-describedby="layout-body">
<h1 id="layout-title">${LAYOUT_DIALOG_TITLE}</h1>
<p id="layout-body">${LAYOUT_DIALOG_BODY}</p>
<form id="layout-form" method="dialog">
<fieldset id="layout-choices"><legend>Layout</legend>${layoutRadios()}</fieldset>
<p id="layout-error" class="layout-error" aria-live="polite"></p>
<div class="dialog-actions"><button type="submit" class="primary" value="confirm" aria-describedby="layout-error">Save here</button><button type="submit" value="cancel">Cancel</button></div>
</form>
</dialog>
<script nonce="${safe}">${POST_SCRIPT}</script>`;
  return buildHtmlDoc({
    title: 'AXIS Post',
    csp: postCsp(safe),
    nonce: safe,
    css: POST_CSS,
    body,
  });
}
