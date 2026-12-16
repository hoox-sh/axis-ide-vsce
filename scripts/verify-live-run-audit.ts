// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 only.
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
 * Machine-checkable verifier for the persisted live-run audit report.
 * Exits 0 and prints the expected token only when 20/20 strategies passed
 * with 0 mismatches.
 *
 * Run: bun scripts/verify-live-run-audit.ts [report.json]
 */

import { verifyAuditReport } from './live-run-audit-lib';

const path = process.argv[2] ?? '.oo/plans/live-run-audit-2026-12-16.json';
const file = Bun.file(path);
if (!(await file.exists())) {
  console.error(`LIVE_RUN_AUDIT_FAIL missing report ${path}`);
  process.exit(1);
}
let parsed: unknown;
try {
  parsed = JSON.parse(await file.text());
} catch (error) {
  console.error(`LIVE_RUN_AUDIT_FAIL invalid JSON ${path}: ${String(error)}`);
  process.exit(1);
}
const result = verifyAuditReport(parsed);
if (!result.ok) {
  for (const error of result.errors) console.error(`LIVE_RUN_AUDIT_FAIL ${error}`);
  console.error(result.token);
  process.exit(1);
}
console.log(result.token);
process.exit(0);
