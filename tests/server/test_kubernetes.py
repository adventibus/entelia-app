"""The chart on a cluster of its own (k3s in one container; ``ENTELIA_IMAGE``): sign-in, two people, the Sandbox, every
pod replaced, an upgrade of the configuration. The identity provider runs in the cluster."""

from __future__ import annotations

import json
import os
import secrets
import subprocess
from pathlib import Path

import httpx
import pytest
import yaml
from model_server import Model
from person import Person, until
from test_compose import HERE, IMAGE, KEYCLOAK, docker

K3S = "rancher/k3s:v1.34.2-k3s1"  # one container, few inotify instances: it starts beside other clusters
CHART = HERE.parent.parent / "server" / "helm" / "entelia"
ISSUER = "http://idp.default.svc.cluster.local:8080/realms/entelia"
pytestmark = pytest.mark.skipif(not IMAGE or not os.environ.get("ENTELIA_KUBERNETES"), reason="ENTELIA_IMAGE and ENTELIA_KUBERNETES are not set")


class Cluster:
    def __init__(self, d: Path) -> None:
        self.d, self.name = d, f"entelia-app-{secrets.token_hex(3)}"
        self.env = {**os.environ, "KUBECONFIG": str(d / "kubeconfig")}  # never the person's own
        self.forwards: list[subprocess.Popen] = []

    def run(self, *args: str, check: bool = True, stdin: str | None = None) -> str:
        done = subprocess.run(args, capture_output=True, text=True, env=self.env, input=stdin)
        assert not check or done.returncode == 0, (args, done.stdout[-1500:], done.stderr[-3000:])
        return done.stdout

    def forward(self, target: str, port: int) -> str:
        p = subprocess.Popen(["kubectl", "port-forward", target, f":{port}"], stdout=subprocess.PIPE, text=True, env=self.env)
        self.forwards.append(p)
        return "http://" + p.stdout.readline().split()[2]

    def install(self, values: dict) -> None:
        (self.d / "values.yaml").write_text(yaml.safe_dump(values))
        self.run("helm", "upgrade", "--install", "entelia", str(CHART), "-f", str(self.d / "values.yaml"), "--wait", "--timeout", "4m")


@pytest.fixture(scope="module")
def model() -> Model:
    return Model(host="0.0.0.0")


@pytest.fixture(scope="module")
def cluster(tmp_path_factory, model):
    k = Cluster(tmp_path_factory.mktemp("k8s"))
    try:
        docker("run", "-d", "--privileged", "--name", k.name, "-p", "127.0.0.1::6443", "--tmpfs", "/run", "--tmpfs", "/var/run",
               "-v", "/var/lib/rancher/k3s", K3S, "server", "--disable=traefik,metrics-server,servicelb", "--tls-san=127.0.0.1")
        port = docker("port", k.name, "6443").strip().rpartition(":")[2]
        until(lambda: "Ready" in docker("exec", k.name, "kubectl", "get", "nodes", check=False).split(), "the cluster", 120)
        config = docker("exec", k.name, "cat", "/etc/rancher/k3s/k3s.yaml").replace("127.0.0.1:6443", f"127.0.0.1:{port}")
        (k.d / "kubeconfig").write_text(config)
        with subprocess.Popen(["docker", "save", IMAGE, KEYCLOAK], stdout=subprocess.PIPE) as images:
            subprocess.run(["docker", "exec", "-i", k.name, "ctr", "-n", "k8s.io", "images", "import", "-"], stdin=images.stdout,
                           check=True, capture_output=True)
        until(lambda: "default" in k.run("kubectl", "get", "serviceaccounts", "-o", "name", check=False), "the namespace")
        k.run("kubectl", "create", "configmap", "realm", f"--from-file={HERE / 'realm.json'}")
        k.run("kubectl", "create", "secret", "generic", "mine", "--from-literal=model=key-of-model")
        k.run("kubectl", "apply", "-f", "-", stdin=yaml.safe_dump_all([
            {"apiVersion": "v1", "kind": "Pod", "metadata": {"name": "idp", "labels": {"app": "idp"}}, "spec": {
                "containers": [{"name": "idp", "image": KEYCLOAK, "args": ["start-dev", "--import-realm"],
                                "env": [{"name": "KC_HOSTNAME", "value": ISSUER.partition("/realms")[0]}],
                                "readinessProbe": {"httpGet": {"path": "/realms/entelia", "port": 8080}, "failureThreshold": 60},
                                "volumeMounts": [{"name": "realm", "mountPath": "/opt/keycloak/data/import"}]}],
                "volumes": [{"name": "realm", "configMap": {"name": "realm"}}]}},
            {"apiVersion": "v1", "kind": "Service", "metadata": {"name": "idp"}, "spec": {
                "selector": {"app": "idp"}, "ports": [{"port": 8080}]}}]))
        k.run("kubectl", "wait", "--for=condition=Ready", "pod/idp", "--timeout=240s")
        gateway = json.loads(docker("network", "inspect", "bridge"))[0]["IPAM"]["Config"][0]["Gateway"]
        repo, _, tag = IMAGE.rpartition(":")
        k.values = {"image": {"repository": repo, "tag": tag}, "existingSecret": "mine", "sandboxUnconfined": True,
                    "persistence": {"engine": {"size": "1Gi"}, "data": {"size": "1Gi"}}, "deployment": {
                        "oidc": {"issuer": ISSUER, "client_id": "entelia"}, "sandbox": "bwrap",
                        "model": {"driver": "openai-compatible", "model": "m1", "secret": "model",
                                  "endpoint": f"http://{gateway}:{model.http.server_address[1]}/v1"}}}
        k.install(k.values)
        k.idp = k.forward("svc/idp", 8080)
        yield k
    finally:
        logs = k.run("kubectl", "get", "pods,events", "-A", check=False) + "".join(
            k.run("kubectl", "logs", "--all-containers", "--tail=60", "-l", f"app.kubernetes.io/component={c}", check=False)
            for c in ("core", "control", "agents", "tools"))
        (Path(os.environ.get("TMPDIR", k.d)) / "kubernetes.log").write_text(logs)
        for p in k.forwards:
            p.terminate()
        docker("rm", "-fv", k.name, check=False)


