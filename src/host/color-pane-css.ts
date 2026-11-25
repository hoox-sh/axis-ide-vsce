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
 * Colors pane stylesheet.
 * Color fades are opt-in so `prefers-reduced-motion: reduce` is instant.
 * No spatial animation. Swatch paints stay in the nonce'd chip/draft rules.
 */
export const COLORS_PANE_CSS = `
  [hidden] { display: none !important; }
  .colors-pane { display: flex; flex-direction: column; gap: 10px; }
  .pane-head { display: flex; flex-direction: column; gap: 2px; }
  .pane-title {
    font-size: 12px; font-weight: 600; letter-spacing: 0.01em;
    margin: 0; color: var(--vscode-foreground, inherit);
  }
  .pane-head .summary { margin: 0; }
  .tools {
    display: flex; flex-direction: column; gap: 14px;
    margin: 0; padding: 0; border: 0;
  }
  .working {
    display: flex; flex-direction: column; gap: 8px;
    padding: 8px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.45));
    border-radius: 4px;
    background: var(--vscode-editorWidget-background, var(--vscode-input-background, transparent));
  }
  .working h2 {
    font-size: 13px; font-weight: 650; margin: 0;
    color: var(--vscode-foreground, inherit);
  }
  .formats { display: flex; flex-direction: column; gap: 4px; }
  .formats h2, .named-colors summary {
    font-size: 11px; font-weight: 600; letter-spacing: 0.04em;
    text-transform: uppercase; margin: 0;
    color: var(--vscode-descriptionForeground, #9aa3b2);
  }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; }
  .chip {
    display: inline-flex; align-items: center; gap: 4px;
    max-inline-size: 100%; min-block-size: 24px; padding: 2px 6px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.45));
    border-radius: 3px; background: transparent; color: inherit;
    font: inherit; font-size: 11px; cursor: pointer; text-align: start;
  }
  .chip-mark {
    inline-size: 0.9em; flex: none; text-align: center;
    font-size: 11px; font-weight: 700; line-height: 1;
  }
  .chip[aria-selected="true"] {
    border-color: var(--vscode-focusBorder, #007acc);
    border-inline-start-width: 3px;
    background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.28));
    color: var(--vscode-list-activeSelectionForeground, inherit);
  }
  .chip[aria-selected="true"] .chip-label {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .chip[aria-selected="true"] .chip-mark::before { content: "✓"; }
  .chip-swatch, .draft-swatch {
    inline-size: 14px; block-size: 14px; flex: none;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.55));
    border-radius: 2px;
  }
  .draft-swatch { inline-size: 36px; block-size: 36px; border-radius: 4px; }
  .chip-label, .chip-count, .preview, .format-row code, #color-value, #color-transp-num {
    font-family: var(--vscode-editor-font-family, ui-monospace, monospace);
  }
  .chip-count { color: var(--vscode-descriptionForeground, #9aa3b2); }
  .chip[aria-selected="true"] .chip-count {
    color: var(--vscode-list-activeSelectionForeground, inherit);
  }
  .picker-row { display: flex; align-items: center; gap: 8px; }
  input[type="color"] {
    inline-size: 40px; block-size: 36px; padding: 0; cursor: pointer;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.55));
    background: transparent;
  }
  .stack { display: flex; flex-direction: column; align-items: stretch; gap: 2px; flex: 1; min-inline-size: 0; }
  .stack > label, #color-write legend, .formats .hint, .choice {
    font-size: 11px; color: var(--vscode-descriptionForeground, #9aa3b2);
  }
  .choice { color: var(--vscode-foreground, inherit); min-block-size: 24px; }
  #color-value {
    width: 100%; min-block-size: 24px; padding: 2px 6px;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.45));
    border-radius: 2px; font: inherit; font-size: 12px;
  }
  #color-value[aria-invalid="true"] {
    border-color: var(--vscode-inputValidation-errorBorder, #f14c4c);
    border-style: dashed;
  }
  .field-error {
    min-block-size: 1.2em; margin: 0; font-size: 11px;
    color: var(--vscode-errorForeground, #f14c4c);
  }
  .transp-row { display: flex; align-items: center; gap: 8px; }
  input[type="range"] {
    flex: 1; margin: 0;
    accent-color: var(--vscode-focusBorder, #007acc);
  }
  #color-transp-num {
    inline-size: 4.5rem; min-block-size: 24px; padding: 2px 4px; text-align: center;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.45));
    border-radius: 2px; font: inherit; font-size: 12px;
  }
  #color-write { border: 0; margin: 0; padding: 0; min-inline-size: 0; }
  .write-as { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .choice { display: inline-flex; align-items: center; gap: 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 4px; }
  .colors-pane .btn-primary {
    background: var(--vscode-button-background, #0e639c);
    color: var(--vscode-button-foreground, #ffffff);
    border-color: transparent;
  }
  .colors-pane .btn:disabled { opacity: 0.55; }
  .preview {
    margin: 0; padding: 4px 6px; font-size: 12px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    border-radius: 2px;
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,0.12));
  }
  .format-row {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px;
    width: 100%; min-block-size: 24px; margin: 0; padding: 3px 6px;
    text-align: start; cursor: pointer;
    background: transparent; color: inherit; font: inherit; font-size: 11px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
    border-radius: 3px;
  }
  .format-row .format-name { color: var(--vscode-descriptionForeground, #9aa3b2); }
  .format-row code { font-size: 11px; }
  .named-colors {
    margin: 0; padding-block-start: 8px;
    border-block-start: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
  }
  .named-colors summary { cursor: pointer; }
  .named-colors .summary { margin: 6px 0; text-transform: none; letter-spacing: 0; font-weight: 400; }
  .named-colors .colors { margin: 0; }
  .colors-pane :where(button, input, summary):focus-visible {
    outline: 2px solid var(--vscode-focusBorder, #007acc);
    outline-offset: 2px;
  }
  .colors-pane .btn:hover {
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.18));
    border-color: var(--vscode-button-border, transparent);
  }
  .colors-pane .btn-primary:hover {
    background: var(--vscode-button-background, #0e639c);
    border-color: transparent;
  }
  .named-colors .swatch:hover {
    border-color: var(--vscode-widget-border, rgba(128,128,128,0.35));
  }
  @media (hover: hover) {
    .chip:hover {
      background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.16));
    }
    .chip[aria-selected="true"]:hover {
      background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.28));
    }
    .format-row:hover {
      background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.16));
    }
    .colors-pane .btn:hover {
      background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,0.32));
      border-color: var(--vscode-button-border, transparent);
    }
    .colors-pane .btn-primary:hover {
      background: var(--vscode-button-hoverBackground, #1177bb);
      border-color: transparent;
    }
    .named-colors .swatch:hover {
      background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.12));
      border-color: var(--vscode-focusBorder, #007acc);
    }
  }
  .chip:active, .format-row:active, .named-colors .swatch:active, .colors-pane .btn:active {
    border-color: var(--vscode-focusBorder, #007acc);
  }
  .chip, .colors-pane .btn, .format-row, .named-colors .swatch, .draft-swatch {
    @media (prefers-reduced-motion: no-preference) {
      transition: background-color 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out;
    }
  }
  @media (pointer: coarse) {
    .chip, .format-row, .colors-pane .btn, .named-colors .swatch, .choice { min-block-size: 40px; }
  }
  @media (forced-colors: active) {
    .chip[aria-selected="true"] { border-color: Highlight; }
  }
  .swatch-chip, .chip-swatch, .draft-swatch { forced-color-adjust: none; }
`;
