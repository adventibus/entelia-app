"""The ``.deb`` as a person gets it (``ENTELIA_DEB``): installed on a machine without Python, Node.js or
Docker and without a network, started under its own window, used, killed, started again, removed."""

from __future__ import annotations

import os
import secrets
import subprocess
import time
from pathlib import Path

import httpx
import pytest
from model_server import Model
from person import Person, until

HERE = Path(__file__).resolve().parent
DEB = os.environ.get("ENTELIA_DEB")
APPIMAGE = os.environ.get("ENTELIA_APPIMAGE")
OLD = os.environ.get("ENTELIA_OLD_DEB")  # an earlier build, to upgrade from
HOME = "/home/person/.config/Entelia/system"
pytestmark = pytest.mark.skipif(not DEB, reason="ENTELIA_DEB is not set")


def docker(*args: str, check: bool = True) -> str:
    done = subprocess.run(["docker", *args], capture_output=True, text=True)
    assert not check or done.returncode == 0, (args, done.stdout[-2000:], done.stderr[-2000:])
    return done.stdout.strip()


class Machine:
    """A container on a network that leads nowhere but to this host (the test, and its model)."""

    def __init__(self, package: str, *more: str) -> None:
        self.name = f"entelia-desk-{secrets.token_hex(3)}"
        docker("build", "-q", "-t", "entelia-test-desktop", str(HERE))
        docker("network", "create", "--internal", self.name)
        # Chromium's and bubblewrap's own sandboxes need the namespaces a real machine gives them
        docker("run", "-d", "--init", "--name", self.name, "--network", self.name, "--shm-size", "1g", "--memory", "3g", "--cap-add", "SYS_ADMIN",
               "--security-opt", "seccomp=unconfined", "--security-opt", "apparmor=unconfined", "--security-opt", "systempaths=unconfined",
               "-v", f"{Path(package).resolve()}:/entelia{Path(package).suffix}:ro", *more, "entelia-test-desktop", "sleep", "infinity")
        [net] = __import__("json").loads(docker("inspect", self.name))[0]["NetworkSettings"]["Networks"].values()
        self.ip = net["IPAddress"]
        self.host = docker("network", "inspect", self.name, "-f", "{{(index .IPAM.Config 0).Gateway}}")
        self.forwarded: set[int] = set()

    def run(self, command: str, user: str = "person", check: bool = True) -> str:
        return docker("exec", "-u", user, self.name, "sh", "-c", command, check=check)

    def start(self, app: str = "/opt/Entelia/entelia-desktop") -> None:
        docker("exec", "-d", "-u", "person", "-e", "HOME=/home/person", self.name, "sh", "-c",
               f"xvfb-run -a -s '-screen 0 1280x860x24' {app} --remote-debugging-port=9222 > /tmp/app.log 2>&1")
        until(lambda: self.run(f"cat {HOME}/port", check=False), "the app's local system", 60)

    def reach(self, port: int) -> str:
        """``port`` of the machine's own loopback, from this host: the address the app answers to."""
        if port not in self.forwarded:
            docker("exec", "-d", self.name, "socat", f"TCP-LISTEN:{port},bind={self.ip},fork,reuseaddr", f"TCP:127.0.0.1:{port}")
            self.forwarded.add(port)
        return f"http://{self.ip}:{port}"

    def app(self) -> httpx.Client:
        port, token = self.run(f"cat {HOME}/port"), self.run(f"cat {HOME}/local.token")
        return httpx.Client(base_url=self.reach(int(port)), timeout=60,
                            headers={"Authorization": f"Bearer {token}", "Host": f"127.0.0.1:{port}"})

    def person(self) -> Person:
        p, c = Person("http://unused", "x"), self.app()
        p.http = c
        return p

    def window(self, step: str, *args: str) -> None:
        """The person's hands in the app's window (``window.mjs``, with the UI's own Playwright)."""
        pictures = os.environ.get("TMPDIR", "/var/tmp")
        done = subprocess.run(["node", str(HERE / "window.mjs"), self.reach(9222), step, pictures, *args], capture_output=True, text=True,
                              timeout=240)
        assert done.returncode == 0, done.stdout[-1000:] + done.stderr[-4000:]

    def system(self) -> list[str]:
        return [ln for ln in self.run("ps -eo args", check=False).splitlines() if "entelia_runtime" in ln or "entelia-server" in ln]