def token(k: Cluster, user: str) -> str:
    return httpx.post(f"{k.idp}/realms/entelia/protocol/openid-connect/token", data={
        "grant_type": "password", "client_id": "entelia", "username": user, "password": f"{user}-pw", "scope": "openid"}).json()["id_token"]


def person(k: Cluster, user: str) -> Person:
    url = k.forward("svc/entelia-web", 8080)
    until(lambda: httpx.get(url + "/readyz").status_code == 200, "the system built", 180)
    return Person(url, token(k, user))


@pytest.fixture(scope="module")
def alice(cluster) -> Person:
    p = person(cluster, "alice")
    p.session()
    return p


def test_people_work_and_do_not_see_one_another(cluster, alice, model):
    me = alice.get("/v1/me")["principal"]
    c = alice.open()
    assert alice.say(c, "hello")["ok"]["text"] == "you said: hello" and model.keys[-1] == "Bearer key-of-model"
    assert alice.ask("file", action="write", path=f"/users/{me}/note.txt", text="alice's") == {"ok": {}}
    out = alice.say(c, 'call sandbox__run {"argv": ["cat", "note.txt"]}', answer="yes")["ok"]["text"]
    assert "alice's" in out, out
    bob = person(cluster, "bob")
    bob.session()
    assert bob.http.get(f"/v1/sessions/{alice.sid}").status_code == 404
    assert "out_of_scope" in bob.ask("file", action="read", path=f"/users/{me}/note.txt")["refused"]


def test_the_engine_is_closed_to_other_pods(cluster):
    """Where the cluster's network enforces policies; k3s does."""
    out = cluster.run("kubectl", "exec", "idp", "--", "bash", "-c",
                      "timeout 5 bash -c '</dev/tcp/entelia-engine/8700' && echo open || echo closed", check=False)
    assert "closed" in out


def test_an_upgrade_and_new_pods_keep_everything(cluster, alice):
    me = alice.get("/v1/me")["principal"]
    was = cluster.run("kubectl", "get", "secret", "entelia-keys", "-o", "jsonpath={.data}")
    cluster.values["deployment"]["users"] = [me]  # another configuration: every pod is replaced
    cluster.install(cluster.values)
    assert cluster.run("kubectl", "get", "secret", "entelia-keys", "-o", "jsonpath={.data}") == was
    cluster.run("kubectl", "rollout", "status", "statefulset/entelia-core", "--timeout=120s")
    p = person(cluster, "alice")
    until(lambda: alice.sid in {s["session"] for s in p.get("/v1/sessions").get("sessions", [])}, "alice's session")
    p.sid = alice.sid
    assert p.ask("file", action="read", path=f"/users/{me}/note.txt") == {"ok": {"text": "alice's"}}
    assert p.say(p.open(), "again")["ok"]["text"] == "you said: again"
    bob = person(cluster, "bob")
    assert bob.http.post("/v1/sessions").status_code == 403  # no longer among the users
