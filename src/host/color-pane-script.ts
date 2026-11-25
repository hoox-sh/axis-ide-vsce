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
 * Browser-side color tools for the Colors webview.
 *
 * The converter lib is plain JS (the webview is not a bundled module).
 * `color-pane-script.test.ts` checks it against `src/pine/color-scan.ts`.
 * Named colors are the IDE catalog passed in as JSON — not the PWA table.
 */

/** JSON for a `<script>` body. Strips characters that could close the tag. */
export function embedJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Parser and formatter declarations. `NAMED` must already be in scope.
 * Keep in lockstep with `src/pine/color-scan.ts`.
 */
export function colorToolsLibJs(): string {
  return `
function clampByte(n) {
  if (!isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}
function clampTransp(n) {
  if (!isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}
function transpToAlpha(transp) {
  return clampByte(255 * (1 - clampTransp(transp) / 100));
}
function alphaToTransp(alpha) {
  return clampTransp(100 * (1 - clampByte(alpha) / 255));
}
function rgbaFromChannels(r, g, b, a) {
  if (a == null) a = 255;
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: clampByte(a) };
}
function toHex6(c) {
  function h(n) { return clampByte(n).toString(16).padStart(2, '0'); }
  return ('#' + h(c.r) + h(c.g) + h(c.b)).toUpperCase();
}
function toHex8(c) {
  return toHex6(c) + clampByte(c.a).toString(16).padStart(2, '0').toUpperCase();
}
function toCssRgba(c) {
  var a = Math.round((clampByte(c.a) / 255) * 1000) / 1000;
  return 'rgba(' + clampByte(c.r) + ', ' + clampByte(c.g) + ', ' + clampByte(c.b) + ', ' + a + ')';
}
function toPineRgb(c, withTransp) {
  var r = clampByte(c.r);
  var g = clampByte(c.g);
  var b = clampByte(c.b);
  if (withTransp || clampByte(c.a) < 255) {
    return 'color.rgb(' + r + ', ' + g + ', ' + b + ', ' + alphaToTransp(c.a) + ')';
  }
  return 'color.rgb(' + r + ', ' + g + ', ' + b + ')';
}
function toPineNew(baseHex, transp) {
  var t = clampTransp(transp);
  var base = String(baseHex || '').toUpperCase();
  return t === 0 ? base : 'color.new(' + base + ', ' + t + ')';
}
function parseHexColor(raw) {
  var s = String(raw || '').trim();
  var m = s.match(/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (!m) return null;
  var h = m[1];
  if (h.length === 3 || h.length === 4) {
    return rgbaFromChannels(
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      h.length === 4 ? parseInt(h[3] + h[3], 16) : 255
    );
  }
  return rgbaFromChannels(
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
    h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255
  );
}
function parseNamedColor(name) {
  var leaf = String(name || '').replace(/^color\\./i, '').toLowerCase().trim();
  var hex = NAMED[leaf];
  if (!hex) return null;
  return parseHexColor(hex);
}
function parseColorInput(raw) {
  var s = String(raw || '').trim();
  if (!s) return null;
  var hex = parseHexColor(s);
  if (hex) return hex;
  var named = parseNamedColor(s);
  if (named) return named;
  var mRgba = s.match(/^rgba?\\(\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?)(?:\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?))?\\s*\\)$/i);
  if (mRgba) {
    var a = 255;
    if (mRgba[4] != null) {
      var v = Number(mRgba[4]);
      a = v <= 1 ? clampByte(v * 255) : clampByte(v);
    }
    return rgbaFromChannels(Number(mRgba[1]), Number(mRgba[2]), Number(mRgba[3]), a);
  }
  var mRgb = s.match(/^color\\.rgb\\s*\\(\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?)(?:\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?))?\\s*\\)$/i);
  if (mRgb) {
    var transp = mRgb[4] != null ? Number(mRgb[4]) : 0;
    return rgbaFromChannels(Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3]), transpToAlpha(transp));
  }
  var mNew = s.match(/^color\\.new\\s*\\(\\s*(.+?)\\s*,\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*\\)$/i);
  if (mNew) {
    var base = parseColorInput(String(mNew[1] || '').trim());
    if (!base) return null;
    return rgbaFromChannels(base.r, base.g, base.b, transpToAlpha(Number(mNew[2])));
  }
  return null;
}
function colorFormats(c) {
  var transp = alphaToTransp(c.a);
  var hex6 = toHex6(c);
  var named = null;
  if (clampByte(c.a) >= 255) {
    var names = Object.keys(NAMED);
    for (var i = 0; i < names.length; i++) {
      if (String(NAMED[names[i]]).toUpperCase() === hex6) {
        named = 'color.' + names[i];
        break;
      }
    }
  }
  return {
    hex6: hex6,
    hex8: toHex8(c),
    cssRgb: 'rgb(' + clampByte(c.r) + ', ' + clampByte(c.g) + ', ' + clampByte(c.b) + ')',
    cssRgba: toCssRgba(c),
    pineRgb: toPineRgb({ r: c.r, g: c.g, b: c.b, a: 255 }, false),
    pineRgbTransp: toPineRgb({ r: c.r, g: c.g, b: c.b, a: clampByte(c.a) }, true),
    pineNew: toPineNew(hex6, transp),
    named: named,
    transp: transp
  };
}
function formatReplacement(r, g, b, transp, style) {
  var c = rgbaFromChannels(r, g, b, transpToAlpha(transp));
  var fmts = colorFormats(c);
  if (style === 'named') return fmts.named || fmts.hex6;
  if (style === 'rgb') return transp > 0 ? fmts.pineRgbTransp : fmts.pineRgb;
  if (style === 'new') return transp > 0 ? fmts.pineNew : fmts.hex6;
  return transp > 0 ? fmts.pineNew : fmts.hex6;
}
function styleFromColorKind(kind) {
  if (kind === 'named') return 'named';
  if (kind === 'rgb') return 'rgb';
  if (kind === 'new') return 'new';
  return 'hex';
}
`.trim();
}

