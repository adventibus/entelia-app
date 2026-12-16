"""Who may use the system (the Workers' and the gateway's ``policy`` backend; SEL ``authz``): whoever
the deployment's identity provider signs in, or only the principals it lists (``users``). Each may do
everything the app offers with their own sessions; what a session reaches is bounded by its own
Workspace scope. ``policy`` in the configuration adds grants (administration, tenants)."""

from __future__ import annotations

import re
from typing import Any

from entelia_std.authz import LocalPolicy

# a principal names a folder of the Workspace: one path segment, never "." or ".."
PRINCIPAL = re.compile(r"^(?!\.{1,2}$)[A-Za-z0-9._@+-]{1,128}$")
SERVICES = ("model", "workspace", "sandbox", "mcp", "auth", "ui", "agents")
REQUESTS = ("task", "open", "message", "stop", "close", "refresh", "end", "respond", "resolve", "file", "reserve",
            "release", "lane_close")
ACTIONS = frozenset({"createSession", "credential:mcp", *(f"use:{s}" for s in SERVICES), *(f"session:{r}" for r in REQUESTS)})


class SignedIn:
    def __init__(self, cfg: dict[str, Any]) -> None:
        self.users = cfg.get("users", [])
        self.more = LocalPolicy(cfg)

    def allow(self, principal: str, action: str) -> bool:
        if not isinstance(principal, str) or not PRINCIPAL.match(principal):
            return False
        if action in ACTIONS and (self.users == "*" or principal in self.users):
            return True
        return self.more.allow(principal, action)
