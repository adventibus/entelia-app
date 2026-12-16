"""The parts of a server deployment, each a container of one image (``server/``). All read the
operator's ``deployment.yaml``: the choices of ``config``, and

    engine: http://engine:8700          # the Engine, as the Workers and the gateway reach it
    gateway: http://web:8080            # the web host, as the Workers reach it
    oidc: {issuer: https://…, client_id: …, audience: …, principal_claim: sub, scope: openid}
    users: "*"                          # or a list of principals

``principal_claim`` names a person's folder: it must never be given to another person. ``sub`` is.

Mounted (the paths are the image's, changed by the environment variables in ``PATHS``): the
configuration, ``keys`` (made by ``entelia-runtime keys`` or the chart), ``secrets`` (the operator's,
one file each), ``engine`` (the Engine's store and aliases; the Engine and the web host only) and
``data`` (the Workspace and the Sandboxes' copies; the ``tools`` Workers only).
"""

from __future__ import annotations

import logging
import os
import signal
import threading
import time
from pathlib import Path

import yaml

from . import bootstrap, effects
from .config import POOLS, Deployment, SettingsError, check, engine_files, engine_init, make_keys

PATHS = {"ENTELIA_CONFIG": "/etc/entelia/deployment.yaml", "ENTELIA_KEYS": "/var/lib/entelia/keys",
         "ENTELIA_SECRETS": "/etc/entelia/secrets", "ENTELIA_ENGINE_DIR": "/var/lib/entelia/engine",
         "ENTELIA_DATA": "/var/lib/entelia/data", "ENTELIA_RUN": "/run/entelia",
         "ENTELIA_SERVER_BIN": "/opt/entelia/bin/entelia-server", "ENTELIA_UI": "/opt/entelia/ui",
         "ENTELIA_DEFINITION": "/opt/entelia/definitions/standard-agent-system.yaml"}
log = logging.getLogger("entelia_runtime")


def path(name: str) -> Path:
    return Path(os.environ.get(name) or PATHS[name])


def deployment() -> tuple[Deployment, dict]:
    c = yaml.safe_load(path("ENTELIA_CONFIG").read_text()) or {}
    check(c)
    oidc = c.get("oidc")
    if not isinstance(oidc, dict) or not oidc.get("issuer") or not oidc.get("client_id"):
        raise SettingsError("deployment.yaml needs oidc.issuer and oidc.client_id")
    for name in ("engine", "gateway"):
        if not str(c.get(name) or "").startswith(("http://", "https://")):
            raise SettingsError(f"deployment.yaml needs {name}: its URL inside the deployment")
    users = c.get("users", "*")
    if users != "*" and not (isinstance(users, list) and all(isinstance(u, str) for u in users)):
        raise SettingsError('users is "*" or a list of principals')
    d = Deployment(path("ENTELIA_RUN"), engine=c["engine"], gateway=c["gateway"], choices=c, users=users,
                   oidc={"principal_claim": "sub", **oidc, "audience": oidc.get("audience") or oidc["client_id"]},
                   keys=path("ENTELIA_KEYS"), data=path("ENTELIA_DATA"), given=path("ENTELIA_SECRETS"),
                   aliases=path("ENTELIA_ENGINE_DIR") / "aliases")
    return d, c


def _logging() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # a line for every poll


def keys() -> int:
    make_keys(path("ENTELIA_KEYS"))
    return 0


def engine() -> int:
    """The Engine: its store made the first time, then the server in this process's place."""
    d, binary = path("ENTELIA_ENGINE_DIR"), path("ENTELIA_SERVER_BIN")
    engine_files(d, path("ENTELIA_KEYS"), d / "aliases", os.environ.get("ENTELIA_LISTEN", "0.0.0.0:8700"))
    engine_init(binary, d)
    os.chdir(d)
    os.execv(binary, [str(binary), "serve", "--config", "server.toml"])


def web() -> int:
    """The UI and the User API. It also builds the standard system, once; ``/readyz`` says when."""
    from entelia_session.gateway import Gateway

    from .web import serve
    _logging()
    d, c = deployment()
    d.prepare()
    gateway = Gateway(d.gateway_config())
    gateway.alias_token("sessions")
    admin = gateway.alias_token("admin")
    built, stopping = threading.Event(), threading.Event()
    http = serve(gateway, path("ENTELIA_UI"), {"auth": {
        "kind": "oidc", "issuer": d.oidc["issuer"], "client_id": d.oidc["client_id"],
        "scope": d.oidc.get("scope", "openid profile")}},
        "0.0.0.0", int(os.environ.get("ENTELIA_PORT", "8080")), ready=built.is_set)

    def build() -> None:
        while not stopping.is_set():
            try:
                bootstrap.build(d.engine, admin, path("ENTELIA_DEFINITION"), (c.get("storage") or {}).get("driver", "filesystem"),
                                d.namespace())
                built.set()
                return log.info("the system is built")
            except Exception as e:  # noqa: BLE001 — another part may not be up yet
                log.warning("the system is not built yet: %s: %s", type(e).__name__, e)
                stopping.wait(5)

    threading.Thread(target=build, daemon=True).start()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: threading.Thread(target=http.shutdown).start())
    log.info("serving on port %s", http.server_address[1])
    http.serve_forever()
    stopping.set()
    return 0


def serve_worker(pool: str) -> int:
    d, _ = deployment()
    d.prepare()
    if pool == "tools":
        d.prepare_data()
        effects.ensure_when_up(d.ledger, d.namespace(), d.engine, d.keys / "admin.token")
    return run_worker(pool, d.engine, d.keys / "worker.token", d.write_worker())


def run_worker(pool: str, engine_url: str, token: Path, config: Path) -> int:
    """One Worker pool (``config.POOLS``); it waits for its token, and stops on SIGTERM."""
    from entelia import worker_cli
    _logging()
    while not token.exists():
        time.sleep(0.5)
    worker_cli.main(["--packages", ",".join(POOLS[pool]), engine_url, str(token), str(config),
                     f"{pool}-{os.urandom(4).hex()}"])
    return 0