@pytest.fixture(scope="module")
def machine():
    m = Machine(DEB)
    yield m
    logs = m.run(f"tail -n 60 {HOME}/logs/*.log /tmp/app.log", check=False)
    (Path(os.environ.get("TMPDIR", "/var/tmp")) / "desktop.log").write_text(logs)
    docker("rm", "-f", m.name, check=False)
    docker("network", "rm", m.name, check=False)


@pytest.fixture(scope="module")
def model():
    return Model(host="0.0.0.0")


def test_it_installs_with_nothing_else_there_and_no_network(machine):
    for tool in ("python3", "node", "docker", "uv", "pip"):
        assert not machine.run(f"command -v {tool}", check=False), tool
    assert machine.run("getent hosts pypi.org", check=False) == ""
    machine.run("dpkg -i /entelia.deb", user="root")
    # A container cannot load the AppArmor profile the package installs for Chromium's sandbox (Ubuntu
    # 24.04). Chromium's other sandbox is used instead, as the package does where there are no user namespaces
    machine.run("chmod 4755 /opt/Entelia/chrome-sandbox", user="root")
    assert "Entelia" in machine.run("cat /usr/share/applications/entelia-desktop.desktop")


def test_it_starts_in_its_window_and_asks_for_a_model(machine):
    machine.start()
    app = machine.app()
    until(lambda: app.get("/local/status").json()["state"] == "settings", "the system built", 120)
    until(lambda: [p for p in httpx.get(machine.reach(9222) + "/json").json() if p["type"] == "page"
                           and p["url"].startswith("http://127.0.0.1")], "the window on the app")


def test_a_person_sets_a_model_and_works_in_the_window(machine, model):
    machine.window("first", f"http://{machine.host}:{model.http.server_address[1]}/v1")
    assert machine.run(f"cat {HOME}/workspace/users/me/window.txt") == "ran"


def test_a_person_sets_a_model_and_works(machine, model):
    app = machine.app()
    boxes = app.get("/local/settings").json()["sandboxes"]
    assert app.get("/local/settings").json()["sandbox"] == "bwrap"
    assert boxes["bwrap"] and not boxes["container"]
    r = app.put("/local/settings", json={"sandbox": "bwrap", "model": {
        "driver": "openai-compatible", "model": "m", "endpoint": f"http://{machine.host}:{model.http.server_address[1]}/v1", "key": "key-of-model"}})
    assert r.status_code == 200, r.text
    until(lambda: app.get("/local/status").json()["state"] == "ready", "ready")
    p = machine.person()
    p.session()
    c = p.open()
    assert p.say(c, "hello")["ok"]["text"] == "you said: hello"
    assert "ran" in p.say(c, 'call sandbox__run {"argv": ["sh", "-c", "echo ran > out.txt; cat out.txt"]}', answer="yes")["ok"]["text"]
    assert p.ask("file", action="read", path="/users/me/out.txt") == {"ok": {"text": "ran\n"}}


def test_a_crash_of_the_app_leaves_nothing_behind_and_loses_nothing(machine, model):
    before = {s["session"] for s in machine.app().get("/v1/sessions").json()["sessions"]}
    machine.run("pkill -KILL -x entelia-desktop")
    until(lambda: not machine.system(), "the local system ended with the app", 60)
    time.sleep(1)
    machine.start()
    app = machine.app()
    until(lambda: app.get("/local/status").json()["state"] == "ready", "ready", 120)
    assert before == {s["session"] for s in app.get("/v1/sessions").json()["sessions"]}
    machine.window("again")


def test_it_is_removed_and_the_persons_data_stays(machine):
    machine.run("pkill -TERM -o -x entelia-desktop")
    until(lambda: not machine.system(), "a clean end", 60)
    machine.run("dpkg -r entelia-desktop", user="root")
    assert not machine.run("ls -d /opt/Entelia", check=False)
    assert machine.run(f"ls {HOME}/workspace/users/me").split() == ["out.txt", "window.txt"]


