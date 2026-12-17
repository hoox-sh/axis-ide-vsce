#!/usr/bin/env python3
# Copyright (C) 2026 jango_blockchained
#
# This file is part of AXIS IDE (hoox-sh.axis-ide).
#
# AXIS IDE is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, version 3 only.
#
# AXIS IDE is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.
#
# SPDX-License-Identifier: AGPL-3.0-only

"""Live LSP check that Format Document clears cosmetic diagnostics (C002/C004).

Spawns the PYNE language server, opens AXIS indicator scripts, requests
``textDocument/formatting``, applies the edit via ``textDocument/didChange``,
pulls diagnostics before/after, and re-requests formatting to prove
idempotency.

Run:
  python3 scripts/lsp-format-audit.py \\
      --json .oo/plans/lsp-format-audit-2026-12-17.json
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _load_client_module():
    path = Path(__file__).with_name("lsp-indicator-audit.py")
    spec = importlib.util.spec_from_file_location("lsp_indicator_audit", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _apply_edit(source: str, edit: dict[str, Any]) -> str:
    lines = source.split("\n")
    rng = edit.get("range") or {}
    start = rng.get("start") or {}
    end = rng.get("end") or {}
    start_line = int(start.get("line", 0))
    end_line = int(end.get("line", 0))
    start_char = int(start.get("character", 0))
    end_char = int(end.get("character", 0))
    while len(lines) <= max(start_line, end_line):
        lines.append("")

    def offset(line: int, character: int) -> int:
        return sum(len(text) + 1 for text in lines[:line]) + min(max(0, character), len(lines[line]))

    start_offset = offset(start_line, start_char)
    end_offset = offset(end_line, end_char)
    if end_offset < start_offset:
        start_offset, end_offset = end_offset, start_offset
    return source[:start_offset] + str(edit.get("newText", "")) + source[end_offset:]


def _cosmetic_counts(diagnostics: list[dict[str, Any]]) -> dict[str, int]:
    counts = {"C002": 0, "C004": 0, "E001": 0}
    for diag in diagnostics:
        code = str(diag.get("code") or "")
        if code in counts:
            counts[code] += 1
    return counts


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=95)
    parser.add_argument("--catalog", default="media/builtins/catalog.json")
    parser.add_argument(
        "--python",
        default="/mnt/data/home/jango/Git/hoox-open-trading-stack/pynescript/.venv/bin/python",
    )
    parser.add_argument("--json", default=".oo/plans/lsp-format-audit-2026-12-17.json")
    args = parser.parse_args()

    mod = _load_client_module()
    catalog = json.loads(Path(args.catalog).read_text(encoding="utf-8"))
    indicators = [s for s in catalog.get("scripts", []) if s.get("kind") == "indicator"]
    selected = mod.select_indicators(indicators, args.limit)

    server_cmd = [args.python, "-m", "pynescript.langserver"]
    client = mod.LspClient(server_cmd)
    results: list[dict[str, Any]] = []
    failures = 0
    try:
        init = client.request(
            "initialize",
            {
                "processId": 0,
                "rootUri": None,
                "capabilities": {},
                "initializationOptions": {"styleDiagnostics": True, "semanticDiagnostics": True},
            },
        )
        if "error" in init:
            raise RuntimeError(f"initialize failed: {init['error']}")
        client.notify("initialized", {})
        for script in selected:
            uri = f"file:///tmp/axis-builtins/{script['id']}.pine"
            source = script["code"]
            client.notify(
                "textDocument/didOpen",
                {
                    "textDocument": {
                        "uri": uri,
                        "languageId": "pinescript",
                        "version": 1,
                        "text": source,
                    }
                },
            )
            before = client.request(
                "textDocument/diagnostic", {"textDocument": {"uri": uri}}
            )
            before_items = (before.get("result") or {}).get("items") or []
            before_counts = _cosmetic_counts(before_items)

            fmt = client.request(
                "textDocument/formatting",
                {
                    "textDocument": {"uri": uri},
                    "options": {"tabSize": 4, "insertSpaces": True},
                },
            )
            edits = fmt.get("result") or []
            formatted = source
            if edits:
                # Full-document format returns one whole-buffer edit.
                formatted = _apply_edit(source, edits[0])
                client.notify(
                    "textDocument/didChange",
                    {
                        "textDocument": {"uri": uri, "version": 2},
                        "contentChanges": [{"text": formatted}],
                    },
                )
            after = client.request(
                "textDocument/diagnostic", {"textDocument": {"uri": uri}}
            )
            after_items = (after.get("result") or {}).get("items") or []
            after_counts = _cosmetic_counts(after_items)

            fmt2 = client.request(
                "textDocument/formatting",
                {
                    "textDocument": {"uri": uri},
                    "options": {"tabSize": 4, "insertSpaces": True},
                },
            )
            second_edits = fmt2.get("result") or []
            idempotent = len(second_edits) == 0
            ok = after_counts["C002"] == 0 and after_counts["C004"] == 0 and after_counts["E001"] == 0 and idempotent
            if not ok:
                failures += 1
            results.append(
                {
                    "id": script["id"],
                    "before": before_counts,
                    "after": after_counts,
                    "changed": bool(edits),
                    "idempotent": idempotent,
                    "ok": ok,
                }
            )
            client.notify("textDocument/didClose", {"textDocument": {"uri": uri}})
    finally:
        client.close()

    report = {
        "schema": "axis.lsp-format-audit.v1",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "scriptCount": len(selected),
        "failures": failures,
        "results": results,
    }
    out = Path(args.json)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"LSP_FORMAT_AUDIT scripts={len(selected)} failures={failures} json={out}")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
