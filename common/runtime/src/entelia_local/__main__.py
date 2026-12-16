"""``python -m entelia_local --home DIR --server BIN --definition FILE``: runs the local system until
SIGTERM or SIGINT. Prints one JSON line on stdout when ready — ``{"ready": true, "gateway": url}``
— or ``{"ready": false, "error": text}`` and exits 2 (settings) or 1 (anything else). The local
token is in ``DIR/local.token``; it is never printed."""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import threading
from pathlib import Path

from .runtime import Runtime, SettingsError


def watch_parent(pid: int, done: threading.Event) -> None:
    while not done.wait(1.0):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            done.set()
        except PermissionError:
            pass


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="entelia_local")
    ap.add_argument("--home", required=True, type=Path)
    ap.add_argument("--server", required=True, type=Path, help="the entelia-server binary")
    ap.add_argument("--definition", required=True, type=Path, help="the standard system definition")
    ap.add_argument("--gateway-port", type=int, default=0)
    ap.add_argument("--parent-pid", type=int, default=0,
                    help="stop when this process (the app) is gone: nothing outlives a crashed app")
    a = ap.parse_args(argv)
    rt = Runtime(a.home, a.server, a.definition, log=lambda s: print(json.dumps({"log": s}), flush=True))
    done = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: done.set())
    try:
        url = rt.start(a.gateway_port)
    except SettingsError as e:
        print(json.dumps({"ready": False, "error": str(e), "kind": "settings"}), flush=True)
        rt.stop()
        return 2
    except Exception as e:  # noqa: BLE001 — reported to the app, which shows it
        print(json.dumps({"ready": False, "error": f"{type(e).__name__}: {e}"}), flush=True)
        rt.stop()
        return 1
    print(json.dumps({"ready": True, "gateway": url}), flush=True)
    if a.parent_pid:
        threading.Thread(target=watch_parent, args=(a.parent_pid, done), daemon=True).start()
    done.wait()
    rt.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
