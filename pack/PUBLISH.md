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

# Publishing AXIS Trading Pack

Publisher **`hoox-sh`**, extension id **`hoox-sh.axis-pack`**.

Full Marketplace + Open VSX dry-run steps, token verify, and **publish order**
(IDE before pack; pack only after `hoox-sh.pyne` + `hoox-sh.axis-ide` are live
on the target gallery) live in:

**[`../PUBLISH.md`](../PUBLISH.md)**

Quick package dry-run (no upload):

```bash
bun run pack:package
# → pack/axis-pack-<ver>.vsix
```

This `PUBLISH.md` is **repo-only** — listed in pack `.vscodeignore` so it does
not ship inside `axis-pack-*.vsix` (README.md still ships).
