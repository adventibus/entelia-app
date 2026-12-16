"""The local runtime of the desktop app: one machine, one person (docs/plans/desktop-production.md
§2). It runs the released components and configures them; it adds no SEL logic:

- ``entelia-server`` (the Engine) on a SQLite store in the app's home, created once from the
  minimal ``M0 = {Admin User, Root}``;
- the SEL Worker pools (``entelia.worker_cli --packages``), restarted when they exit;
- the SEL gateway (User API), in process, with the local identity: one principal, ``me``, whose
  bearer token is created on the first run;
- on the first run, the standard system built by the configurator from the standard definition,
  by ordinary execution (the Admin User's bootstrap calls). The model service is the one the person
  configured (``settings.json``); its secret goes to ``secrets.json``, never into a state.

Home layout: ``settings.json`` (the person's choices), ``secrets.json``, ``local.token``,
``assertion.key``, ``users.json``, ``worker.json``, ``server/`` (the Engine's store, tokens,
aliases), ``workspace/users/me/`` (the Workspace), ``logs/``, ``bootstrapped`` (a marker).
"""

from __future__ import annotations

import base64
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable

import httpx
import yaml

PRINCIPAL = "me"
POOLS = {  # each pool its own Worker process, hosting only these packages
    "control": ["entelia/core", "entelia/session"],
    "agents": ["entelia/agent", "entelia/model", "entelia/interaction"],
    "tools": ["entelia/workspace", "entelia/sandbox", "entelia/mcp", "entelia/auth"],
}
ACTIONS = ["createSession", "use:model", "use:workspace", "use:sandbox", "use:mcp", "use:auth", "use:ui",
           "session:task", "session:respond", "session:delegate"]
DRIVERS = ("anthropic", "openai-compatible", "scripted")


class SettingsError(ValueError):
    """The person's settings cannot configure the system."""


def model_settings(settings: dict) -> dict:
    """``settings["model"]``, checked: ``{driver, model, endpoint?, api_key?}``."""
    m = settings.get("model")
    if not isinstance(m, dict) or m.get("driver") not in DRIVERS:
        raise SettingsError(f"model.driver must be one of {', '.join(DRIVERS)}")
    if not isinstance(m.get("model"), str) or not m["model"]:
        raise SettingsError("model.model is required (the provider's model name)")
    if m["driver"] == "openai-compatible" and not str(m.get("endpoint", "")).startswith(("http://", "https://")):
        raise SettingsError("an OpenAI-compatible model needs model.endpoint (http:// or https://)")
    if m["driver"] == "anthropic" and not m.get("api_key"):
        raise SettingsError("an Anthropic model needs model.api_key")
    return m


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def until(f: Callable[[], Any], timeout: float, what: str, alive: Callable[[], None] = lambda: None) -> Any:
    deadline = time.monotonic() + timeout
    while True:
        v = f()
        if v:
            return v
        alive()
        if time.monotonic() > deadline:
            raise TimeoutError(f"timed out: {what}")
        time.sleep(0.1)