/** UI boot. Expects the lib, `NAMED`, `INITIAL`, and `vscodeApi` in scope. */
export function colorToolsBootJs(): string {
  return `
var state = {
  uri: '',
  hits: [],
  chips: [],
  selectedKey: null,
  hit: null,
  r: 0,
  g: 0,
  b: 0,
  transp: 0,
  text: '',
  outStyle: 'hex',
  draftDirty: false
};
function chipByKey(key) {
  if (!key) return null;
  for (var i = 0; i < state.chips.length; i++) {
    if (state.chips[i].key === key) return state.chips[i];
  }
  return null;
}
function flash(text) {
  var status = document.getElementById('pane-status');
  if (status) status.textContent = text;
}
function save() {
  if (!vscodeApi || !vscodeApi.setState) return;
  vscodeApi.setState({
    uri: state.uri,
    selectedKey: state.selectedKey,
    draftDirty: state.draftDirty,
    draft: {
      r: state.r,
      g: state.g,
      b: state.b,
      transp: state.transp,
      text: state.text,
      outStyle: state.outStyle
    }
  });
}
function draftRgba() {
  return rgbaFromChannels(state.r, state.g, state.b, transpToAlpha(state.transp));
}
function rgbaCss(r, g, b, transp) {
  var a = Math.round((transpToAlpha(transp) / 255) * 1000) / 1000;
  return 'rgba(' + clampByte(r) + ', ' + clampByte(g) + ', ' + clampByte(b) + ', ' + a + ')';
}
function writeStyle(id, next) {
  var styleEl = document.getElementById(id);
  if (!styleEl || styleEl.textContent === next) return;
  styleEl.textContent = next;
}
function paintChipCss() {
  var parts = [];
  for (var i = 0; i < state.chips.length; i++) {
    var c = state.chips[i];
    parts.push('.csw-' + i + '{background:' + rgbaCss(c.r, c.g, c.b, c.transp) + '}');
  }
  writeStyle('color-chip-css', parts.join('\\n'));
}
function paintDraftCss() {
  writeStyle('color-draft-css', '.draft-swatch{background:' + rgbaCss(state.r, state.g, state.b, state.transp) + '}');
}
function setVal(el, value, force) {
  if (!el) return;
  if (!force && document.activeElement === el) return;
  if (el.value !== value) el.value = value;
}
function syncRadios() {
  var radios = document.querySelectorAll('input[name="write-as"]');
  for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === state.outStyle;
}
function paintDraft(force) {
  setVal(document.getElementById('color-picker'), toHex6({ r: state.r, g: state.g, b: state.b }).toLowerCase(), force);
  setVal(document.getElementById('color-value'), state.text, force);
  setVal(document.getElementById('color-transp'), String(state.transp), force);
  setVal(document.getElementById('color-transp-num'), String(state.transp), force);
  syncRadios();
}
function paintMeta() {
  var fmts = colorFormats(draftRgba());
  var namedRadio = document.getElementById('write-named');
  if (namedRadio) {
    namedRadio.disabled = !fmts.named;
    namedRadio.title = fmts.named ? 'color.red / color.blue / … when exact' : 'No exact Pine named color for this RGB';
  }
  if (!fmts.named && state.outStyle === 'named') {
    state.outStyle = 'hex';
    syncRadios();
  }
  var replacement = formatReplacement(state.r, state.g, state.b, state.transp, state.outStyle);
  var preview = document.getElementById('color-preview');
  if (preview) {
    preview.textContent = replacement;
    preview.title = replacement;
  }
  var copyBtn = document.getElementById('color-copy');
  if (copyBtn) {
    copyBtn.setAttribute('data-copy', replacement);
    copyBtn.setAttribute('data-label', 'Pine');
  }
  var map = {
    hex6: fmts.hex6,
    hex8: fmts.hex8,
    css: fmts.cssRgba,
    pineRgb: fmts.pineRgb,
    pineRgbT: fmts.pineRgbTransp,
    pineNew: fmts.pineNew,
    named: fmts.named
  };
  var rows = document.querySelectorAll('[data-format]');
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var id = row.getAttribute('data-format');
    var value = map[id];
    var code = row.querySelector('code');
    if (!value) {
      row.hidden = true;
      row.removeAttribute('data-copy');
    } else {
      row.hidden = false;
      if (code) code.textContent = value;
      row.setAttribute('data-copy', value);
      var label = row.getAttribute('data-label-name') || id;
      row.setAttribute('data-label', label);
    }
  }
  var replaceBtn = document.getElementById('color-replace');
  if (replaceBtn) {
    replaceBtn.disabled = !state.hit;
    replaceBtn.textContent = state.hit ? 'Replace L' + state.hit.line : 'Replace';
  }
  var chip = chipByKey(state.selectedKey);
  var allBtn = document.getElementById('color-replace-all');
  if (allBtn) {
    if (chip && chip.count > 1) {
      allBtn.hidden = false;
      allBtn.textContent = 'Replace all ' + chip.count;
    } else allBtn.hidden = true;
  }
  var jumpBtn = document.getElementById('color-jump');
  if (jumpBtn) {
    if (state.hit) {
      jumpBtn.hidden = false;
      jumpBtn.textContent = 'Jump L' + state.hit.line;
    } else jumpBtn.hidden = true;
  }
  var readout = document.getElementById('color-transp-readout');
  if (readout) readout.textContent = 't=' + state.transp + ' · 0 opaque';
  var range = document.getElementById('color-transp');
  if (range) range.setAttribute('aria-valuetext', 't=' + state.transp + ', 0 is opaque');
  paintDraftCss();
}
function paintSummary(box) {
  box.hidden = state.chips.length === 0;
  var empty = document.getElementById('color-empty');
  if (empty) empty.hidden = state.chips.length !== 0;
  var summary = document.getElementById('color-summary');
  if (summary) {
    var n = state.hits.length;
    summary.textContent = state.chips.length + ' unique · ' + n + ' hit' + (n === 1 ? '' : 's');
  }
}
function selectedChipIndex() {
  for (var i = 0; i < state.chips.length; i++) {
    if (state.chips[i].key === state.selectedKey) return i;
  }
  return -1;
}
function sameChipSet(box) {
  var nodes = box.querySelectorAll(':scope > [data-chip-index]');
  if (nodes.length !== state.chips.length) return false;
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute('data-key') !== state.chips[i].key) return false;
  }
  return true;
}
function syncChipButton(btn, chip, selected, tabbable) {
  btn.setAttribute('aria-selected', selected ? 'true' : 'false');
  btn.tabIndex = tabbable ? 0 : -1;
  btn.title = chip.label + ' ×' + chip.count + ' · L' + chip.first.line + ' — double-click to jump';
  var lab = btn.querySelector('.chip-label');
  if (lab && lab.textContent !== chip.shortLabel) lab.textContent = chip.shortLabel;
  var count = btn.querySelector('.chip-count');
  if (chip.count > 1) {
    if (!count) {
      count = document.createElement('span');
      count.className = 'chip-count';
      var mark = btn.querySelector('.chip-mark');
      if (mark) btn.insertBefore(count, mark);
      else btn.appendChild(count);
    }
    var countText = '×' + chip.count;
    if (count.textContent !== countText) count.textContent = countText;
  } else if (count) count.remove();
}
function paintChipSelection(box) {
  var nodes = box.querySelectorAll(':scope > [data-chip-index]');
  var selectedIndex = selectedChipIndex();
  for (var i = 0; i < nodes.length; i++) {
    var on = i === selectedIndex;
    syncChipButton(nodes[i], state.chips[i], on, on || (selectedIndex < 0 && i === 0));
  }
}
function renderChips() {
  var box = document.getElementById('color-chips');
  if (!box) return;
  if (sameChipSet(box)) {
    paintChipSelection(box);
    paintSummary(box);
    paintChipCss();
    return;
  }
  var focusKey = null;
  if (document.activeElement && document.activeElement.getAttribute) {
    focusKey = document.activeElement.getAttribute('data-key');
  }
  var selectedIndex = selectedChipIndex();
  box.replaceChildren();
  for (var i = 0; i < state.chips.length; i++) {
    var chip = state.chips[i];
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.setAttribute('role', 'option');
    btn.setAttribute('data-action', 'select');
    btn.setAttribute('data-key', chip.key);
    btn.setAttribute('data-chip-index', String(i));
    var on = i === selectedIndex;
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on || (selectedIndex < 0 && i === 0) ? 0 : -1;
    btn.title = chip.label + ' ×' + chip.count + ' · L' + chip.first.line + ' — double-click to jump';
    var sw = document.createElement('span');
    sw.className = 'chip-swatch csw-' + i;
    sw.setAttribute('aria-hidden', 'true');
    var lab = document.createElement('span');
    lab.className = 'chip-label';
    lab.textContent = chip.shortLabel;
    var mark = document.createElement('span');
    mark.className = 'chip-mark';
    mark.setAttribute('aria-hidden', 'true');
    btn.appendChild(sw);
    btn.appendChild(lab);
    if (chip.count > 1) {
      var count = document.createElement('span');
      count.className = 'chip-count';
      count.textContent = '×' + chip.count;
      btn.appendChild(count);
    }
    btn.appendChild(mark);
    box.appendChild(btn);
  }
  paintSummary(box);
  paintChipCss();
  if (focusKey && /^[0-9,]+$/.test(focusKey)) {
    var again = box.querySelector('[data-key="' + focusKey + '"]');
    if (again) again.focus();
  }
}
function postJump() {
  if (!vscodeApi || !state.hit) return;
  vscodeApi.postMessage({
    type: 'jump',
    uri: state.uri,
    from: state.hit.from,
    to: state.hit.to,
    expected: state.hit.text
  });
}
function postReplace(all) {
  var chip = chipByKey(state.selectedKey);
  if (!chip || !state.hit || !vscodeApi) {
    flash('Select a color in the script first');
    return;
  }
  var oldKey = chip.key;
  state.selectedKey = state.r + ',' + state.g + ',' + state.b + ',' + clampTransp(state.transp);
  state.draftDirty = true;
  save();
  vscodeApi.postMessage({
    type: all ? 'replaceAll' : 'replace',
    uri: state.uri,
    key: oldKey,
    from: state.hit.from,
    to: state.hit.to,
    expected: state.hit.text,
    r: state.r,
    g: state.g,
    b: state.b,
    transp: state.transp,
    style: state.outStyle
  });
}
function selectChip(chip, jump) {
  if (!chip) return;
  state.selectedKey = chip.key;
  state.hit = chip.first;
  state.draftDirty = false;
  state.r = chip.r;
  state.g = chip.g;
  state.b = chip.b;
  state.transp = chip.transp;
  state.text = toHex6({ r: chip.r, g: chip.g, b: chip.b });
  state.outStyle = styleFromColorKind(chip.first.kind);
  if (state.outStyle === 'named' && !colorFormats(draftRgba()).named) state.outStyle = 'hex';
  renderChips();
  paintDraft(true);
  paintMeta();
  save();
  if (jump) postJump();
}
function applyScan(msg) {
  var same = msg.uri === state.uri;
  var prevKey = state.selectedKey;
  state.uri = msg.uri || '';
  state.hits = msg.hits || [];
  state.chips = msg.chips || [];
  if (!state.chips.length) {
    state.selectedKey = null;
    state.hit = null;
    renderChips();
    paintMeta();
    save();
    return;
  }
  var chip = chipByKey(prevKey);
  if (same && chip) {
    state.selectedKey = prevKey;
    state.hit = chip.first;
    renderChips();
    paintMeta();
    save();
    return;
  }
  if (same && state.draftDirty) {
    state.hit = null;
    renderChips();
    paintMeta();
    save();
    return;
  }
  selectChip(state.chips[0], false);
}
function boot() {
  state.uri = INITIAL.uri || '';
  state.hits = INITIAL.hits || [];
  state.chips = INITIAL.chips || [];
  var saved = null;
  try { saved = vscodeApi && vscodeApi.getState ? vscodeApi.getState() : null; } catch (e) { saved = null; }
  if (saved && saved.uri === state.uri && saved.draft) {
    state.selectedKey = saved.selectedKey || null;
    state.draftDirty = !!saved.draftDirty;
    state.r = Number(saved.draft.r) || 0;
    state.g = Number(saved.draft.g) || 0;
    state.b = Number(saved.draft.b) || 0;
    state.transp = clampTransp(Number(saved.draft.transp) || 0);
    state.text = saved.draft.text || '';
    state.outStyle = saved.draft.outStyle || 'hex';
    var kept = chipByKey(state.selectedKey);
    state.hit = kept ? kept.first : null;
    renderChips();
    paintDraft(true);
    paintMeta();
    return;
  }
  if (state.chips.length) selectChip(state.chips[0], false);
  else {
    renderChips();
    paintDraft(true);
    paintMeta();
  }
}
document.addEventListener('click', function (event) {
  var node = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
  if (!node) return;
  var action = node.getAttribute('data-action');
  if (action === 'select') {
    var chip = chipByKey(node.getAttribute('data-key'));
    if (chip) selectChip(chip, false);
    return;
  }
  if (action === 'replace') postReplace(false);
  else if (action === 'replaceAll') postReplace(true);
  else if (action === 'jump') postJump();
});
document.addEventListener('dblclick', function (event) {
  var node = event.target && event.target.closest ? event.target.closest('#color-chips [data-key]') : null;
  if (!node) return;
  var chip = chipByKey(node.getAttribute('data-key'));
  if (chip) selectChip(chip, true);
});
var chipBox = document.getElementById('color-chips');
if (chipBox) chipBox.addEventListener('keydown', function (event) {
  if (!state.chips.length) return;
  var current = event.target && event.target.closest ? event.target.closest('[data-chip-index]') : null;
  if (!current) return;
  var index = Number(current.getAttribute('data-chip-index'));
  if (!isFinite(index)) return;
  var next = index;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(state.chips.length - 1, index + 1);
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, index - 1);
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = state.chips.length - 1;
  else if (event.key === 'Enter') {
    event.preventDefault();
    if (state.chips[index]) selectChip(state.chips[index], true);
    return;
  } else if (event.key === ' ') {
    event.preventDefault();
    if (state.chips[index]) selectChip(state.chips[index], false);
    return;
  } else return;
  event.preventDefault();
  if (next === index) return;
  selectChip(state.chips[next], false);
  var el = document.querySelector('#color-chips [data-chip-index="' + next + '"]');
  if (el) el.focus();
});
var picker = document.getElementById('color-picker');
if (picker) picker.addEventListener('input', function () {
  var parsed = parseColorInput(picker.value);
  if (!parsed) return;
  state.r = parsed.r;
  state.g = parsed.g;
  state.b = parsed.b;
  state.text = toHex6(parsed);
  state.draftDirty = true;
  var textEl = document.getElementById('color-value');
  if (textEl && document.activeElement !== textEl) textEl.value = state.text;
  paintMeta();
  save();
});
var textInput = document.getElementById('color-value');
if (textInput) {
  textInput.addEventListener('input', function () {
    state.text = textInput.value;
    state.draftDirty = true;
    var err = document.getElementById('color-value-error');
    textInput.removeAttribute('aria-invalid');
    if (err) err.textContent = '';
    var parsed = parseColorInput(textInput.value);
    if (parsed) {
      state.r = parsed.r;
      state.g = parsed.g;
      state.b = parsed.b;
      if (parsed.a < 255) state.transp = alphaToTransp(parsed.a);
      paintDraft(false);
      paintMeta();
    }
    save();
  });
  textInput.addEventListener('blur', function () {
    var parsed = parseColorInput(textInput.value);
    var err = document.getElementById('color-value-error');
    if (textInput.value.trim() && !parsed) {
      textInput.setAttribute('aria-invalid', 'true');
      if (err) err.textContent = 'Unrecognized color';
    } else if (parsed) {
      state.text = toHex6(parsed);
      textInput.value = state.text;
      save();
    }
  });
}
function onTransp(raw) {
  var n = Number(raw);
  if (!isFinite(n)) return;
  state.transp = clampTransp(n);
  state.draftDirty = true;
  var range = document.getElementById('color-transp');
  var num = document.getElementById('color-transp-num');
  if (range && document.activeElement !== range) range.value = String(state.transp);
  if (num && document.activeElement !== num) num.value = String(state.transp);
  paintMeta();
  save();
}
var rangeInput = document.getElementById('color-transp');
if (rangeInput) rangeInput.addEventListener('input', function () { onTransp(rangeInput.value); });
var numInput = document.getElementById('color-transp-num');
if (numInput) numInput.addEventListener('input', function () { onTransp(numInput.value); });
var write = document.getElementById('color-write');
if (write) write.addEventListener('change', function (event) {
  var input = event.target;
  if (!input || input.name !== 'write-as' || input.disabled) return;
  state.outStyle = input.value;
  state.draftDirty = true;
  paintMeta();
  save();
});
window.addEventListener('message', function (event) {
  var msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'scan') applyScan(msg);
  else if (msg.type === 'status' && typeof msg.text === 'string') flash(msg.text);
});
boot();
`.trim();
}

/** One IIFE: catalog, lib, initial scan, and the working-color UI. */
export function colorToolsScript(named: Readonly<Record<string, string>>, initial: unknown): string {
  return `(function () {
var vscodeApi = null;
try { vscodeApi = acquireVsCodeApi(); } catch (e) { vscodeApi = null; }
var NAMED = ${embedJsonForScript(named)};
var INITIAL = ${embedJsonForScript(initial)};
${colorToolsLibJs()}
${colorToolsBootJs()}
})();`;
}
