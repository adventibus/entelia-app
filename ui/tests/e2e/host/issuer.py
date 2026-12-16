"""A small OpenID Connect issuer for the tests: Authorization Code with PKCE (S256 required), a
public client, RS256 ID tokens, rotating refresh tokens. The gateway's own ``Oidc`` verifies what it
issues. The person is whoever the test names (``person``); there is no password page."""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

CLIENT = "entelia-ui"


class Issuer:
    def __init__(self, port: int, redirect: str) -> None:
        self.person: str | None = "alice"  # None: the person refuses
        self.ttl = 600
        self.refresh = True
        self.log: list[str] = []
        self.codes: dict[str, dict] = {}
        self.refreshes: dict[str, str] = {}
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        issuer = self

        def token(sub: str, nonce: str | None) -> dict:
            now = int(time.time())
            claims = {"iss": self.url, "aud": CLIENT, "sub": f"id-{sub}", "preferred_username": sub, "iat": now,
                      "exp": now + self.ttl, **({"nonce": nonce} if nonce else {})}
            out = {"token_type": "Bearer", "access_token": secrets.token_hex(8), "expires_in": self.ttl,
                   "id_token": jwt.encode(claims, key, algorithm="RS256", headers={"kid": "k1"})}
            if self.refresh:
                out["refresh_token"] = secrets.token_hex(16)
                self.refreshes[out["refresh_token"]] = sub
            return out

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:
                pass

            def out(self, status: int, body: dict, **headers: str) -> None:
                raw = json.dumps(body).encode()
                self.send_response(status)
                for k, v in {"Content-Type": "application/json", "Content-Length": str(len(raw)),
                             "Access-Control-Allow-Origin": urlsplit(redirect)._replace(path="").geturl(), **headers}.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self) -> None:  # noqa: N802
                u = urlsplit(self.path)
                if u.path == "/.well-known/openid-configuration":
                    return self.out(200, {"issuer": issuer.url, "authorization_endpoint": f"{issuer.url}/auth",
                                          "token_endpoint": f"{issuer.url}/token", "jwks_uri": f"{issuer.url}/keys"})
                if u.path == "/keys":
                    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
                    return self.out(200, {"keys": [{**jwk, "kid": "k1", "use": "sig", "alg": "RS256"}]})
                if u.path == "/auth":
                    q = {k: v[0] for k, v in parse_qs(u.query).items()}
                    issuer.log.append("auth")
                    bad = q.get("client_id") != CLIENT or q.get("redirect_uri") != redirect or q.get("response_type") != "code" \
                        or q.get("code_challenge_method") != "S256" or not q.get("code_challenge") or "openid" not in q.get("scope", "").split()
                    if bad:
                        return self.out(400, {"error": "invalid_request"})
                    if issuer.person is None:
                        answer = {"error": "access_denied", "state": q["state"]}
                    else:
                        code = secrets.token_hex(16)
                        issuer.codes[code] = {"sub": issuer.person, **q}
                        answer = {"code": code, "state": q["state"]}
                    return self.out(302, {}, Location=f"{redirect}?{urlencode(answer)}")
                return self.out(404, {})

            def do_POST(self) -> None:  # noqa: N802
                q = {k: v[0] for k, v in parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode()).items()}
                issuer.log.append(q.get("grant_type", "?"))
                if q.get("grant_type") == "authorization_code":
                    asked = issuer.codes.pop(q.get("code", ""), None)
                    digest = base64.urlsafe_b64encode(hashlib.sha256(q.get("code_verifier", "").encode()).digest()).rstrip(b"=").decode()
                    if asked is None or digest != asked["code_challenge"] or q.get("redirect_uri") != redirect or q.get("client_id") != CLIENT:
                        return self.out(400, {"error": "invalid_grant"})
                    return self.out(200, token(asked["sub"], asked.get("nonce")))
                if q.get("grant_type") == "refresh_token":
                    sub = issuer.refreshes.pop(q.get("refresh_token", ""), None)  # one use
                    if sub is None or not issuer.refresh:
                        return self.out(400, {"error": "invalid_grant"})
                    return self.out(200, token(sub, None))
                return self.out(400, {"error": "unsupported_grant_type"})

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
