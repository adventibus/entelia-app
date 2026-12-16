"""A test-only host of the UI bundle: what docs/plans/mvp.md §2 says the UI's host does, without its
checks. The product's host is ``entelia_local.web``; never ship this one."""

from __future__ import annotations

import http.client
import json
import mimetypes
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit


def csp(*connect: str) -> str:
    return ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; "
            f"connect-src {' '.join([chr(39) + 'self' + chr(39), *connect])}; base-uri 'none'; form-action 'none'; "
            "frame-ancestors 'none'")


class Web:
    """One origin: ``/config.json``, ``/v1`` (proxied to the gateway), ``/local`` and the bundle."""

    def __init__(self, dist: Path, port: int, gateway: Callable[[], str], config: dict,
                 local: Callable[[str, str, dict | None, str | None], tuple[int, dict]] | None = None,
                 control: Callable[[str, dict], Any] | None = None, connect: tuple[str, ...] = ()) -> None:
        web = self
        self.down = False  # a lost connection: every request is cut off

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:
                pass

            def reply(self, status: int, raw: bytes, kind: str, **headers: str) -> None:
                self.send_response(status)
                for k, v in {"Content-Type": kind, "Content-Length": str(len(raw)), "Content-Security-Policy": csp(*connect),
                             "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", **headers}.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(raw)

            def json(self, status: int, out: Any) -> None:
                self.reply(status, json.dumps(out).encode(), "application/json")

            def serve(self) -> None:
                path = urlsplit(self.path).path
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                if path.startswith("/__test/") and control is not None:
                    return self.json(200, control(path[len("/__test/"):], json.loads(body or b"{}")))
                if web.down:
                    self.close_connection = True
                    self.connection.close()
                    return None
                if path == "/config.json":
                    return self.json(200, config)
                if path.startswith("/v1/"):
                    return self.proxy(body)
                if path.startswith("/local/"):
                    if local is None:
                        return self.json(404, {"error": "not_found"})
                    auth = self.headers.get("Authorization", "").removeprefix("Bearer ")
                    return self.json(*local(self.command, path, json.loads(body) if body else None, auth))
                file = (dist / path.lstrip("/")).resolve()
                if not file.is_relative_to(dist.resolve()) or not file.is_file():
                    file = dist / "index.html"
                return self.reply(200, file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

            def proxy(self, body: bytes) -> None:
                u = urlsplit(gateway())
                c = http.client.HTTPConnection(u.hostname or "", u.port, timeout=70)
                try:
                    c.request(self.command, self.path, body or None,
                              {k: v for k, v in self.headers.items() if k.lower() in ("authorization", "content-type")})
                    r = c.getresponse()
                    raw = r.read()
                except OSError:
                    return self.json(502, {"error": "gateway_unreachable"})
                finally:
                    c.close()
                extra = {"Retry-After": r.getheader("Retry-After", "")} if r.getheader("Retry-After") else {}
                return self.reply(r.status, raw, r.getheader("Content-Type", "application/json"), **extra)

            do_GET = do_POST = do_PUT = serve

        class Server(ThreadingHTTPServer):
            daemon_threads = True

            def handle_error(self, *args: Any) -> None:
                pass  # a browser that left

        self.server = Server(("127.0.0.1", port), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self) -> None:
        self.server.shutdown()
