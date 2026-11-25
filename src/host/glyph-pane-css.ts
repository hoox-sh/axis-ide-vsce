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
 * Glyphs pane stylesheet. Fades are opt-in so reduced motion is instant.
 * Hover fill is pointer-only. No scale or slide.
 * `content-visibility` is omitted: it can drop off-screen buttons out of
 * sequential keyboard order, and this grid is the tabbable working group.
 */
export const GLYPHS_PANE_CSS = `
  .glyphs-pane { display: flex; flex-direction: column; gap: 8px; }
  .glyph-find { display: flex; flex-direction: column; gap: 2px; }
  .glyph-find .field-label { margin: 6px 0 2px; }
  .glyph-find .field-label:first-child { margin-top: 0; }
  .glyph-find :is(.search, .cat-select) {
    width: 100%; min-height: 26px; margin: 0; padding: 2px 8px;
    color: var(--vscode-input-foreground, inherit);
    background: var(--vscode-input-background, transparent);
    border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.4));
    border-radius: 2px; font: inherit;
  }
  .working {
    display: flex; flex-direction: column; gap: 10px;
    margin: 0; padding: 8px;
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.45));
    border-radius: 4px;
    background: var(--vscode-editorWidget-background, transparent);
  }
  .glyph-block { display: flex; flex-direction: column; gap: 4px; margin: 0; }
  .glyph-block[hidden] { display: none; }
  .group-label {
    margin: 0; font-size: 11px; font-weight: 600; letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--vscode-descriptionForeground, #9aa3b2);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 4px;
  }
  .cell {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    min-height: 64px; min-width: 0; padding: 6px 4px; cursor: pointer;
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.12));
    color: var(--vscode-foreground, inherit);
    border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.35));
    border-radius: 3px; font: inherit; text-align: center;
  }
  .cell[hidden] { display: none; }
  .cell-char {
    font-size: 18px; line-height: 1.2;
    color: var(--vscode-foreground, inherit);
  }
  .cell-name {
    font-size: 11px; line-height: 1.25; font-weight: 600;
    color: var(--vscode-foreground, inherit);
    max-width: 100%; overflow-wrap: anywhere;
  }
  .cell-hex {
    font-size: 10px; line-height: 1.25;
    color: var(--vscode-descriptionForeground, #9aa3b2);
    font-family: var(--vscode-editor-font-family, monospace);
    max-width: 100%; overflow-wrap: anywhere;
  }
  .cell:focus-visible {
    outline: 2px solid var(--vscode-focusBorder, #007acc);
    outline-offset: 2px;
  }
  .cell:active {
    background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.35));
    border-color: var(--vscode-focusBorder, #007acc);
  }
  @media (hover: hover) {
    .cell:hover {
      background: var(--vscode-list-hoverBackground, rgba(128,128,128,0.18));
      border-color: var(--vscode-focusBorder, #007acc);
    }
    .cell:hover:active {
      background: var(--vscode-list-activeSelectionBackground, rgba(0, 122, 204, 0.35));
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .cell {
      transition: background-color 120ms ease-out, border-color 120ms ease-out;
    }
  }
  @media (forced-colors: active) {
    .cell:focus-visible { outline-color: Highlight; }
    .cell:active { border-color: Highlight; }
  }
`;
