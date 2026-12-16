"""The app's web host: the UI bundle, the User API and, in a local installation, the settings API, on
one origin (docs/plans/mvp.md §2). It extends SEL's gateway server; the User API is the gateway's own."""

from __future__ import annotations

import hmac
import json
import mimetypes
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

from entelia_session.gateway import Gateway

LOCAL_HOSTS = ("127.0.0.1", "localhost")


class Local:
    """What a local installation answers besides: its status and its settings."""

    def __init__(self, token: str, status: Callable[[], dict], read: Callable[[], dict],
                 change: Callable[[dict], tuple[int, dict]]) -> None:
        self.token, self.status, self.read, self.change = token, status, read, change


def policy_header(issuer: str | None) -> str:
    origin = "{0.scheme}://{0.netloc}".format(urlsplit(issuer)) if issuer else ""
    return ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
            f"img-src 'self' blob: data:; connect-src 'self' {origin}; form-action 'self' {origin}; "
            "base-uri 'none'; frame-ancestors 'none'")


def serve(gateway: Gateway, ui: Path, config: dict[str, Any], host: str, port: int,
          local: Local | None = None, ready: Callable[[], bool] = lambda: True) -> ThreadingHTTPServer:
    """The server, bound and not yet serving. ``config`` is ``/config.json``'s answer; ``ready``
    answers ``/readyz`` (``/healthz``: this process answers)."""
    files = {"/" + p.relative_to(ui).as_posix(): p for p in ui.rglob("*") if p.is_file()}  # only these are served
    index = files.get("/index.html")
    if index is None:
        raise FileNotFoundError(f"no UI bundle in {ui}")
    csp = policy_header(config["auth"].get("issuer"))
    http = gateway.server(host, port)
    base = http.RequestHandlerClass

    class Handler(base):  # type: ignore[misc, valid-type]
        def end_headers(self) -> None:
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            super().end_headers()

        def _do(self, method: str) -> None:
            if local is not None and not self._own_origin():
                return self._refuse(403, "another origin")
            path = self.path.partition("?")[0]
            if path.startswith("/v1/"):
                return super()._do(method)
            if path == "/healthz":
                return self._send(200, "text/plain; charset=utf-8", b"ok\n", "no-store")
            if path == "/readyz":
                return self._send(*((200, "text/plain", b"ready\n") if ready() else (503, "text/plain", b"starting\n")), "no-store")
            if path == "/config.json":
                return self._json(200, config)
            if path.startswith("/local/") and local is not None:
                return self._local(method, path)
            if method != "GET" or path.startswith("/local/"):
                return self._refuse(404, "not_found")
            # the UI names its views by paths of its own: any other path is its first page
            p = files.get(path, index)
            kind = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
            hashed = path.startswith("/assets/") and p is not index  # named by its content
            self._send(200, kind + ("; charset=utf-8" if kind.startswith("text/") or "javascript" in kind else ""),
                       p.read_bytes(), "public, max-age=31536000, immutable" if hashed else "no-cache")

        def _own_origin(self) -> bool:
            """A local installation answers only for its own address, so that another web page (by a
            rebound name, or directly) reaches nothing."""
            mine = {f"{h}:{self.server.server_address[1]}" for h in LOCAL_HOSTS}
            origin = self.headers.get("Origin")
            return self.headers.get("Host") in mine and (origin is None or origin in {f"http://{m}" for m in mine})

        def _local(self, method: str, path: str) -> None:
            given = self.headers.get("Authorization", "").removeprefix("Bearer ")
            if not hmac.compare_digest(given.encode(), local.token.encode()):
                return self._refuse(401, "unauthorized")
            if (method, path) == ("GET", "/local/status"):
                return self._json(200, local.status())
            if (method, path) == ("GET", "/local/settings"):
                return self._json(200, local.read())
            if (method, path) == ("PUT", "/local/settings"):
                try:
                    n = int(self.headers.get("Content-Length") or 0)
                    body = json.loads(self.rfile.read(n)) if 0 < n <= 1 << 20 else None
                except ValueError:
                    body = None
                return self._json(*local.change(body)) if isinstance(body, dict) else self._refuse(400, "bad_body")
            self._refuse(404, "not_found")

        def _json(self, status: int, out: dict) -> None:
            self._send(status, "application/json", json.dumps(out).encode(), "no-store")

        def _refuse(self, status: int, why: str) -> None:
            self.close_connection = True  # a body may be unread
            self._json(status, {"error": why})

        def _send(self, status: int, kind: str, body: bytes, cache: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            self.send_header("Content-Security-Policy", csp)
            self.end_headers()
            self.wfile.write(body)

    http.RequestHandlerClass = Handler
    http.daemon_threads = True
    return http