@pytest.mark.skipif(not APPIMAGE, reason="ENTELIA_APPIMAGE is not set")
def test_the_appimage_runs_without_an_installation(model):
    """Unpacked by itself, as a machine without FUSE has to. Chromium's own sandbox cannot work from an
    AppImage in a container (no set-uid file, no AppArmor profile): it is off here, and only here."""
    m = Machine(APPIMAGE)
    try:
        m.start("/entelia.AppImage --appimage-extract-and-run --no-sandbox")
        app = m.app()
        until(lambda: app.get("/local/status").json()["state"] == "settings", "the system built", 120)
        m.window("first", f"http://{m.host}:{model.http.server_address[1]}/v1")
        m.run("pkill -KILL -x entelia-desktop")
        until(lambda: not m.system(), "the local system ended with the app", 60)
    finally:
        docker("rm", "-f", m.name, check=False)
        docker("network", "rm", m.name, check=False)


@pytest.mark.skipif(not OLD, reason="ENTELIA_OLD_DEB is not set")
@pytest.mark.parametrize("running", [False, True], ids=["closed", "open"])
def test_an_upgrade_keeps_everything(model, running):
    """The new package over an earlier one, with the app closed, and with it open and a question to the
    person waiting: the choices, the key, the files, the conversation and the question are still there."""
    m = Machine(DEB, "-v", f"{Path(OLD).resolve()}:/old.deb:ro")
    try:
        m.run("dpkg -i /old.deb && chmod 4755 /opt/Entelia/chrome-sandbox", user="root")
        was = m.run("sha256sum /opt/Entelia/resources/runtime/release.lock")
        m.start()
        app = m.app()
        until(lambda: app.get("/local/status").json()["state"] == "settings", "the system built", 120)
        assert app.put("/local/settings", json={"sandbox": "bwrap", "model": {
            "driver": "openai-compatible", "model": "m", "endpoint": f"http://{m.host}:{model.http.server_address[1]}/v1",
            "key": "key-of-model"}}).status_code == 200
        until(lambda: app.get("/local/status").json()["state"] == "ready", "ready")
        p = m.person()
        p.session()
        c = p.open()
        assert p.say(c, "before")["ok"]["text"] == "you said: before"
        assert p.ask("file", action="write", path="/users/me/kept.txt", text="kept") == {"ok": {}}
        asked = p.send("message", conversation=c, text='call sandbox__run {"argv": ["cat", "kept.txt"]}')
        question = p.prompt()["prompt"]

        def close() -> None:
            m.run("pkill -TERM -o -x entelia-desktop")
            until(lambda: not m.system(), "a clean end", 60)
        if not running:
            close()
        m.run("dpkg -i /entelia.deb && chmod 4755 /opt/Entelia/chrome-sandbox", user="root")
        assert m.run("sha256sum /opt/Entelia/resources/runtime/release.lock") != was, "the same build twice"
        if running:
            close()
        m.start()
        app = m.app()
        until(lambda: app.get("/local/status").json()["state"] == "ready", "ready after the upgrade", 120)
        assert app.get("/local/settings").json()["model"]["has_key"] is True
        p.http = app  # the same person, conversation and lanes
        until(lambda: p.get(f"/v1/sessions/{p.sid}").get("ready"), "the session")
        assert p.prompt()["prompt"] == question
        p.send("respond", prompt=question, answer="yes")
        done = until(lambda: (s := asked()).get("status") == "done" and s, "the answer asked for before the upgrade")["result"]
        assert "kept" in done["ok"]["text"], done
        assert p.say(c, "after")["ok"]["text"] == "you said: after" and model.keys[-1] == "Bearer key-of-model"
        assert p.ask("file", action="read", path="/users/me/kept.txt") == {"ok": {"text": "kept"}}
    finally:
        logs = m.run(f"tail -n 60 {HOME}/logs/*.log", check=False)
        (Path(os.environ.get("TMPDIR", "/var/tmp")) / f"upgrade-{running}.log").write_text(logs)
        docker("rm", "-f", m.name, check=False)
        docker("network", "rm", m.name, check=False)
