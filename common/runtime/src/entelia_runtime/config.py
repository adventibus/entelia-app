"""One deployment's choices and the files made from them.

Choices (``settings.json`` of a local installation, ``deployment.yaml`` on a server)::

    model:    {driver: openai-compatible | anthropic | scripted, model: …, endpoint: …, secret: <name>}
    mcp_servers: {<name>: {command: […], env: {…}} | {url: https://…, secret: <name>}}
    sandbox:  bwrap | container | process | off
    storage:  {driver: filesystem} | {driver: s3, endpoint, bucket, access_key_env, secret_key_env}
    max_file_mib: 100        # the largest file a person can add; the journal keeps some 4.5 times its size

A choice names a secret; the secret itself is kept apart (``Deployment.kept``) and reaches only
``secrets.json`` (owner only), which the Workers and the gateway read. None is in a state or the journal.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DRIVERS = ("openai-compatible", "anthropic", "scripted")
MAX_FILE_MIB = 100
SANDBOXES = ("bwrap", "container", "process", "off")
SERVER_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,19}$")
POOLS = {  # each pool its own Worker process, hosting only these packages
    "control": ["entelia/core", "entelia/session"],
    "agents": ["entelia/agent", "entelia/model", "entelia/interaction"],
    "tools": ["entelia/workspace", "entelia/sandbox", "entelia/mcp", "entelia/auth"],
}


def python_module(python: str, module: str, *args: str) -> list[str]:
    """A command for ``module`` in this deployment's Python: isolated from the person's own packages
    if this process is."""
    return [python, *(["-I"] if sys.flags.isolated else []), "-m", module, *args]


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
    size = choices.get("max_file_mib", MAX_FILE_MIB)
    if type(size) is not int or not 1 <= size <= 5 * 1024:
        raise SettingsError("max_file_mib must be a whole number from 1 to 5120")
    return choices


TOKENS = ("worker.token", "admin.token", "exposure.token")


def make_keys(keys: Path) -> None:
    """The deployment's own secrets, made once and kept: the Engine's tokens, the key of the
    gateway's assertions, the streams' key; and the system's namespace, part of the identity of every
    external call. They are the deployment's identity: back them up."""
    keys.mkdir(parents=True, exist_ok=True)
    for name in (*TOKENS, "assertion.key", "stream.key"):
        once(keys / name, lambda: secrets.token_hex(32))
    once(keys / "system.namespace", lambda: "ns-" + secrets.token_hex(16))


