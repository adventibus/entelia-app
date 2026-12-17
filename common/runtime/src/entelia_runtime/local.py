"""The supervisor of a local installation: the Engine, the Worker pools and the web host on one
machine, for one person (``me``). A part that exits is started again; the system's state is the
Engine's, so work resumes from its last commit.

The home folder: ``settings.json`` (the choices, ``config``), ``my-secrets.json``, ``local.token``,
``keys/``, ``server/`` (the Engine's store), ``effects/`` (what the tools did outside), ``workspace/users/me/`` (the person's files), ``logs/``.
"""

from __future__ import annotations

import ctypes
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable

import httpx

from . import bootstrap, config, effects
from .config import POOLS, Deployment, SettingsError, engine_files, engine_init, make_keys, once, python_module, write

PRINCIPAL = "me"
# glibc gives freed memory back to the system. Without it the Engine keeps some 700 MB after 130 MiB of
# files, with it 24 MB (measured 2026-12-17). The server's image sets the same.
MALLOC = {"MALLOC_ARENA_MAX": "2", "MALLOC_TRIM_THRESHOLD_": "131072", "MALLOC_MMAP_THRESHOLD_": "131072"}
LOG_BYTES = 10 << 20  # a log larger than this at a part's start is kept as one older file


def free_port(wanted: int = 0) -> int:
    """``wanted`` if free, else a free port below the range of outgoing connections."""
    import random
    while True:
        port = wanted or random.SystemRandom().randrange(20_000, 32_000)
        with socket.socket() as s:
            if os.name != "nt":
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)  # one just closed is free
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                wanted = 0


def _with_parent() -> None:  # pragma: no cover — runs in the child
    """Linux: the child ends with the thread that started it (the supervisor's), however that ends."""
    ctypes.CDLL(None).prctl(1, signal.SIGTERM)


class Busy(RuntimeError):
    """Another process runs this home folder."""


