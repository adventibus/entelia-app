"""The server deployment as an operator runs it: the image (``ENTELIA_IMAGE``), ``server/compose`` and
a real identity provider (Keycloak). Two people; a killed part; a restart; a backup and its restore."""

from __future__ import annotations

import json
import os
import secrets
import shutil
import subprocess
import time
from pathlib import Path

import httpx
import pytest
import yaml
from model_server import Model
from person import Person, until

HERE = Path(__file__).resolve().parent
COMPOSE = HERE.parent.parent / "server" / "compose"
IMAGE = os.environ.get("ENTELIA_IMAGE")
KEYCLOAK = "quay.io/keycloak/keycloak:26.4"
IDP_PORT, APP_PORT = 18080, 18081
ISSUER = f"http://idp.test:{IDP_PORT}/realms/entelia"
pytestmark = pytest.mark.skipif(not IMAGE, reason="ENTELIA_IMAGE is not set")


def docker(*args: str, check: bool = True, **kw) -> str:
    done = subprocess.run(["docker", *args], capture_output=True, text=True, **kw)
    assert not check or done.returncode == 0, done.stderr[-3000:]
    return done.stdout


def token(user: str, client: str = "entelia") -> str:
    r = httpx.post(f"http://127.0.0.1:{IDP_PORT}/realms/entelia/protocol/openid-connect/token", headers={"Host": f"idp.test:{IDP_PORT}"},
                   data={"grant_type": "password", "client_id": client, "username": user, "password": f"{user}-pw", "scope": "openid"})
    return r.json()["id_token"]


class Server:
    def __init__(self, d: Path) -> None:
        self.d, self.name = d, f"entelia-test-{secrets.token_hex(3)}"
        self.url = f"http://127.0.0.1:{APP_PORT}"

    def compose(self, *args: str, check: bool = True) -> str:
        return docker("compose", "-p", self.name, "-f", "compose.yaml", "-f", "test.yaml", *args, check=check, cwd=self.d,
                      env={**os.environ, "ENTELIA_BIND": f"127.0.0.1:{APP_PORT}"})

    def ready(self) -> None:
        def ok() -> bool:
            return httpx.get(self.url + "/readyz").status_code == 200
        try:
            until(ok, "the system built", 180)
        except AssertionError:
            raise AssertionError(self.compose("logs", "--tail", "40")) from None

    def sub(self, user: str) -> str:
        import base64
        body = token(user).split(".")[1]
        return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))["sub"]


@pytest.fixture(scope="module")
def model() -> Model:
    return Model(host="0.0.0.0")


@pytest.fixture(scope="module")
def server(tmp_path_factory, model):
    d = tmp_path_factory.mktemp("server")
    shutil.copy(COMPOSE / "compose.yaml", d)
    (d / "secrets").mkdir()
    (d / "secrets" / "model").write_text("key-of-model\n")
    (d / "deployment.yaml").write_text(yaml.safe_dump({
        "engine": "http://engine:8700", "gateway": "http://web:8080", "oidc": {"issuer": ISSUER, "client_id": "entelia"},
        "model": {"driver": "openai-compatible", "model": "m1", "secret": "model",
                  "endpoint": f"http://idp.test:{model.http.server_address[1]}/v1"},
        "sandbox": "bwrap"}))
    hosts = {"extra_hosts": ["idp.test:host-gateway"]}
    (d / "test.yaml").write_text(yaml.safe_dump({"services": {"web": hosts, "agents": hosts}}))
    s = Server(d)
    docker("run", "-d", "--name", f"{s.name}-idp", "-p", f"{IDP_PORT}:8080", "-e", f"KC_HOSTNAME=http://idp.test:{IDP_PORT}",
           "-v", f"{HERE / 'realm.json'}:/opt/keycloak/data/import/realm.json:ro", KEYCLOAK, "start-dev", "--import-realm")
    try:
        until(lambda: httpx.get(f"http://127.0.0.1:{IDP_PORT}/realms/entelia").status_code == 200, "Keycloak", 180)
        s.compose("up", "-d")
        s.ready()
        yield s
    finally:
        (Path(os.environ.get("TMPDIR", d)) / "compose.log").write_text(s.compose("logs", check=False))
        s.compose("down", "-v", "--timeout", "20", check=False)
        docker("rm", "-f", f"{s.name}-idp", check=False)


@pytest.fixture(scope="module")
def alice(server) -> Person:
    p = Person(server.url, token("alice"))
    p.session()
    return p


def test_the_app_names_its_identity_provider_and_admits_only_its_tokens(server):
    assert httpx.get(server.url + "/config.json").json() == {
        "auth": {"kind": "oidc", "issuer": ISSUER, "client_id": "entelia", "scope": "openid profile"}}
    me = lambda t: httpx.get(server.url + "/v1/me", headers={"Authorization": f"Bearer {t}"})  # noqa: E731
    assert me(token("alice")).json()["principal"] == server.sub("alice")
    assert me(token("alice", "other")).status_code == me("x").status_code == 401
    assert httpx.get(server.url + "/local/settings", headers={"Authorization": f"Bearer {token('alice')}"}).status_code == 404


