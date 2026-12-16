"""``python -m entelia_runtime.mcp_hub <mcp.json>``: the system's one MCP server, ``tools``: it
passes each call to the server the person or the operator configured, over SEL's own MCP clients.
A tool is named ``<server>_<tool>``. Adding a server changes ``mcp.json``, not the system's state.

A server that cannot be listed is left out of the list, and what was found of each server is kept in
``state_file`` for the settings screen. A call whose outcome
is unknown is not answered: the hub ends, so that its caller sees the same (``Uncertain``: the call
may have taken effect) and nothing repeats it."""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from entelia_mcp.backend import Uncertain
from entelia_mcp.client import PROTOCOL, StdioClient
from entelia_mcp.http import HttpClient

from .config import write

TOOL = re.compile(r"^[A-Za-z0-9_-]{1,59}$")  # with "mcp__" before it, a Model's limit of 64


class Hub:
    def __init__(self, path: Path) -> None:
        cfg = json.loads(path.read_text())
        self.servers: dict[str, dict] = cfg["servers"]
        kept = json.loads(Path(cfg["secrets_file"]).read_text())
        self.secrets = {n: kept.get(s.get("secret", "")) for n, s in self.servers.items()}
        self.cfg = {"mcp_servers": self.servers}
        self.state_file = Path(cfg["state_file"])

    def ask(self, name: str, method: str, params: dict) -> dict:
        s = self.servers[name]
        client = HttpClient(self.cfg, s) if "url" in s else StdioClient(self.cfg)
        return client.session(name, [{"method": method, "params": params}], self.secrets[name])[0]

    def tools(self) -> list[dict]:
        out: list[dict] = []
        state: dict[str, dict] = {}
        for name in sorted(self.servers):
            try:
                answer = self.ask(name, "tools/list", {})
                if "error" in answer:
                    state[name] = {"error": str(answer["error"].get("message"))[:300]}
                    continue
                found = [{**t, "name": f"{name}_{t['name']}"} for t in answer["result"]["tools"]]
            except (Uncertain, OSError, KeyError, TypeError) as e:
                state[name] = {"error": f"{type(e).__name__}: {e}"[:300]}
                continue
            usable = [t for t in found if TOOL.match(t["name"])]
            out += usable
            # a name a Model cannot call (too long, other characters) is not offered, and said so
            state[name] = {"tools": len(usable), "left_out": [t["name"] for t in found if t not in usable]}
        write(self.state_file, json.dumps(state))
        return out

    def call(self, params: dict) -> dict:
        name, _, tool = str(params.get("name")).partition("_")  # a server's name has no "_"
        if name not in self.servers:
            return {"error": {"code": -32602, "message": f"no tool {params.get('name')!r}"}}
        answer = self.ask(name, "tools/call", {**params, "name": tool})
        return {k: answer[k] for k in ("result", "error") if k in answer}

    def answer(self, m: dict) -> dict:
        match m.get("method"):
            case "initialize":
                return {"result": {"protocolVersion": PROTOCOL, "capabilities": {"tools": {}},
                                   "serverInfo": {"name": "entelia-mcp-hub", "version": "0"}}}
            case "ping":
                return {"result": {}}
            case "tools/list":
                return {"result": {"tools": self.tools()}}
            case "tools/call":
                return self.call(m.get("params") or {})
        return {"error": {"code": -32601, "message": "no such method"}}


def main() -> None:
    hub = Hub(Path(sys.argv[1]))
    for line in sys.stdin:
        try:
            m: Any = json.loads(line)
        except ValueError:
            continue
        if not isinstance(m, dict) or "id" not in m:
            continue
        try:
            out = hub.answer(m)
        except OSError as e:  # the server could not be started: nothing was sent
            out = {"error": {"code": -32000, "message": f"the server did not start: {type(e).__name__}"}}
        except Uncertain:
            os._exit(1)
        print(json.dumps({"jsonrpc": "2.0", "id": m["id"], **out}), flush=True)


if __name__ == "__main__":
    main()
