<!--
Copyright (C) 2026 jango_blockchained

This file is part of AXIS IDE (hoox-sh.axis-ide).

AXIS IDE is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, version 3 of the License only.

AXIS IDE is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.

SPDX-License-Identifier: AGPL-3.0-only
-->

# Security Policy

## Supported versions

Security fixes are applied on the default branch (`main`) of this repository.
The latest published extension version is the supported release line.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.

Report privately to the maintainer (**jango_blockchained**) via:

- GitHub Security Advisories on this repository (preferred), or
- A private channel linked from your GitHub profile

Include steps to reproduce, impact, and any suggested fix if you have one.

We will acknowledge receipt when possible and coordinate disclosure.

## Scope notes

AXIS IDE stores Pro (`pyn_…`) and Worker (`pn_…`) keys only in VS Code `SecretStorage` and never
writes them to settings (no keys in worker examples either). Treat paths that could
leak keys (logs, webview messages, diagnostics) as security relevant. Lightweight core: only chart + minimal run + secrets (full studios/live/MCP removed).