def test_a_person_works_with_files_and_the_sandbox(server, alice, model):
    home = f"/users/{server.sub('alice')}"
    c = alice.open()
    assert alice.say(c, "hello")["ok"]["text"] == "you said: hello"
    assert model.keys[-1] == "Bearer key-of-model"
    assert alice.ask("file", action="write", path=f"{home}/note.txt", text="alice's") == {"ok": {}}
    out = alice.say(c, 'call sandbox__run {"argv": ["sh", "-c", "cat note.txt; id -u; ls /var/lib/entelia /etc/entelia"]}', answer="yes")
    assert "alice's" in out["ok"]["text"], out
    assert "keys" not in out["ok"]["text"] and "secrets" not in out["ok"]["text"], "the deployment's files are not in the Sandbox"


def test_people_do_not_see_one_another(server, alice):
    bob = Person(server.url, token("bob"))
    bob.session()
    assert bob.http.get(f"/v1/sessions/{alice.sid}").status_code == 404
    assert [s["session"] for s in bob.get("/v1/sessions")["sessions"]] == [bob.sid]
    path = f"/users/{server.sub('alice')}/note.txt"
    assert "out_of_scope" in bob.ask("file", action="read", path=path)["refused"]


def test_parts_run_without_privileges_and_keep_no_secret_in_logs(server):
    for part in ("engine", "web", "control", "agents", "tools"):
        assert server.compose("exec", "-T", part, "id", "-u").strip() == "10001"
    logs = server.compose("logs")
    assert "key-of-model" not in logs and token("alice")[:40] not in logs


def test_a_killed_engine_and_worker_come_back_and_the_work_goes_on(server, alice):
    c = alice.open()
    status = alice.send("message", conversation=c, text="before the kill")
    for part in ("engine", "agents"):
        docker("exec", server.compose("ps", "-q", part).strip(), "python", "-c", "import os, signal; os.kill(1, signal.SIGTERM)")
    assert until(lambda: (s := status()).get("status") == "done" and s, "the answer")["result"]["ok"]["text"] \
        == "you said: before the kill"


def test_a_lost_record_of_effects_stops_the_tools_until_it_is_back(server, alice):
    """server/README.md, The record of effects: never replaced by an empty one, at a start either."""
    def data(command: str) -> str:
        return docker("run", "--rm", "--entrypoint", "sh", "-v", f"{server.name}_data:/v", IMAGE, "-c", command)
    server.compose("stop", "--timeout", "20", "tools")
    data("mkdir /v/away && mv /v/effects/* /v/away/")
    server.compose("up", "-d", "tools")
    until(lambda: "the effect ledger is missing" in server.compose("logs", "tools"), "the loss said")
    path = f"/users/{server.sub('alice')}/once.txt"
    status = alice.send("file", action="write", path=path, text="once")
    time.sleep(8)
    assert status().get("status") != "done" and data("ls /v/effects").strip() == ""
    server.compose("stop", "--timeout", "20", "tools")
    data("mv /v/away/* /v/effects/ && rmdir /v/away")
    server.compose("up", "-d", "tools")
    until(lambda: status().get("status") == "done", "the write that waited")
    assert alice.ask("file", action="read", path=path) == {"ok": {"text": "once"}}


def test_a_backup_restores_people_and_files_on_a_new_deployment(server, alice):
    """server/README.md, Backup: everything stopped, the three volumes copied."""
    server.compose("stop", "--timeout", "20")
    backup = server.d / "backup"
    backup.mkdir()
    owner = f"{os.getuid()}:{os.getgid()}"
    for v in ("keys", "engine", "data"):
        docker("run", "--rm", "-u", "0", "--entrypoint", "sh", "-v", f"{server.name}_{v}:/v:ro", "-v", f"{backup}:/b", IMAGE, "-c",
               f"tar -C /v -cf /b/{v}.tar . && chown {owner} /b/{v}.tar")
    server.compose("down", "-v")
    for v in ("keys", "engine", "data"):
        docker("run", "--rm", "-u", "0", "--entrypoint", "sh", "-v", f"{server.name}_{v}:/v", "-v", f"{backup}:/b:ro", IMAGE, "-c",
               f"tar -C /v -xf /b/{v}.tar")
    server.compose("up", "-d")
    server.ready()
    p = Person(server.url, token("alice"))
    until(lambda: alice.sid in {s["session"] for s in p.get("/v1/sessions").get("sessions", [])}, "alice's session")
    p.sid = alice.sid
    assert p.ask("file", action="read", path=f"/users/{server.sub('alice')}/note.txt") == {"ok": {"text": "alice's"}}
    assert p.say(p.open(), "again")["ok"]["text"] == "you said: again"