@dataclass
class Deployment:
    """Where a deployment keeps its files, and how its parts reach one another.

    ``home`` holds what is made from the choices. A local installation keeps everything there; on
    a server it is a process's own, and ``keys``, ``given`` (the operator's secrets, one file each)
    and ``data`` (the Workspace, the vault, the Sandboxes' copies) are mounted."""

    home: Path
    engine: str = ""  # the Engine's URL, as the Workers and the gateway reach it
    gateway: str = ""  # the gateway's URL, as the Workers reach it
    choices: dict = field(default_factory=dict)
    users: Any = "*"  # "*": whoever the identity provider signs in; or a list of principals
    oidc: dict | None = None
    python: str = sys.executable  # the interpreter of the MCP hub
    keys: Path = None  # type: ignore[assignment]
    data: Path = None  # type: ignore[assignment]
    given: Path | None = None
    aliases: Path = None  # type: ignore[assignment]  # shared by the Engine and the gateway

    def __post_init__(self) -> None:
        self.keys = self.keys or self.home / "keys"
        self.data = self.data or self.home
        self.aliases = self.aliases or self.home / "server" / "aliases"

    @property
    def ledger(self) -> Path:
        """What the tools have done to the outside world (``effects``): no restore takes it back."""
        return self.data / "effects" / "tools.sqlite"

    def namespace(self) -> str:
        return (self.keys / "system.namespace").read_text().strip()

    def prepare(self) -> None:
        """Makes the folders this process writes, and its secrets file."""
        self.home.mkdir(parents=True, exist_ok=True)
        os.chmod(self.home, 0o700)
        self.write_secrets()

    def prepare_data(self) -> None:
        """The folders of the Workers that keep files."""
        for d in ("vault", "sandboxes", "workspace/users"):
            (self.data / d).mkdir(parents=True, exist_ok=True)
        marker = self.data / "workspace" / ".entelia-resource"  # the storage's own name (entelia-workspace)
        if not marker.exists():
            write(marker, json.dumps({"resource": "users"}))

    def kept(self) -> dict[str, str]:
        """The secrets the choices name: a local person's (``my-secrets.json``), an operator's files."""
        p = self.home / "my-secrets.json"
        mine = json.loads(p.read_text()) if p.exists() else {}
        files = sorted(self.given.iterdir()) if self.given and self.given.is_dir() else []
        return {**mine, **{f.name: f.read_text().strip() for f in files if f.is_file() and not f.name.startswith(".")}}

    def keep(self, changed: dict[str, str | None]) -> None:
        values = {**self.kept(), **changed}
        write(self.home / "my-secrets.json", json.dumps({k: v for k, v in values.items() if v}), private=True)
        self.write_secrets()

    def write_secrets(self) -> None:
        own = {"stream_key": (self.keys / "stream.key").read_text().strip(),
               "mcp": "the hub has no key of its own"}  # SEL gives each MCP call a credential; the hub ignores it
        write(self.home / "secrets.json", json.dumps({**self.kept(), **own}), private=True)

    # ---- the files ------------------------------------------------------------------------------

    def shared(self) -> dict[str, Any]:
        """What the Workers and the gateway must agree on."""
        return {"assertion_key_file": str(self.keys / "assertion.key"),
                "backends": {"policy": "entelia_runtime.policy:SignedIn"}, "users": self.users,
                "effect_ledger": str(self.ledger), "system_namespace": self.namespace(),
                "health_dir": str(self.home / "health"), "vault_dir": str(self.data / "vault"), "resource_secrets_file": str(self.home / "secrets.json")}

    def write_worker(self) -> Path:
        c = check(self.choices)
        for found in ("mcp-state.json", "model-state.json"):  # what was found with the choices before these
            (self.home / found).unlink(missing_ok=True)
        cfg = {**self.shared(), "exposure_token_file": str(self.keys / "exposure.token"),
               "stream_url": self.gateway, "sandbox_root": str(self.data / "sandboxes"),
               "sandbox_drivers": {"deployment": "entelia_runtime.sandbox:selected"},
               "sandbox_runtime": c.get("sandbox", "off"),
               "max_file_bytes": c.get("max_file_mib", MAX_FILE_MIB) << 20,
               "model_drivers": {"deployment": "entelia_runtime.model:Configured"},
               "mcp_servers": {"tools": {"command": python_module(self.python, "entelia_runtime.mcp_hub",
                                                                 str(self.home / "mcp.json")),
                                         # MCP clients start a server with a bare environment
                                         "env": {k: os.environ[k] for k in ("PYTHONPATH", "SYSTEMROOT") if k in os.environ}}}}
        if m := c.get("model"):
            cfg["model_state_file"] = str(self.home / "model-state.json")
            cfg["model_binding"] = {"driver": m["driver"], "model": m["model"]}
            cfg["model_services"] = {"default": {"endpoint": m.get("endpoint"),
                                                 **({"secret": m["secret"]} if m.get("secret") else {})}}
        s = c.get("storage") or {"driver": "filesystem"}
        if s["driver"] == "s3":
            cfg["s3"] = {"users": {"root": "", **{k: v for k, v in s.items() if k != "driver"}}}
        else:
            cfg["storage"] = {"users": str(self.data / "workspace")}
        write(self.home / "mcp.json", json.dumps({"secrets_file": str(self.home / "secrets.json"),
                                                  "state_file": str(self.home / "mcp-state.json"),
                                                  "servers": c.get("mcp_servers") or {}}), private=True)
        path = self.home / "worker.json"
        write(path, json.dumps(cfg, indent=1), private=True)
        return path

    def gateway_config(self) -> dict[str, Any]:
        cfg = {**self.shared(), "engine": self.engine, "alias_dir": str(self.aliases),
               "max_concurrent_requests": 512}  # a reader of a stream holds one while it waits
        if self.oidc:
            return {**cfg, "oidc": {k: self.oidc[k] for k in ("issuer", "audience", "principal_claim", "algorithms", "leeway_s")
                                    if k in self.oidc}}
        return {**cfg, "users_file": str(self.home / "users.json")}


def engine_files(d: Path, keys: Path, aliases: Path, listen: str) -> None:
    """``server.toml`` and, for a store not made yet, the minimal initial system ``m0.json``."""
    d.mkdir(parents=True, exist_ok=True)
    aliases.mkdir(parents=True, exist_ok=True)
    quoted = {k: json.dumps(str(v)) for k, v in {
        "worker_token_file": keys / "worker.token", "admin_token_file": keys / "admin.token",
        "exposure_token_file": keys / "exposure.token", "external_token_dir": aliases}.items()}
    write(d / "server.toml", "\n".join([
        "[store]", 'path = "state.db"', "[server]", f"listen = {json.dumps(listen)}",
        *(f"{k} = {v}" for k, v in quoted.items()), "[lease]", "reaper_interval_ms = 500", ""]))


def engine_init(binary: Path, d: Path) -> None:
    """Makes the store from ``M0``, once. A store half made is never served: ``init`` is one transaction."""
    if (d / "state.db").exists():
        return
    import subprocess

    from entelia_core.bootstrap import m0
    write(d / "m0.json", json.dumps(m0()))
    made = subprocess.run([str(binary), "init", "--initial", "m0.json", "--config", "server.toml"], cwd=d,
                          capture_output=True, text=True)
    if made.returncode:
        raise RuntimeError(f"the Engine's store could not be made: {made.stderr[-1000:]}")
