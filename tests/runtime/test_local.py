"""A local installation, as the desktop app starts it: real Engine, Workers and gateway. Needs
``ENTELIA_SERVER_BIN`` and ``ENTELIA_DEFINITION``, and an environment with the SEL packages."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
from entelia_runtime.config import SettingsError, check
from model_server import Model
from person import Person, until

HERE = Path(__file__).resolve().parent


class Installation:
    def __init__(self, home: Path, ui: Path) -> None:
        self.home = home
        self.argv = [sys.executable, "-m", "entelia_runtime", "local", "--home", str(home), "--server",
                     os.environ["ENTELIA_SERVER_BIN"], "--definition", os.environ["ENTELIA_DEFINITION"],
                     "--ui", str(ui), "--parent-pid", str(os.getpid())]
        self.start()

    def start(self) -> None:
        self.p = subprocess.Popen(self.argv, stdout=subprocess.PIPE, text=True)
        first = json.loads(self.p.stdout.readline())
        assert "url" in first, first
        self.url, self.token = first["url"].split("/#token=")
        self.http = httpx.Client(base_url=self.url, headers={"Authorization": f"Bearer {self.token}"}, timeout=60)

    def state(self) -> str:
        return self.http.get("/local/status").json()["state"]

    def set(self, **settings) -> httpx.Response:
        r = self.http.put("/local/settings", json=settings)
        return r

    def ready(self) -> None:
        until(lambda: self.state() == "ready", "the system ready")

    def children(self) -> dict[str, int]:
        out = {}
        for line in subprocess.run(["ps", "-o", "pid=,args=", "--ppid", str(self.p.pid)], capture_output=True, text=True).stdout.splitlines():
            pid, args = line.split(None, 1)
            for name, mark in (("engine", " serve "), ("control", " worker control "), ("agents", " worker agents "),
                               ("tools", " worker tools ")):
                if mark in args + " ":
                    out[name] = int(pid)
        return out

    def stop(self, sig: int = signal.SIGTERM) -> int:
        self.p.send_signal(sig)
        return self.p.wait(40)


@pytest.fixture(scope="module")
def model() -> Model:
    return Model()


@pytest.fixture(scope="module")
def app(tmp_path_factory, model):
    d = tmp_path_factory.mktemp("app")
    (d / "ui" / "assets").mkdir(parents=True)
    (d / "ui" / "index.html").write_text("<!doctype html><title>Entelia</title>")
    (d / "ui" / "assets" / "a-1234.js").write_text("export {}")
    (d / "secret.txt").write_text("outside the bundle")
    a = Installation(d / "home", d / "ui")
    until(lambda: a.state() == "settings", "the system built, with no model yet")
    assert a.set(model={"driver": "openai-compatible", "model": "m1", "endpoint": model.url, "key": "key-of-model"},
                 mcp_servers={"echo": {"command": [sys.executable, str(HERE / "mcp_echo.py")],
                                       "env": {"CALLS": str(d / "calls")}, "key": "key-of-echo"},
                              "broken": {"command": ["/no/such/server"]}},
                 sandbox="bwrap" if a.http.get("/local/settings").json()["sandboxes"]["bwrap"] else "process").status_code == 200
    a.ready()
    yield a
    a.stop()


@pytest.fixture(scope="module")
def me(app) -> Person:
    p = Person(app.url, app.token)
    p.session()
    return p


def test_the_host_serves_the_bundle_and_only_for_its_own_origin(app):
    page = httpx.get(app.url + "/any/view")
    assert page.status_code == 200 and "<title>Entelia" in page.text
    assert "script-src 'self'" in page.headers["content-security-policy"]
    assert "immutable" in httpx.get(app.url + "/assets/a-1234.js").headers["cache-control"]
    assert "outside" not in httpx.get(app.url + "/%2e%2e/secret.txt").text
    assert httpx.get(app.url + "/config.json").json() == {"auth": {"kind": "token"}, "settings": True}
    for path in ("/v1/me", "/local/status", "/local/settings"):
        assert httpx.get(app.url + path).status_code == 401
        assert app.http.get(path, headers={"Origin": "https://evil.example"}).status_code == 403
        assert app.http.get(path, headers={"Host": "evil.example"}).status_code == 403


def test_secrets_are_written_and_never_read_back(app, model):
    shown = app.http.get("/local/settings").text
    assert "key-of" not in shown and json.loads(shown)["model"]["has_key"] is True
    for f in ("settings.json", "worker.json", "mcp.json"):
        assert "key-of" not in (app.home / f).read_text()
    assert oct((app.home / "my-secrets.json").stat().st_mode & 0o777) == "0o600"
    # a change of another field keeps the key; a change of the address does not send it elsewhere
    assert app.set(model={"driver": "openai-compatible", "model": "m2", "endpoint": model.url}).json()["model"]["has_key"]
    assert not app.set(model={"driver": "openai-compatible", "model": "m2", "endpoint": model.url + "/"}).json()["model"]["has_key"]
    assert app.set(model={"driver": "openai-compatible", "model": "m1", "endpoint": model.url, "key": "key-of-model"}).status_code == 200
    assert app.set(model={"driver": "openai-compatible", "model": "m1"}).status_code == 400
    assert app.set(mcp_servers={"Bad_Name": {"command": ["x"]}}).status_code == 400
    app.ready()


def test_a_conversation_uses_files_and_tools_the_person_approves(app, me, model):
    c = me.open()
    assert me.say(c, "hello")["ok"]["text"] == "you said: hello"
    assert model.keys[-1] == "Bearer key-of-model"
    assert {"workspace__read", "mcp__echo_say", "sandbox__run"} <= set(model.tools), model.tools
    servers = app.http.get("/local/settings").json()["mcp_servers"]
    assert servers["echo"]["state"] == {"tools": 2, "left_out": []} and "error" in servers["broken"]["state"]
    assert me.ask("file", action="write", path="/users/me/note.txt", text="from the person") == {"ok": {}}
    assert "from the person" in me.say(c, 'call workspace__read {"path": "/users/me/note.txt"}')["ok"]["text"]
    assert "said hi with its key" in me.say(c, 'call mcp__echo_say {"text": "hi"}', answer="yes")["ok"]["text"]
    calls = (app.home.parent / "calls").read_text().splitlines()
    me.say(c, 'call mcp__echo_say {"text": "no"}', answer="no")
    assert (app.home.parent / "calls").read_text().splitlines() == calls == ["say"], "refused, yet called"


def test_a_model_that_does_not_answer_is_said_and_the_message_waits_for_a_better_choice(app, me, model):
    good = {"driver": "openai-compatible", "model": "m1", "endpoint": model.url, "key": "key-of-model"}
    assert app.set(model={**good, "endpoint": "http://127.0.0.1:9/v1"}).json()["model"]["state"] is None
    app.ready()
    c = me.open()
    status = me.send("message", conversation=c, text="are you there")
    until(lambda: "refused" in ((app.http.get("/local/settings").json()["model"]["state"] or {}).get("error") or ""), "the reason said")
    assert app.set(model=good).status_code == 200
    assert until(lambda: (s := status()).get("status") == "done" and s, "the answer")["result"]["ok"]["text"] == "you said: are you there"
    assert app.http.get("/local/settings").json()["model"]["state"] == {"ok": True}


def test_an_unknown_outcome_is_said_and_not_repeated(app, me):
    before = (app.home.parent / "calls").read_text().count("vanish")
    answer = me.say(me.open(), 'call mcp__echo_vanish {}', answer="yes")["ok"]["text"]
    assert "uncertain" in answer, answer
    assert (app.home.parent / "calls").read_text().count("vanish") == before + 1


def test_a_command_runs_in_the_sandbox_the_person_chose(app, me):
    c = me.open()
    run = 'call sandbox__run {"argv": ["sh", "-c", "echo made > made.txt; echo ran"]}'
    assert "ran" in me.say(c, run, answer="yes")["ok"]["text"]
    assert me.ask("file", action="read", path="/users/me/made.txt")["ok"]["text"] == "made\n"
    chosen = app.http.get("/local/settings").json()["sandbox"]
    assert app.set(sandbox="off").status_code == 200
    app.ready()
    assert "ran" not in me.say(c, run.replace("ran", "run again"), answer="yes")["ok"]["text"]
    assert app.set(sandbox=chosen).status_code == 200
    app.ready()


def test_killed_parts_start_again_and_the_work_goes_on(app, me):
    c = me.open()
    status = me.send("message", conversation=c, text="sent before the kill")
    was = app.children()
    assert set(was) == {"engine", "control", "agents", "tools"}
    for pid in was.values():
        os.kill(pid, signal.SIGKILL)
    assert until(lambda: (s := status()).get("status") == "done" and s, "the answer")["result"]["ok"]["text"] \
        == "you said: sent before the kill"
    until(lambda: set(now := app.children()) == set(was) and not set(now.values()) & set(was.values()), "new processes")


def test_a_home_has_one_supervisor_and_nothing_outlives_it(app):
    second = subprocess.run(app.argv, capture_output=True, text=True, timeout=60)
    assert second.returncode == 3 and "another process" in second.stdout
    if shutil.which("ps") is None or sys.platform != "linux":
        pytest.skip("Linux only")
    was = app.children()
    app.stop(signal.SIGKILL)  # the supervisor itself crashes
    until(lambda: not any(Path(f"/proc/{pid}").exists() for pid in was.values()), "its children ended", 30)
    url, token = app.url, app.token
    app.start()
    assert (app.url, app.token) == (url, token)  # the same address: the UI's own storage is kept
    app.ready()


def test_sessions_and_answers_are_there_after_a_restart(app, me):
    p = Person(app.url, app.token)
    assert me.sid in {s["session"] for s in p.get("/v1/sessions")["sessions"]}
    p.sid = me.sid
    assert p.say(p.open(), "again")["ok"]["text"] == "you said: again"
    assert "key-of" not in "".join(f.read_text(errors="replace") for f in (app.home / "logs").glob("*.log"))
    assert b"key-of" not in b"".join(f.read_bytes() for f in (app.home / "server").glob("state.db*"))


def test_a_lost_record_of_effects_stops_the_tools_until_it_is_back(app, me):
    """The ledger of external effects is never replaced by an empty one, at a start either: the tools do
    nothing, the app says why, and with the file back the waiting call is done once."""
    ledger = app.home / "effects" / "tools.sqlite"
    assert oct(ledger.stat().st_mode & 0o777) == "0o600"
    app.stop()
    files = [f for f in ledger.parent.iterdir() if f.is_file()]
    assert ledger in files
    away = app.home / "away"
    away.mkdir()
    for f in files:
        f.rename(away / f.name)
    app.start()
    until(lambda: app.state() == "error", "the loss said")
    said = app.http.get("/local/status").json()["error"]
    assert "ledger" in said and not ledger.exists(), said
    p = Person(app.url, app.token)
    p.sid = me.sid
    status = p.send("file", action="write", path="/users/me/once.txt", text="once")
    with pytest.raises(BaseException):  # noqa: B017 — ``until`` gives up
        until(lambda: status().get("status") == "done", "a write without its record", 6)
    assert not (app.home / "workspace" / "users" / "me" / "once.txt").exists()
    app.stop()
    for f in files:
        (away / f.name).rename(f)
    app.start()
    app.ready()
    until(lambda: status().get("status") == "done", "the write that waited")
    assert (app.home / "workspace" / "users" / "me" / "once.txt").read_text() == "once"


def test_a_start_cut_off_while_the_record_is_made_is_made_again(tmp_path):
    (tmp_path / "ui").mkdir()
    (tmp_path / "ui" / "index.html").write_text("<!doctype html>")
    home = tmp_path / "home"
    (home / "effects").mkdir(parents=True)
    (home / "effects" / "tools.sqlite.head").write_text(json.dumps({"head": [1, "x"], "next": None}))
    a = Installation(home, tmp_path / "ui")
    try:
        until(lambda: a.state() == "settings", "the system built")
        assert (home / "effects" / "tools.sqlite").exists()
        p = Person(a.url, a.token)
        p.session()
        assert p.ask("file", action="write", path="/users/me/a.txt", text="a") == {"ok": {}}
    finally:
        a.stop()


def test_a_file_larger_than_a_request_is_kept_whole_within_the_deployments_limit(app, model):
    app.set(model={"driver": "openai-compatible", "model": "m1", "endpoint": model.url, "key": "key-of-model"})
    app.ready()
    me = Person(app.url, app.token)
    me.session()
    data, path = os.urandom(5 << 20), "/users/me/large.bin"
    said = {"path": path, "upload": "u1", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    at = me.ask("file", action="write_status", **said)["ok"]
    assert at["max_bytes"] == 100 << 20
    while at["next"] < len(data):
        n = at["next"]
        at = {**at, **me.ask("file", action="write_part", **said, offset=n, data=base64.b64encode(data[n:n + at["part_bytes"]]).decode())["ok"]}
    assert me.ask("file", action="write_end", **said)["ok"]["size"] == len(data)
    assert (app.home / "workspace/users/me/large.bin").read_bytes() == data
    big = {**said, "upload": "u2", "size": (100 << 20) + 1}
    assert me.ask("file", action="write_status", **big)["refused"].startswith("too_large: ")
    for wrong in (0, 1.5, True, "9", 6000):
        with pytest.raises(SettingsError):
            check({"max_file_mib": wrong})
