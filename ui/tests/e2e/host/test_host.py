"""Not a test: the real system for the UI's end-to-end tests, kept up until it is told to stop. It is
the deployment of entelia-sel's own tests (``tests/deployment.py``: Engine, Worker pools, gateway)
behind the test host. Started by ``host.ts``; see ``ui/README.md``.

Three origins on one system: a server with a token, an installation with ``/local`` (whose settings
are a stand-in: no real Workers restart), and a server with OpenID Connect."""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path

import pytest
from deployment import PLAN, POLICY, USERS, Deployment, deployment  # noqa: F401
from entelia_session.gateway import Gateway
from issuer import CLIENT, Issuer
from web import Web

HERE = Path(__file__).resolve().parent
PATHS = os.pathsep.join([str(HERE), *[p for p in os.environ.get("PYTHONPATH", "").split(os.pathsep) if p]])
_env = Deployment.worker_env
Deployment.worker_env = lambda self, pool: {**_env(self, pool), "PYTHONPATH": f"{_env(self, pool)['PYTHONPATH']}:{PATHS}"}  # type: ignore
Deployment.contract_violations = lambda self: []  # type: ignore  # SEL's suite checks the contracts


def definition(doc: dict) -> None:
    sessions = next(v for v in doc["services"].values() if v["type"] == "std.sessions")
    sessions["init"]["target"]["init"]["approve"] = ["workspace__write", "workspace__delete"]


class Local:
    """What ``/local`` answers (mvp.md §2), in memory."""

    def __init__(self) -> None:
        self.state = {"state": "ready"}
        self.settings: dict = {}

    def __call__(self, method: str, path: str, body: dict | None, bearer: str | None) -> tuple[int, dict]:
        if bearer not in USERS:
            return 401, {"error": "unauthorized"}
        if path == "/local/status":
            return 200, self.state
        if path != "/local/settings":
            return 404, {"error": "not_found"}
        if method == "PUT":
            assert body is not None
            model = dict(body.get("model") or {})
            if model.get("model") == "refuse-me":
                return 400, {"error": "The endpoint does not serve this model."}
            key = model.pop("api_key", None)
            had = self.settings.get("model", {}).get("has_key", False)
            self.settings = {**self.settings, **body, "model": {**model, "has_key": had if key is None else bool(key)}}
            self.state = {"state": "starting"}
            threading.Timer(2.0, lambda: setattr(self, "state", {"state": "ready"})).start()
        return 200, self.settings


@pytest.mark.scale  # no oracle and no recorder: the screens are tested here, not the Engine
@pytest.mark.mcp("oauth")
@pytest.mark.definition(definition, {"model": "ui"})
@pytest.mark.worker_config({"model_scripts": ["ui_models"], "model_drivers": {"scripted": "ui_models:SlowModel"}})
def test_host(deployment, tmp_path: Path):  # noqa: F811
    d = deployment
    dist, ready, stop = Path(os.environ["UI_DIST"]), Path(os.environ["UI_HOST_READY"]), Path(os.environ["UI_HOST_STOP"])
    base = int(os.environ.get("UI_HOST_PORT", "20710"))
    skill = d.dir / "ws" / "users" / "alice" / ".entelia" / "skills" / "minutes"
    skill.mkdir(parents=True)
    (skill / "SKILL.md").write_text("---\nname: minutes\ndescription: Write the minutes of a meeting from notes.\n---\n\n# Minutes\n\nList decisions first, then actions with an owner each.\n")
    local, issuer = Local(), Issuer(base + 3, f"http://127.0.0.1:{base + 2}/")
    cfg = {k: v for k, v in d.gateway.cfg.items() if k != "users_file"}
    gateway = {"url": d.gateway_url}
    oidc = Gateway({**cfg, "oidc": {"issuer": issuer.url, "audience": CLIENT, "principal_claim": "preferred_username"}})
    oidc_http = oidc.server()
    threading.Thread(target=oidc_http.serve_forever, daemon=True).start()
    pools = {"n": 1}

    def control(what: str, body: dict) -> object:
        """What an operator, or an accident, does to the system."""
        if what == "kill":
            for name in [n for n in d.workers if n.startswith(body["pool"])]:
                d.kill_worker(name)
        elif what == "start":
            pools["n"] += 1
            d.start_worker(f"{body['pool']}-{pools['n']}", body["pool"])
        elif what == "hold":  # the model (or a sandbox command) waits after it started
            f = d.dir / {"model": "model-hold", "sandbox": "hold"}[body["what"]]
            f.touch() if body["on"] else f.unlink(missing_ok=True)
        elif what == "engine":
            d.server.start() if body["up"] else d.server.stop()
        elif what == "journal":
            return {"journal_length": d.server.admin().snapshot()["journal_length"]}
        elif what == "restore":
            d.server.admin().restore(body["prefix"])
        elif what == "connection":
            web.down = not body["up"]
        elif what == "local":
            local.state, local.settings = body["state"], body.get("settings", local.settings)
        elif what == "issuer":
            for k, v in body.items():
                setattr(issuer, k, v)
            return {"log": issuer.log}
        elif what == "reads":
            p = d.dir / "ws" / body["path"].lstrip("/")
            return {"text": p.read_text() if p.exists() else None}
        else:
            raise ValueError(what)
        return {}

    web = Web(dist, base, lambda: gateway["url"], {"auth": {"kind": "token"}}, control=control)
    webs = [web, Web(dist, base + 1, lambda: gateway["url"], {"auth": {"kind": "token"}, "settings": True}, local=local),
            Web(dist, base + 2, lambda: f"http://127.0.0.1:{oidc_http.server_address[1]}",
                {"auth": {"kind": "oidc", "issuer": issuer.url, "client_id": CLIENT, "scope": "openid profile"}}, connect=(issuer.url,))]
    ready.write_text(json.dumps({"server": webs[0].url, "local": webs[1].url, "oidc": webs[2].url, "issuer": issuer.url, "dir": str(d.dir)}))
    parent = int(os.environ.get("UI_HOST_PARENT", "0"))
    while not stop.exists() and (not parent or Path(f"/proc/{parent}").exists()):
        time.sleep(0.3)
    d.dir.joinpath("model-hold").unlink(missing_ok=True)
    for w in webs:
        w.stop()
    oidc_http.shutdown()
