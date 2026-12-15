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
 * Shared PYNE dependency-VSX discovery for the Electron launchers
 * (`runTest.ts`, `captureScreenshots.ts`). Not a mocha file.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { isVersionOlderThan } from '../semver';

export function isCI(): boolean {
  return !!(process.env.CI || process.env.GITHUB_ACTIONS);
}

function versionFromPyneVsix(filePath: string): string | undefined {
  const m = /^pyne-vscode-(.+)\.vsix$/i.exec(path.basename(filePath));
  return m?.[1];
}

/** Prefer the highest release-segment version among candidate VSIX paths. */
function pickNewestPyneVsix(paths: string[]): string | undefined {
  let best: string | undefined;
  let bestVer: string | undefined;
  for (const p of paths) {
    const ver = versionFromPyneVsix(p);
    if (!ver) continue;
    if (!bestVer || isVersionOlderThan(bestVer, ver)) {
      best = p;
      bestVer = ver;
    }
  }
  return best;
}

/** Prefer AXIS_IDE_PYNE_VSIX; else newest pyne-vscode-*.vsix in sibling checkouts. */
export function findPyneVsix(): string | undefined {
  const override = process.env.AXIS_IDE_PYNE_VSIX?.trim();
  if (override) {
    return fs.existsSync(override) ? override : undefined;
  }

  // Compiled to <repo>/out/test — the sibling stack root is two levels above
  // the repo; the previous four-level root is kept for older layouts.
  const repoRoot = path.resolve(__dirname, '../..');
  const stackRoot = path.resolve(repoRoot, '..');
  const upOneMore = path.resolve(stackRoot, '..');
  const dirs = [
    path.join(stackRoot, 'pynescript/vscode-extension'),
    path.join(stackRoot, 'pyne/vscode-extension'),
    path.join(upOneMore, 'pynescript/vscode-extension'),
    path.join(upOneMore, 'pyne/vscode-extension'),
  ];

  const found: string[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (/^pyne-vscode-.*\.vsix$/i.test(name)) {
        found.push(path.join(dir, name));
      }
    }
  }
  return pickNewestPyneVsix(found);
}
