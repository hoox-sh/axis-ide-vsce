# Copyright (C) 2026 jango_blockchained
#
# This file is part of AXIS IDE (hoox-sh.axis-ide).
#
# AXIS IDE is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, version 3 of the License only.
#
# SPDX-License-Identifier: AGPL-3.0-only

"""Pyodide bridge: same ``pynescript.runtime.Runtime`` envelope as Flask ``POST /run``.

Loaded after micropip installs a trusted ``hoox-pyne`` / pynescript wheel
(deps=false: no Click/requests/tqdm). Compile/Numba is not available in Wasm;
``mode=auto`` falls back inside Runtime to interpret.
"""

from __future__ import annotations

import json
from typing import Any

from pynescript.runtime import Runtime

_RUNTIME: Runtime | None = None


def _runtime() -> Runtime:
    global _RUNTIME
    if _RUNTIME is None:
        _RUNTIME = Runtime()
    return _RUNTIME


def _resolve_index(value: Any, fallback: int, n_bars: int) -> int:
    if value is None or isinstance(value, bool):
        return fallback
    try:
        i = int(value)
    except (TypeError, ValueError):
        return fallback
    if i < 0:
        i += n_bars
    return max(0, min(n_bars - 1, i))


def _series_len(out: dict[str, Any]) -> int:
    for key in ("series", "plots"):
        val = out.get(key)
        if isinstance(val, dict):
            for col in val.values():
                if isinstance(col, list):
                    return len(col)
        elif isinstance(val, list):
            return len(val)
    return 0


def _slice_member(val: Any, lo: int, hi: int) -> Any:
    if isinstance(val, list):
        return val[lo : hi + 1]
    if isinstance(val, dict):
        return {k: (v[lo : hi + 1] if isinstance(v, list) else v) for k, v in val.items()}
    return val


def _window_envelope(out: dict[str, Any], from_bar: Any, to_bar: Any) -> dict[str, Any]:
    """Trim per-bar vectors the way the worker ``apply_window`` does.

    The bar loop still ran on the full series. Absent bounds leave ``out`` as-is.
    """
    if from_bar is None and to_bar is None:
        return out
    n_bars = _series_len(out)
    if n_bars <= 0:
        return out
    lo = _resolve_index(from_bar, 0, n_bars)
    hi = _resolve_index(to_bar, n_bars - 1, n_bars)
    if hi < lo:
        lo, hi = hi, lo
    if lo == 0 and hi == n_bars - 1:
        return out
    trimmed = dict(out)
    for key in ("series", "plots", "times"):
        if key in trimmed:
            trimmed[key] = _slice_member(trimmed[key], lo, hi)
    trimmed["window"] = {
        "from_bar": lo,
        "to_bar": hi,
        "bars": hi - lo + 1,
        "total_bars": n_bars,
    }
    return trimmed


def run_script(
    script: str,
    bars: list,
    mode: str = "interpret",
    libraries: list | None = None,
    inputs: dict | None = None,
    timeframe: str | None = None,
    from_bar: int | None = None,
    to_bar: int | None = None,
) -> str:
    """Always return a JSON string for the JS host (never raise).

    ``timeframe`` / ``from_bar`` / ``to_bar`` match the Pro ``/run`` body.
    The window trims the envelope after the full run (warmup stays intact).
    """
    mode_norm = (mode or "interpret").strip().lower()
    if mode_norm not in ("interpret", "compile", "auto"):
        mode_norm = "interpret"
    try:
        kwargs: dict[str, Any] = {
            "source_code": script,
            "ohlcv_data": bars or [],
            "mode": mode_norm,
        }
        if libraries:
            kwargs["libraries"] = libraries
        if inputs:
            kwargs["inputs"] = inputs
        rt = _runtime()
        # Chart ``timeframe.*``. Empty clears a previous run's period on the
        # cached Runtime so one chart cannot stick on the next.
        rt.timeframe = timeframe.strip() if isinstance(timeframe, str) and timeframe.strip() else None
        out = rt.run(**kwargs)
        if not isinstance(out, dict):
            out = {"status": "error", "error": "Runtime.run returned non-dict", "error_kind": "runtime"}
        else:
            if "status" not in out:
                out["status"] = "success"
            out = _window_envelope(out, from_bar, to_bar)
        return json.dumps(out, allow_nan=False, default=str)
    except Exception as e:  # noqa: BLE001 — envelope must always serialize
        return json.dumps(
            {
                "status": "error",
                "plots": {},
                "series": {},
                "events": [],
                "error": f"{type(e).__name__}: {e}",
                "error_kind": "runtime",
                "meta": {"mode": mode_norm},
            }
        )
