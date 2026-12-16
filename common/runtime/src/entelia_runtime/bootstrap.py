"""The standard system, built once: the Admin User starts the configurator on the standard
definition (``entelia-sel`` ``definitions/``), by ordinary execution. Every call is keyed, so an
interrupted construction continues where it was, and a finished one does nothing."""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path
from typing import Any, Callable

import httpx
import yaml

APPROVE = ["sandbox__*", "mcp__*"]  # the tools a person says yes to: they reach outside the Workspace


def plan(definition: Path, storage_driver: str) -> list[dict]:
    """The standard definition with the names this deployment binds (``entelia_runtime``)."""
    from entelia_core.definitions import compile_definition
    doc = yaml.safe_load(definition.read_text())
    doc["services"]["model"]["init"]["target"] = {"driver": "deployment", "service": "default"}
    doc["services"]["sessions"]["init"]["target"]["init"]["approve"] = APPROVE
    return compile_definition(doc, {"model": "default", "storage": "users", "storage_driver": storage_driver,
                                    "sandbox_driver": "deployment", "mcp_server": "tools"})


def build(engine: str, token: str, definition: Path, storage_driver: str, namespace: str, timeout_s: float = 300) -> None:
    """Returns when the system is built. ``token``: the ``admin`` alias's; ``namespace``: the system's,
    the one its Workers' configuration names."""
    from entelia_core.bootstrap import bootstrap as stages
    from entelia_std.protocol import state_of
    with httpx.Client(base_url=engine, headers={"Authorization": f"Bearer {token}"}, timeout=10) as http:

        def results() -> dict[str, Any] | None:
            try:
                r = http.get("/v1/external/admin/data")
            except httpx.TransportError:
                return None
            return state_of(r.json()["data"])[1]["results"] if r.status_code == 200 else None

        def wait(test: Callable[[], Any], what: str) -> Any:
            deadline = time.monotonic() + timeout_s
            while not (v := test()):
                if time.monotonic() > deadline:
                    raise TimeoutError(f"timed out: {what}")
                time.sleep(0.2)
            return v

        def finished(done: dict) -> bool:
            return done.get("bootstrap:run", {}).get("ok", {}).get("phase") == "done"

        done = wait(lambda: (r := results()) is not None and [r], "the Engine's administrator")[0]
        if finished(done):
            return
        for stage in stages(plan(definition, storage_driver), namespace=namespace):
            for c in stage:
                if c["key"] not in done:
                    http.post("/v1/external/admin/inputs", json={
                        "input": base64.b64encode(json.dumps(c).encode()).decode()}).raise_for_status()
            done = wait(lambda: (r := results()) and all(c["key"] in r for c in stage) and r, "a construction step")
            refused = [done[c["key"]] for c in stage if "ok" not in done[c["key"]]]
            if refused:
                raise RuntimeError(f"the system could not be built: {refused}")
        if not finished(done):
            raise RuntimeError(f"the system could not be built: {done.get('bootstrap:run')}")
