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

"""Live-load indicator scripts through the real PYNE language server.

Spawns the PYNE LSP over stdio, opens each selected indicator script from
``media/builtins/catalog.json`` with ``textDocument/didOpen``, then collects
both pushed ``textDocument/publishDiagnostics`` and pulled
``textDocument/diagnostic`` results for each configuration.

Run:
  python3 scripts/lsp-indicator-audit.py \\
      --json .oo/plans/lsp-indicator-audit-2026-12-17.json

Options:
  --limit N            max indicator scripts to load (default 50)
  --python PATH        interpreter that can run pynescript.langserver
  --server-cmd CMD     override server command (shell-split)
  --json PATH          output JSON report
  --md PATH            output Markdown summary (optional)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shlex
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SEVERITY_NAMES = {
    1: "Error",
    2: "Warning",
    3: "Information",
    4: "Hint",
}

CONFIGS: list[tuple[str, dict[str, Any]]] = [
    ("default", {"styleDiagnostics": False, "semanticDiagnostics": False}),
    (
        "style+semantic",
        {"styleDiagnostics": True, "semanticDiagnostics": True},
    ),
]


class LspClient:
    """Minimal JSON-RPC stdio client for the PYNE language server."""

    def __init__(self, cmd: list[str], cwd: str | None = None) -> None:
        self._stderr = tempfile.NamedTemporaryFile(prefix="pyne-lsp-", suffix=".log", delete=False)
        self.proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self._stderr,
            cwd=cwd,
        )
        self._next_id = 1
        self.published: dict[str, list[dict[str, Any]]] = {}
        self.publish_events: list[dict[str, Any]] = []
        self.server_requests: list[dict[str, Any]] = []

    def _read_message(self) -> dict[str, Any]:
        assert self.proc.stdout is not None
        headers: dict[str, str] = {}
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise EOFError("language server closed stdout")
            if line in (b"\r\n", b"\n"):
                break
            text = line.decode("utf-8", errors="replace")
            if ":" in text:
                key, value = text.split(":", 1)
                headers[key.strip().lower()] = value.strip()
        length = int(headers.get("content-length", "0"))
        body = self.proc.stdout.read(length)
        if len(body) != length:
            raise EOFError("truncated language server message")
        return json.loads(body.decode("utf-8"))

    def _send(self, message: dict[str, Any]) -> None:
        assert self.proc.stdin is not None
        data = json.dumps(message).encode("utf-8")
        header = f"Content-Length: {len(data)}\r\n\r\n".encode("ascii")
        self.proc.stdin.write(header + data)
        self.proc.stdin.flush()

    def notify(self, method: str, params: Any) -> None:
        self._send({"jsonrpc": "2.0", "method": method, "params": params})

    def _handle_incoming(self, message: dict[str, Any]) -> None:
        method = message.get("method")
        if method == "textDocument/publishDiagnostics":
            params = message.get("params") or {}
            uri = params.get("uri")
            if isinstance(uri, str):
                diagnostics = params.get("diagnostics") or []
                self.published[uri] = diagnostics
                self.publish_events.append(
                    {
                        "uri": uri,
                        "version": params.get("version"),
                        "count": len(diagnostics),
                    }
                )
            return
        if method and "id" in message:
            # Server-to-client request (e.g. workspace/diagnostic/refresh).
            self.server_requests.append({"method": method, "id": message["id"]})
            self._send({"jsonrpc": "2.0", "id": message["id"], "result": None})

    def request(self, method: str, params: Any) -> dict[str, Any]:
        request_id = self._next_id
        self._next_id += 1
        self._send({"jsonrpc": "2.0", "id": request_id, "method": method, "params": params})
        while True:
            message = self._read_message()
            if message.get("id") == request_id and (
                "result" in message or "error" in message
            ):
                return message
            self._handle_incoming(message)

    def drain_notifications(self, timeout: float = 0.15) -> None:
        """Read any queued server notifications without blocking forever."""
        import select

        assert self.proc.stdout is not None
        fd = self.proc.stdout.fileno()
        while True:
            ready, _, _ = select.select([fd], [], [], timeout)
            if not ready:
                return
            message = self._read_message()
            self._handle_incoming(message)
            timeout = 0.05

    def close(self) -> None:
        try:
            self.request("shutdown", None)
            self.notify("exit", None)
        except Exception:
            pass
        try:
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()
        self._stderr.close()


def select_indicators(indicators: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    """Pick up to *limit* indicators, round-robin across categories.

    Catalog order is category-grouped, so a plain prefix would only exercise
    the first categories. Round-robin keeps every category represented and
    returns the selection in catalog order for stable reports.
    """
    if limit <= 0:
        return []
    buckets: dict[str, list[int]] = {}
    for index, script in enumerate(indicators):
        buckets.setdefault(str(script.get("category") or ""), []).append(index)
    order = list(buckets.keys())
    picked: list[int] = []
    cursor = {category: 0 for category in order}
    while len(picked) < limit:
        progressed = False
        for category in order:
            bucket = buckets[category]
            pos = cursor[category]
            if pos >= len(bucket):
                continue
            picked.append(bucket[pos])
            cursor[category] = pos + 1
            progressed = True
            if len(picked) >= limit:
                break
        if not progressed:
            break
    return [indicators[index] for index in sorted(picked)]


def normalize_diag(diag: dict[str, Any]) -> dict[str, Any]:
    severity = diag.get("severity")
    rng = diag.get("range") or {}
    start = rng.get("start") or {}
    end = rng.get("end") or {}
    return {
        "severity": SEVERITY_NAMES.get(severity, f"Unknown({severity})"),
        "severityNumber": severity,
        "code": diag.get("code"),
        "source": diag.get("source"),
        "line": start.get("line"),
        "character": start.get("character"),
        "endLine": end.get("line"),
        "endCharacter": end.get("character"),
        "message": diag.get("message"),
    }


def run_session(
    server_cmd: list[str],
    scripts: list[dict[str, Any]],
    config_name: str,
    settings: dict[str, Any],
) -> dict[str, Any]:
    client = LspClient(server_cmd)
    try:
        init = client.request(
            "initialize",
            {
                "processId": os.getpid(),
                "rootUri": None,
                "capabilities": {},
                "initializationOptions": settings,
            },
        )
        if "error" in init:
            raise RuntimeError(f"initialize failed: {init['error']}")
        client.notify("initialized", {})

        results: list[dict[str, Any]] = []
        for script in scripts:
            uri = f"file:///tmp/axis-builtins/{script['id']}.pine"
            client.notify(
                "textDocument/didOpen",
                {
                    "textDocument": {
                        "uri": uri,
                        "languageId": "pinescript",
                        "version": 1,
                        "text": script["code"],
                    }
                },
            )
            pull = client.request(
                "textDocument/diagnostic",
                {"textDocument": {"uri": uri}},
            )
            if "error" in pull:
                raise RuntimeError(f"pull diagnostics failed for {script['id']}: {pull['error']}")
            client.drain_notifications()
            pulled_raw = (pull.get("result") or {}).get("items") or []
            published_raw = client.published.get(uri) or []
            pulled = [normalize_diag(d) for d in pulled_raw]
            published = [normalize_diag(d) for d in published_raw]
            results.append(
                {
                    "id": script["id"],
                    "title": script.get("title"),
                    "category": script.get("category"),
                    "codeSha256": hashlib.sha256(script["code"].encode("utf-8")).hexdigest(),
                    "pulled": pulled,
                    "published": published,
                    "publishMatchesPull": pulled == published,
                }
            )
            client.notify("textDocument/didClose", {"textDocument": {"uri": uri}})
    finally:
        client.close()

    return {
        "config": config_name,
        "settings": settings,
        "scripts": results,
    }


def summarize(config_result: dict[str, Any]) -> dict[str, Any]:
    by_severity = {name: 0 for name in SEVERITY_NAMES.values()}
    by_code: dict[str, int] = {}
    scripts_with_diags = 0
    publish_mismatches = 0
    for script in config_result["scripts"]:
        if script["pulled"]:
            scripts_with_diags += 1
        if not script["publishMatchesPull"]:
            publish_mismatches += 1
        for diag in script["pulled"]:
            by_severity[diag["severity"]] = by_severity.get(diag["severity"], 0) + 1
            code = str(diag.get("code") or "none")
            by_code[code] = by_code.get(code, 0) + 1
    return {
        "scripts": len(config_result["scripts"]),
        "scriptsWithDiagnostics": scripts_with_diags,
        "diagnostics": sum(by_severity.values()),
        "bySeverity": by_severity,
        "byCode": dict(sorted(by_code.items())),
        "publishPullMismatches": publish_mismatches,
    }


def render_markdown(report: dict[str, Any], json_path: str) -> str:
    lines = [
        "# LSP indicator audit — live-loaded AXIS builtins",
        "",
        f"- generated: {report['generatedAt']}",
        f"- catalog: `{report['catalog']}`",
        f"- scripts loaded: {report['scriptCount']}",
        f"- server: `{' '.join(report['serverCmd'])}`",
        f"- json: `{json_path}`",
        "",
    ]
    for result in report["configs"]:
        summary = result["summary"]
        lines.extend(
            [
                f"## Config: {result['config']}",
                "",
                f"- settings: `{json.dumps(result['settings'])}`",
                f"- scripts: {summary['scripts']}, with diagnostics: {summary['scriptsWithDiagnostics']}",
                f"- diagnostics: {summary['diagnostics']} — {summary['bySeverity']}",
                f"- by code: {summary['byCode']}",
                f"- publish/pull mismatches: {summary['publishPullMismatches']}",
                "",
            ]
        )
        for script in result["scripts"]:
            if not script["pulled"]:
                continue
            lines.append(f"### {script['id']} ({script['category']})")
            lines.append("")
            for diag in script["pulled"]:
                lines.append(
                    f"- **{diag['severity']}** `{diag['code']}` "
                    f"L{diag['line'] + 1}:C{diag['character'] + 1} — {diag['message']}"
                )
            lines.append("")
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=50)
    parser.add_argument(
        "--catalog",
        default="media/builtins/catalog.json",
    )
    parser.add_argument(
        "--python",
        default="/mnt/data/home/jango/Git/hoox-open-trading-stack/pynescript/.venv/bin/python",
    )
    parser.add_argument("--server-cmd", default="")
    parser.add_argument(
        "--json",
        default=".oo/plans/lsp-indicator-audit-2026-12-17.json",
    )
    parser.add_argument("--md", default="")
    args = parser.parse_args()

    catalog_path = Path(args.catalog)
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    indicators = [s for s in catalog.get("scripts", []) if s.get("kind") == "indicator"]
    selected = select_indicators(indicators, args.limit)
    if not selected:
        print("BLOCKED: no indicator scripts selected", file=sys.stderr)
        return 1

    server_cmd = (
        shlex.split(args.server_cmd)
        if args.server_cmd
        else [args.python, "-m", "pynescript.langserver"]
    )

    configs: list[dict[str, Any]] = []
    for config_name, settings in CONFIGS:
        print(
            f"LSP_AUDIT config={config_name} scripts={len(selected)} "
            f"server={' '.join(server_cmd)}",
            flush=True,
        )
        result = run_session(server_cmd, selected, config_name, settings)
        result["summary"] = summarize(result)
        configs.append(result)
        print(
            f"LSP_AUDIT config={config_name} diagnostics={result['summary']['diagnostics']} "
            f"bySeverity={result['summary']['bySeverity']} "
            f"mismatches={result['summary']['publishPullMismatches']}",
            flush=True,
        )

    report = {
        "schema": "axis.lsp-indicator-audit.v1",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "catalog": str(catalog_path),
        "catalogGeneratedAt": catalog.get("generatedAt"),
        "scriptCount": len(selected),
        "serverCmd": server_cmd,
        "configs": configs,
    }

    json_path = Path(args.json)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if args.md:
        md_path = Path(args.md)
        md_path.parent.mkdir(parents=True, exist_ok=True)
        md_path.write_text(render_markdown(report, str(json_path)), encoding="utf-8")
    print(f"LSP_AUDIT json={json_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
