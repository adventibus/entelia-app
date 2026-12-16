"""A person using the app through its one origin: what the tests of every deployment share."""

from __future__ import annotations

import time
from typing import Any, Callable

import httpx


def until(test: Callable[[], Any], what: str, timeout: float = 90) -> Any:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if v := test():
                return v
        except httpx.TransportError:
            pass
        time.sleep(0.2)
    raise AssertionError(f"timed out: {what}")


class Person:
    """One signed-in person, one session, and numbered requests that are repeated under their own
    number while the system does not answer (user-api.md §3: the same number is the same request)."""

    def __init__(self, url: str, token: str) -> None:
        self.http = httpx.Client(base_url=url, headers={"Authorization": f"Bearer {token}"}, timeout=60)
        self.sid = ""
        self.lanes: dict[str, list] = {}

    def get(self, path: str) -> dict:
        r = self.http.get(path)
        return r.json() if r.status_code == 200 else {}

    def session(self) -> str:
        self.sid = until(lambda: self.http.post("/v1/sessions").json().get("session"), "a session asked for")
        until(lambda: self.get(f"/v1/sessions/{self.sid}").get("ready"), "the session")
        return self.sid

    def _lane(self, kind: str) -> list:
        if kind not in self.lanes:
            import secrets
            lane, at = secrets.token_hex(16), []

            def reserve() -> list | None:
                v = self.get(f"/v1/sessions/{self.sid}/lanes")
                at[:] = at or [v["next_seq"]]  # a repeat names the number first asked for
                r = self.http.put(f"/v1/sessions/{self.sid}/lanes/{lane}",
                                  json={"at": at[0], "generation": v["generation"], "kind": kind})
                return [lane, r.json()["from"]] if r.status_code == 200 else None
            self.lanes[kind] = until(reserve, "a lane")
        return self.lanes[kind]

    def send(self, op: str, **body: Any) -> Callable[[], dict]:
        """Sends one request; the answer reads its status."""
        kind = "control" if op in ("respond", "stop", "close", "end") else "work"
        lane = self._lane(kind)
        seq, lane[1] = lane[1], lane[1] + 1

        def post() -> bool:
            g = self.get(f"/v1/sessions/{self.sid}/lanes")["generation"]
            return self.http.post(f"/v1/sessions/{self.sid}/requests",
                                  json={"op": op, "lane": lane[0], "seq": seq, "generation": g, **body}).status_code == 202
        until(post, f"{op} sent")
        return lambda: self.get(f"/v1/sessions/{self.sid}/lanes/{lane[0]}/requests/{seq}")

    def ask(self, op: str, timeout: float = 90, **body: Any) -> Any:
        status = self.send(op, **body)
        return until(lambda: (s := status()).get("status") == "done" and s, f"{op} answered", timeout)["result"]

    def open(self) -> str:
        return self.ask("open")["ok"]["conversation"]

    def prompt(self) -> dict:
        return until(lambda: next((p for p in self.get(f"/v1/sessions/{self.sid}/prompts").get("prompts", [])
                                   if p["status"] == "pending"), None), "a prompt")

    def say(self, conversation: str, text: str, answer: str | None = None) -> Any:
        """A message and its answer; ``answer``: what the person replies to the question it raises."""
        status = self.send("message", conversation=conversation, text=text)
        if answer is not None:
            self.send("respond", prompt=self.prompt()["prompt"], answer=answer)
        return until(lambda: (s := status()).get("status") == "done" and s, "an answer")["result"]
