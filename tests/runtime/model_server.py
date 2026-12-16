"""An OpenAI-compatible model for the tests: ``call <tool> <json>`` in the last user message calls that
tool, once; then it answers with the tool's result. Any other message is answered ``you said: …``."""

from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Model:
    def __init__(self, host: str = "127.0.0.1") -> None:
        self.keys: list[str | None] = []
        self.tools: list[str] = []
        model = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802
                req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                model.keys.append(self.headers.get("Authorization"))
                model.tools = [t["function"]["name"] for t in req.get("tools") or []]
                last = req["messages"][-1]
                text = last["content"] if isinstance(last["content"], str) else json.dumps(last["content"])
                if last["role"] == "user" and text.startswith("call "):
                    _, name, args = text.split(" ", 2)
                    delta = {"tool_calls": [{"index": 0, "id": "c1", "type": "function",
                                             "function": {"name": name, "arguments": args}}]}
                    reason = "tool_calls"
                else:
                    delta, reason = {"content": ("result: " if last["role"] == "tool" else "you said: ") + text}, "stop"
                if req.get("stream"):
                    chunks = [{"choices": [{"index": 0, "delta": delta, "finish_reason": None}]},
                              {"choices": [{"index": 0, "delta": {}, "finish_reason": reason}]}]
                    raw = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks).encode() + b"data: [DONE]\n\n"
                    kind = "text/event-stream"
                else:
                    raw, kind = json.dumps({"choices": [{"index": 0, "finish_reason": reason,
                                                         "message": {"role": "assistant", "content": None, **delta}}]}).encode(), \
                        "application/json"
                self.send_response(200)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *a: object) -> None:
                pass

        self.http = ThreadingHTTPServer((host, 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}/v1"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