class Runtime:
    def __init__(self, home: Path, server_bin: Path, definition: Path, python: str = sys.executable,
                 log: Callable[[str], None] = lambda s: None) -> None:
        self.home, self.server_bin, self.definition, self.python = home, server_bin, definition, python
        self.server_dir = home / "server"
        self.logs = home / "logs"
        self.log = log
        self.server: subprocess.Popen | None = None
        self.workers: dict[str, subprocess.Popen] = {}
        self.gateway: Any = None
        self.http: Any = None
        self.port = 0
        self.stopping = threading.Event()

    # ---- files -------------------------------------------------------------------------------

    def settings(self) -> dict:
        p = self.home / "settings.json"
        return json.loads(p.read_text()) if p.exists() else {}

    def token(self) -> str:
        return (self.home / "local.token").read_text().strip()

    def _secret_file(self, path: Path, value: str) -> None:
        path.write_text(value)
        os.chmod(path, 0o600)

    def prepare(self) -> None:
        """Writes what the components need; secrets are created once and kept."""
        m = model_settings(self.settings())
        for d in (self.home, self.server_dir, self.server_dir / "aliases", self.logs, self.home / "workspace" / "users" / PRINCIPAL,
                  self.home / "vault"):
            d.mkdir(parents=True, exist_ok=True)
        if not (self.home / "local.token").exists():
            self._secret_file(self.home / "local.token", secrets.token_urlsafe(32))
        if not (self.home / "assertion.key").exists():
            self._secret_file(self.home / "assertion.key", secrets.token_hex(32))
        self._secret_file(self.home / "users.json", json.dumps({self.token(): PRINCIPAL}))
        self._secret_file(self.home / "secrets.json", json.dumps({"model": m["api_key"]} if m.get("api_key") else {}))
        service: dict = {"endpoint": m.get("endpoint")}
        if m.get("api_key"):
            service["secret"] = "model"
        mcp = {name: {"command": list(s["command"]), "env": dict(s.get("env") or {})}
               for name, s in (self.settings().get("mcp_servers") or {}).items()}
        cfg = {
            "assertion_key_file": str(self.home / "assertion.key"),
            "policy": self.policy(),
            "vault_dir": str(self.home / "vault"),
            "resource_secrets_file": str(self.home / "secrets.json"),
            "exposure_token_file": str(self.server_dir / "exposure.token"),
            "storage": {"users": str(self.home / "workspace")},
            "mcp_servers": mcp,
            "model_services": {"default": service},
            "backends": {"sandbox": "entelia_sandbox.runtimes:BwrapRuntime" if shutil.which("bwrap")
                         else "entelia_sandbox.runtimes:LocalRuntime"},
        }
        (self.home / "worker.json").write_text(json.dumps(cfg, indent=1))

    @staticmethod
    def policy() -> dict:
        return {"allow": {PRINCIPAL: ACTIONS}}

    # ---- the Engine ----------------------------------------------------------------------------

    def _server_toml(self) -> None:
        self.port = free_port()
        lines = ["[store]", 'backend = "sqlite"', 'path = "./state.db"', "[server]",
                 f'listen = "127.0.0.1:{self.port}"', 'exposure_token_file = "exposure.token"',
                 "[lease]", "reaper_interval_ms = 500"]
        (self.server_dir / "server.toml").write_text("\n".join(lines) + "\n")

    @property
    def engine(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def start_server(self) -> None:
        self._server_toml()
        if not (self.server_dir / "state.db").exists():
            from entelia_core.bootstrap import m0
            (self.server_dir / "m0.json").write_text(json.dumps(m0()))
            subprocess.run([str(self.server_bin), "init", "--initial", "m0.json", "--config", "server.toml"],
                           cwd=self.server_dir, check=True, capture_output=True)
        log = open(self.logs / "server.log", "ab")
        self.server = subprocess.Popen([str(self.server_bin), "serve", "--config", "server.toml"],
                                       cwd=self.server_dir, stdout=log, stderr=log)

        def ready() -> bool:
            try:
                tok = (self.server_dir / "admin.token").read_text().strip()
                return httpx.get(f"{self.engine}/v1/admin/snapshot", headers={"Authorization": f"Bearer {tok}"},
                                 timeout=1).status_code == 200
            except (httpx.TransportError, FileNotFoundError):
                return False

        until(ready, 30, "the Engine to start", self._server_alive)

    def _server_alive(self) -> None:
        if self.server is not None and self.server.poll() is not None:
            raise RuntimeError(f"the Engine exited: {(self.logs / 'server.log').read_text()[-2000:]}")

    # ---- Workers and gateway --------------------------------------------------------------------

    def start_worker(self, pool: str) -> None:
        log = open(self.logs / f"worker-{pool}.log", "ab")
        self.workers[pool] = subprocess.Popen(
            [self.python, "-m", "entelia.worker_cli", "--packages", ",".join(POOLS[pool]), self.engine,
             str(self.server_dir / "worker.token"), str(self.home / "worker.json"), f"{pool}-{os.getpid()}"],
            stdout=log, stderr=log)

    def watch_workers(self) -> None:
        """Restarts a Worker pool that exits (its executors resume from their last commit)."""
        while not self.stopping.wait(1.0):
            for pool, p in list(self.workers.items()):
                if p.poll() is not None and not self.stopping.is_set():
                    self.log(f"worker {pool} exited ({p.returncode}); restarting")
                    self.start_worker(pool)

    def start_gateway(self, port: int = 0) -> str:
        from entelia_session.gateway import Gateway
        self.gateway = Gateway({"engine": self.engine, "alias_dir": str(self.server_dir / "aliases"),
                                "policy": self.policy(), "assertion_key_file": str(self.home / "assertion.key"),
                                "users_file": str(self.home / "users.json")})
        self.gateway.alias_token("sessions")
        self.http = self.gateway.server(port=port)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        return f"http://127.0.0.1:{self.http.server_address[1]}"

    # ---- bootstrap --------------------------------------------------------------------------------

    def definition_plan(self) -> list[dict]:
        """The standard definition with the person's model: the Model executor targets the
        configured service (deployment configuration; the definition is SEL's)."""
        from entelia_core.definitions import load
        m = model_settings(self.settings())
        doc = yaml.safe_load(self.definition.read_text())
        doc["services"]["model"]["init"] = {"model": "${model}", "target": {"driver": m["driver"], "service": "default"}}
        tmp = self.home / "definition.yaml"
        tmp.write_text(yaml.safe_dump(doc))
        return load(tmp, {"model": m["model"]})

    def bootstrap(self) -> None:
        """Once: the Admin User starts the configurator on the definition, stage by stage."""
        if (self.home / "bootstrapped").exists():
            return
        from entelia_core.bootstrap import bootstrap
        from entelia_std.protocol import state_of
        admin = {"Authorization": f"Bearer {self.gateway.alias_token('admin')}"}

        def results() -> dict:
            r = httpx.get(f"{self.engine}/v1/external/admin/data", headers=admin, timeout=5)
            return state_of(r.json()["data"])[1]["results"] if r.status_code == 200 else {}

        got: dict = {}
        for stage in bootstrap(self.definition_plan()):
            done = results()
            for c in stage:
                if c["key"] in done:  # a bootstrap interrupted earlier: this call was made
                    continue
                raw = base64.b64encode(json.dumps(c).encode()).decode()
                httpx.post(f"{self.engine}/v1/external/admin/inputs", json={"input": raw},
                           headers=admin, timeout=5).raise_for_status()
            got = until(lambda: (r := results()) and all(c["key"] in r for c in stage) and r, 180,
                        "the standard system to be configured", self._server_alive)
            failed = [c["key"] for c in stage if "ok" not in got[c["key"]]]
            if failed:
                raise RuntimeError(f"bootstrap step refused: {[got[k] for k in failed]}")
        if got.get("bootstrap:run", {}).get("ok", {}).get("phase") != "done":
            raise RuntimeError(f"the configuration did not finish: {got.get('bootstrap:run')}")
        (self.home / "bootstrapped").write_text(time.strftime("%Y-%m-%dT%H:%M:%S"))

    # ---- the whole ----------------------------------------------------------------------------------

    def start(self, gateway_port: int = 0) -> str:
        self.prepare()
        self.start_server()
        for pool in POOLS:
            self.start_worker(pool)
        threading.Thread(target=self.watch_workers, daemon=True).start()
        url = self.start_gateway(gateway_port)
        self.bootstrap()
        return url

    def stop(self) -> None:
        self.stopping.set()
        if self.http is not None:
            self.http.shutdown()
        for p in [*self.workers.values(), *([self.server] if self.server else [])]:
            if p.poll() is None:
                p.terminate()
        for p in [*self.workers.values(), *([self.server] if self.server else [])]:
            try:
                p.wait(timeout=20)
            except subprocess.TimeoutExpired:
                p.kill()
