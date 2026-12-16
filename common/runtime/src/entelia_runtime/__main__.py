"""``entelia-runtime keys | engine | web | serve-worker <pool>``: one part of a server deployment
(``server``). ``entelia-runtime local``: the whole system on this machine, until SIGTERM or SIGINT. On stdout, one
JSON object a line: ``{"url": …}`` once (the app's address with the person's token: for the program
that started this one, not for a log), ``{"log": …}``, or ``{"error": …}`` and a non-zero exit."""

from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import threading
from pathlib import Path
from typing import Any

from .config import POOLS


def say(**what: Any) -> None:
    print(json.dumps(what), flush=True)


def local(a: argparse.Namespace) -> int:
    from .local import Busy, Supervisor
    s = Supervisor(a.home, a.server, a.definition, a.ui, log=lambda text: say(log=text))
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: s.stopping.set())
    try:
        say(url=s.start(a.port))
        if a.parent_pid:
            threading.Thread(target=_until_gone, args=(a.parent_pid, s.stopping), daemon=True).start()
        s.watch()
    except Busy as e:
        say(error=str(e), kind="busy")
        return 3
    except Exception as e:  # noqa: BLE001 — shown by the app
        say(error=f"{type(e).__name__}: {e}")
        return 1
    finally:
        s.stop()
    return 0


def server(a: argparse.Namespace) -> int:
    from . import server as parts
    return {"keys": parts.keys, "engine": parts.engine, "web": parts.web,
            "serve-worker": lambda: parts.serve_worker(a.pool)}[a.cmd]()


def _until_gone(pid: int, stopping: threading.Event) -> None:
    """Stops when the program that started this one is gone (the app crashed)."""
    while not stopping.wait(1.0):
        if os.getppid() != pid:
            stopping.set()


def worker(a: argparse.Namespace) -> int:
    """One Worker pool (``config.POOLS``): the SDK's Worker, without a log line for every poll."""
    import logging

    from entelia import worker_cli
    logging.getLogger("httpx").setLevel(logging.WARNING)
    worker_cli.main(["--packages", ",".join(POOLS[a.pool]), a.engine, str(a.token), str(a.config),
                     f"{a.pool}-{os.urandom(4).hex()}"])
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="entelia-runtime", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("local")
    p.add_argument("--home", required=True, type=Path)
    p.add_argument("--server", required=True, type=Path, help="the entelia-server binary")
    p.add_argument("--definition", required=True, type=Path, help="the standard system definition")
    p.add_argument("--ui", required=True, type=Path, help="the UI bundle's folder")
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--parent-pid", type=int, default=0, help="stop when this process is no longer the parent")
    p.set_defaults(run=local)
    w = sub.add_parser("worker")
    w.add_argument("pool", choices=sorted(POOLS))
    w.add_argument("engine", help="the Engine's URL")
    w.add_argument("token", type=Path, help="the file of its Worker token")
    w.add_argument("config", type=Path, help="worker.json")
    w.set_defaults(run=worker)
    for name in ("keys", "engine", "web", "serve-worker"):
        q = sub.add_parser(name)
        if name == "serve-worker":
            q.add_argument("pool", choices=sorted(POOLS))
        q.set_defaults(run=server)
    a = ap.parse_args(argv)
    return a.run(a)


if __name__ == "__main__":
    sys.exit(main())
