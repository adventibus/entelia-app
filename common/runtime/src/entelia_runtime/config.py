"""One deployment's choices and the files made from them.

Choices (``settings.json`` of a local installation, ``deployment.yaml`` on a server)::

    model:    {driver: openai-compatible | anthropic | scripted, model: …, endpoint: …, secret: <name>}
    mcp_servers: {<name>: {command: […], env: {…}} | {url: https://…, secret: <name>}}
    sandbox:  bwrap | container | process | off
    storage:  {driver: filesystem} | {driver: s3, endpoint, bucket, access_key_env, secret_key_env}

Secrets are in ``secrets.json`` (owner only) under the names the choices use. None is written into
another file, a state or the journal.
"""

from __future__ import annotations

import json
import os
import re
import secrets
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DRIVERS = ("openai-compatible", "anthropic", "scripted")
SANDBOXES = ("bwrap", "container", "process", "off")
SERVER_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,19}$")
POOLS = {  # each pool its own Worker process, hosting only these packages
    "control": ["entelia/core", "entelia/session"],
    "agents": ["entelia/agent", "entelia/model", "entelia/interaction"],
    "tools": ["entelia/workspace", "entelia/sandbox", "entelia/mcp", "entelia/auth"],
}


class SettingsError(ValueError):
    """The choices cannot configure a system; the text says which one and why."""


def write(path: Path, text: str, private: bool = False) -> None:
    """Replaces ``path`` at once: a reader sees the old file or the new one, never a part."""
    part = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
    fd = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600 if private else 0o644)
    with os.fdopen(fd, "w") as f:
        f.write(text)
    os.replace(part, path)


def once(path: Path, make: Any) -> str:
    """The secret kept at ``path``, made the first time."""
    if not path.exists():
        write(path, make(), private=True)
    return path.read_text().strip()


def check(choices: dict) -> dict:
    """``choices`` if they are usable; ``SettingsError`` otherwise. A missing model is usable: the
    system is built, and its conversations wait until one is set."""
    if not isinstance(choices, dict):
        raise SettingsError("the settings must be an object")
    m = choices.get("model")
    if m is not None:
        if not isinstance(m, dict) or m.get("driver") not in DRIVERS:
            raise SettingsError(f"model.driver must be one of {', '.join(DRIVERS)}")
        if not isinstance(m.get("model"), str) or not m["model"].strip():
            raise SettingsError("model.model is required: the provider's name of the model")
        if m["driver"] == "openai-compatible" and not str(m.get("endpoint") or "").startswith(("http://", "https://")):
            raise SettingsError("model.endpoint is required: the address of the OpenAI-compatible API (http:// or https://)")
    servers = choices.get("mcp_servers") or {}
    if not isinstance(servers, dict):
        raise SettingsError("mcp_servers must be an object")
    for name, s in servers.items():
        if not SERVER_NAME.match(name):
            raise SettingsError(f"an MCP server's name has 1 to 20 small letters, digits or '-': {name!r}")
        command, url = (s.get("command"), s.get("url")) if isinstance(s, dict) else (None, None)
        if not ((isinstance(command, list) and command and all(isinstance(c, str) for c in command))
                or (isinstance(url, str) and url.startswith(("http://", "https://")))):
            raise SettingsError(f"mcp_servers.{name} needs a command (a list of words) or an http(s) url")
    if choices.get("sandbox", "off") not in SANDBOXES:
        raise SettingsError(f"sandbox must be one of {', '.join(SANDBOXES)}")
    return choices


