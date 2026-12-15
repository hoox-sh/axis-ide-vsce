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

import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliArgsFromVSCodeExecutablePath,
  runTests,
} from '@vscode/test-electron';
import { findPyneVsix, isCI } from './pyne-vsix';

async function main(): Promise<void> {
  try {
    const extensionDevelopmentPath = path.resolve(__dirname, '../../');
    const extensionTestsPath = path.resolve(__dirname, './index');
    const vscodeExecutablePath = await downloadAndUnzipVSCode('1.102.0');

    const pyneVsix = findPyneVsix();
    if (!pyneVsix) {
      const hint =
        'Set AXIS_IDE_PYNE_VSIX to a pyne-vscode-*.vsix path, or place one under a sibling pynescript/pyne checkout.';
      if (isCI()) {
        console.error(`[axis-ide test] Missing hoox-sh.pyne VSIX (required in CI). ${hint}`);
        process.exit(1);
      }
      console.warn(`[axis-ide test] No PYNE VSIX found; activation may fail. ${hint}`);
    } else {
      const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(vscodeExecutablePath);
      console.log(`[axis-ide test] Installing dependency VSIX: ${pyneVsix}`);
      const install = spawnSync(cli, [...cliArgs, '--install-extension', pyneVsix], {
        encoding: 'utf8',
        stdio: 'inherit',
      });
      if (install.status !== 0) {
        const msg = '[axis-ide test] PYNE VSIX install failed.';
        if (isCI()) {
          console.error(msg);
          process.exit(1);
        }
        console.warn(`${msg} Continuing locally (activation may soft-fail).`);
      }
    }

    // Keep hoox-sh.pyne loadable — do not pass --disable-extensions.
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: ['--disable-workspace-trust'],
    });
  } catch (err) {
    console.error('Failed to run tests', err);
    process.exit(1);
  }
}

void main();