class Supervisor:
    def __init__(self, home: Path, server_bin: Path, definition: Path, ui: Path, python: str = sys.executable,
                 log: Callable[[str], None] = lambda s: None) -> None:
        self.home, self.server_bin, self.definition, self.ui, self.log = home, server_bin, definition, ui, log
        self.d = Deployment(home, users=[PRINCIPAL], python=python)
        self.procs: dict[str, subprocess.Popen] = {}
        self.failures: dict[str, tuple[int, float]] = {}  # part → failures in a row, not before
        self.stopping = threading.Event()
        self.built = False
        self.error: str | None = None
        self.found: str | None = None  # at the start: why the tools have no ledger (their Worker says it too: ``trouble``)
        self.http: Any = None
        self.changing = threading.Lock()
        # before a person chooses: isolated where the machine can, otherwise no commands; never `process`
        self.first_choices = {"sandbox": "bwrap" if self.sandboxes()["bwrap"] else "off"}

    # ---- settings -------------------------------------------------------------------------------

    def settings(self) -> dict:
        p = self.home / "settings.json"
        return json.loads(p.read_text()) if p.exists() else dict(self.first_choices)

    def public_settings(self) -> dict:
        """The choices without secrets: for each, only whether one is set."""
        s, kept = self.settings(), self.d.kept()
        shown = {k: v for k, v in s.items() if k not in ("model", "mcp_servers")}
        hide = lambda v: {**{k: x for k, x in v.items() if k != "secret"}, "has_key": v.get("secret") in kept}  # noqa: E731

        def found(name: str) -> Any:  # what a Worker last found of it; nothing before it was used
            p = self.home / f"{name}-state.json"
            return json.loads(p.read_text()) if p.exists() else None
        state = found("mcp") or {}
        return {**shown, "model": {**hide(s["model"]), "state": found("model")} if s.get("model") else None,
                "mcp_servers": {n: {**hide(v), "state": state.get(n)} for n, v in (s.get("mcp_servers") or {}).items()},
                "sandboxes": self.sandboxes()}

    @staticmethod
    def sandboxes() -> dict[str, bool]:
        """Which Sandbox runtimes this machine has; ``process`` is no isolation."""
        import shutil
        bwrap = shutil.which("bwrap") is not None and subprocess.run(
            ["bwrap", "--unshare-all", "--ro-bind", "/", "/", "true"], capture_output=True).returncode == 0
        return {"bwrap": bwrap, "container": shutil.which("docker") is not None, "process": os.name != "nt", "off": True}

    def change_settings(self, given: dict) -> tuple[int, dict]:
        """Replaces the parts given (``model``, ``mcp_servers``, ``sandbox``). ``key`` in a model or
        a server sets its secret; without it the one set stays; ``"key": null`` removes it."""
        with self.changing:
            s = self.settings()
            changed: dict[str, str | None] = {}

            def entry(name: str, new: Any, old: dict | None, where: str) -> dict:
                if not isinstance(new, dict):
                    raise SettingsError(f"{name} must be an object")
                out = {k: v for k, v in new.items() if k not in ("key", "has_key", "secret", "state")}
                # a key is kept only for the address it was given for: never sent to another one
                same = old is not None and all(old.get(k) == new.get(k) for k in (where, "driver", "command"))
                if new.get("key"):
                    changed[name] = str(new["key"])
                    out["secret"] = name
                elif old and old.get("secret") and "key" not in new and same:
                    out["secret"] = old["secret"]
                elif old and old.get("secret"):
                    changed[name] = None
                return out

            try:
                if "model" in given:
                    s["model"] = entry("model", given["model"], s.get("model"), "endpoint") if given["model"] else None
                    if s["model"] is None:
                        changed["model"] = None
                if "mcp_servers" in given:
                    old, new = s.get("mcp_servers") or {}, given["mcp_servers"] or {}
                    if not isinstance(new, dict):
                        raise SettingsError("mcp_servers must be an object")
                    s["mcp_servers"] = {n: entry(f"mcp-{n}", v, old.get(n), "url") for n, v in new.items()}
                    changed.update({f"mcp-{n}": None for n in old.keys() - new.keys()})
                if "sandbox" in given:
                    s["sandbox"] = given["sandbox"]
                    if not self.sandboxes().get(str(s["sandbox"])):
                        raise SettingsError(f"this machine has no sandbox runtime {s['sandbox']!r}")
                config.check(s)
            except SettingsError as e:
                return 400, {"error": "settings", "detail": str(e)}
            self.d.keep(changed)
            write(self.home / "settings.json", json.dumps(s, indent=1), private=True)
            self.d.choices = s
            self.d.write_worker()
            # started again with the new choices by the watcher; gone before the answer, so that
            # "ready" is never said of the old ones
            self._end([f"worker-{name}" for name in ("agents", "tools")])
            return 200, self.public_settings()

    def status(self) -> dict:
        if self.error:
            return {"state": "error", "error": self.error}
        if not self.built or not all(p.poll() is None for p in list(self.procs.values())):
            return {"state": "starting"}
        if trouble := self.trouble():
            return {"state": "error", "error": trouble}
        return {"state": "ready" if self.settings().get("model") else "settings"}

    def trouble(self) -> str | None:
        """Why the tools do nothing, as their Worker last said (its health report)."""
        for p in (self.home / "health").glob("tools-*.json"):
            try:
                found = json.loads(p.read_text()).get("effects")
            except (OSError, ValueError):
                continue
            if found:
                return f"The tools cannot be used. {found['detail']}"
        return None

    # ---- processes --------------------------------------------------------------------------------

    def _spawn(self, name: str, argv: list[str], cwd: Path | None = None) -> None:
        path = self.home / "logs" / f"{name}.log"
        if path.exists() and path.stat().st_size > LOG_BYTES:
            os.replace(path, path.with_suffix(".old.log"))
        with open(path, "ab") as log:
            self.procs[name] = subprocess.Popen(
                argv, cwd=cwd, env={**MALLOC, **os.environ}, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                preexec_fn=_with_parent if sys.platform == "linux" else None,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    def _start_engine(self) -> None:
        self._spawn("engine", [str(self.server_bin), "serve", "--config", "server.toml"], self.home / "server")

    def _start_worker(self, pool: str) -> None:
        for old in (self.home / "health").glob(f"{pool}-*.json"):  # of the process before this one
            old.unlink(missing_ok=True)
        self._spawn(f"worker-{pool}", python_module(
            self.d.python, "entelia_runtime", "worker", pool, self.d.engine, str(self.d.keys / "worker.token"),
            str(self.home / "worker.json")))

    def _start(self, name: str) -> None:
        self._start_engine() if name == "engine" else self._start_worker(name.removeprefix("worker-"))

    def _end(self, names: list[str], timeout_s: float = 15) -> None:
        """Ends these parts and waits until they are gone; one that does not end is killed."""
        procs = [self.procs[n] for n in names if n in self.procs]
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=timeout_s)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()

    def watch(self) -> None:
        """Starts again whatever has exited, later each time it fails again soon. Runs in the thread
        that started the parts: on Linux they end with it."""
        if self.found:
            self.log(self.found)
        started = {name: time.monotonic() for name in self.procs}
        while not self.stopping.wait(0.5):
            for name, p in list(self.procs.items()):
                if p.poll() is None:
                    continue
                n, not_before = self.failures.get(name, (0, 0.0))
                now = time.monotonic()
                if not_before == 0.0 or now - started[name] > 60:
                    n = 0 if now - started[name] > 60 else n
                    self.failures[name] = (n + 1, now + min(30.0, 0.5 * 2**n))
                    self.log(f"{name} exited ({p.returncode}); starting it again")
                    started[name] = now
                elif now >= not_before:
                    self._start(name)
                    started[name] = now
                    self.failures[name] = (n, 0.0)

    # ---- the whole ----------------------------------------------------------------------------------

    def _lock(self) -> None:
        self.home.mkdir(parents=True, exist_ok=True)
        self._held = open(self.home / "lock", "a+")
        try:
            if os.name == "nt":
                import msvcrt
                self._held.seek(0)
                msvcrt.locking(self._held.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self._held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Busy(f"another process runs {self.home}") from None

    def start(self, port: int = 0) -> str:
        """Starts everything; returns the app's address, with the person's token in its fragment, as
        soon as the host answers. The system may still be starting (``/local/status``). Call it from
        the thread that then runs ``watch``."""
        from entelia_session.gateway import Gateway

        from .web import Local, serve
        self._lock()
        (self.home / "logs").mkdir(exist_ok=True)
        make_keys(self.d.keys)
        self.d.prepare()
        self.d.prepare_data()
        (self.home / "workspace" / "users" / PRINCIPAL).mkdir(exist_ok=True)
        token = once(self.home / "local.token", lambda: secrets.token_urlsafe(32))
        write(self.home / "users.json", json.dumps({token: PRINCIPAL}), private=True)
        # the same address every time, when it is free: the UI's own storage belongs to it
        kept = self.home / "port"
        web_port = free_port(port or (int(kept.read_text()) if kept.exists() else 0))
        write(kept, str(web_port))
        engine_port = free_port()
        self.d.engine, self.d.gateway = f"http://127.0.0.1:{engine_port}", f"http://127.0.0.1:{web_port}"
        self.d.choices = self.settings()
        self.d.write_worker()
        engine_files(self.home / "server", self.d.keys, self.d.aliases, f"127.0.0.1:{engine_port}")
        engine_init(self.server_bin, self.home / "server")
        self._start_engine()
        gateway = Gateway(self.d.gateway_config())
        gateway.alias_token("sessions")
        admin = gateway.alias_token("admin")
        self.http = serve(gateway, self.ui, {"auth": {"kind": "token"}, "settings": True}, "127.0.0.1", web_port,
                          Local(token, self.status, self.public_settings, self.change_settings))
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self._wait_engine()
        self.found = effects.ensure(self.d.ledger, self.d.namespace(), self.d.engine, (self.d.keys / "admin.token").read_text().strip())
        for pool in POOLS:
            self._start_worker(pool)
        threading.Thread(target=self._build, args=(admin,), daemon=True).start()
        return f"{self.d.gateway}/#token={token}"

    def _wait_engine(self) -> None:
        deadline = time.monotonic() + 60
        while True:
            p = self.procs["engine"]
            if p.poll() is not None:
                log = (self.home / "logs" / "engine.log").read_text(errors="replace")
                raise RuntimeError(f"the Engine exited ({p.returncode}): {log[-1000:]}")
            try:
                httpx.get(self.d.engine + "/", timeout=1)  # any answer
                return
            except httpx.TransportError:
                pass
            if time.monotonic() > deadline:
                raise TimeoutError("the Engine did not start")
            time.sleep(0.1)

    def _build(self, admin: str) -> None:
        driver = (self.d.choices.get("storage") or {}).get("driver", "filesystem")
        try:
            bootstrap.build(self.d.engine, admin, self.definition, driver, self.d.namespace())
            self.built = True
        except Exception as e:  # noqa: BLE001 — shown to the person
            self.error = f"{type(e).__name__}: {e}"
            self.log(self.error)

    def stop(self) -> None:
        self.stopping.set()
        if self.http is not None:
            self.http.shutdown()
            self.http.server_close()
        self._end([n for n in self.procs if n != "engine"])
        self._end(["engine"])