@dataclass
class Deployment:
    """Where a deployment keeps its files, and how its parts reach one another."""

    home: Path
    engine: str = ""  # the Engine's URL, as the Workers and the gateway reach it
    gateway: str = ""  # the gateway's URL, as the Workers reach it
    choices: dict = field(default_factory=dict)
    users: Any = "*"  # "*": whoever the identity provider signs in; or a list of principals
    oidc: dict | None = None
    python: str = ""  # the interpreter of the MCP hub
    tokens: Path | None = None  # the Engine's token files, if not in its own folder

    @property
    def server_dir(self) -> Path:
        return self.home / "server"

    @property
    def token_dir(self) -> Path:
        return self.tokens or self.server_dir

    def prepare(self) -> None:
        """Makes the folders and the secrets that are made once."""
        for d in ("server/aliases", "logs", "vault", "sandboxes", "workspace/users"):
            (self.home / d).mkdir(parents=True, exist_ok=True)
        os.chmod(self.home, 0o700)
        once(self.home / "assertion.key", lambda: secrets.token_hex(32))
        kept = self.secrets()
        made = {name: secrets.token_hex(16) for name in ("mcp", "stream_key") if name not in kept}
        if made:
            self.keep_secrets(made)
        marker = self.home / "workspace" / ".entelia-resource"  # the storage's own name (entelia-workspace)
        if not marker.exists():
            write(marker, json.dumps({"resource": "users"}))

    def secrets(self) -> dict[str, str]:
        p = self.home / "secrets.json"
        return json.loads(p.read_text()) if p.exists() else {}

    def keep_secrets(self, changed: dict[str, str | None]) -> None:
        values = {**self.secrets(), **changed}
        write(self.home / "secrets.json", json.dumps({k: v for k, v in values.items() if v}), private=True)

    # ---- the files ------------------------------------------------------------------------------

    def shared(self) -> dict[str, Any]:
        """What the Workers and the gateway must agree on."""
        return {"assertion_key_file": str(self.home / "assertion.key"),
                "backends": {"policy": "entelia_runtime.policy:SignedIn"}, "users": self.users,
                "vault_dir": str(self.home / "vault"), "resource_secrets_file": str(self.home / "secrets.json")}

    def write_worker(self) -> Path:
        c = check(self.choices)
        cfg = {**self.shared(), "exposure_token_file": str(self.token_dir / "exposure.token"),
               "stream_url": self.gateway, "sandbox_root": str(self.home / "sandboxes"),
               "sandbox_drivers": {"deployment": "entelia_runtime.sandbox:selected"},
               "sandbox_runtime": c.get("sandbox", "off"),
               "model_drivers": {"deployment": "entelia_runtime.model:Configured"},
               "mcp_servers": {"tools": {"command": [self.python, "-m", "entelia_runtime.mcp_hub",
                                                     str(self.home / "mcp.json")],
                                         # MCP clients start a server with a bare environment
                                         "env": {k: os.environ[k] for k in ("PYTHONPATH", "SYSTEMROOT") if k in os.environ}}}}
        if m := c.get("model"):
            cfg["model_binding"] = {"driver": m["driver"], "model": m["model"]}
            cfg["model_services"] = {"default": {"endpoint": m.get("endpoint"),
                                                 **({"secret": m["secret"]} if m.get("secret") else {})}}
        s = c.get("storage") or {"driver": "filesystem"}
        if s["driver"] == "s3":
            cfg["s3"] = {"users": {"root": "", **{k: v for k, v in s.items() if k != "driver"}}}
        else:
            cfg["storage"] = {"users": str(self.home / "workspace")}
        write(self.home / "mcp.json", json.dumps({"secrets_file": str(self.home / "secrets.json"),
                                                  "state_file": str(self.home / "mcp-state.json"),
                                                  "servers": c.get("mcp_servers") or {}}), private=True)
        path = self.home / "worker.json"
        write(path, json.dumps(cfg, indent=1), private=True)
        return path

    def gateway_config(self) -> dict[str, Any]:
        cfg = {**self.shared(), "engine": self.engine, "alias_dir": str(self.server_dir / "aliases"),
               "max_concurrent_requests": 512}  # a reader of a stream holds one while it waits
        if self.oidc:
            return {**cfg, "oidc": {k: self.oidc[k] for k in ("issuer", "audience", "principal_claim", "algorithms", "leeway_s")
                                    if k in self.oidc}}
        return {**cfg, "users_file": str(self.home / "users.json")}
