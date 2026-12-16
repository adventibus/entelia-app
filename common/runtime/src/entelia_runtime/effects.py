"""The effect ledger of a deployment (SEL ``docs/operations/restore.md``): its first file is made here,
and only when nothing can be missing from it. A ledger that is lost is never replaced by an empty one:
the tools then do nothing until the operator recovers it (``entelia-effects``)."""

from __future__ import annotations

import logging
import time
from pathlib import Path

import httpx

log = logging.getLogger("entelia_runtime")


def ensure(path: Path, namespace: str, engine_url: str, admin_token: str) -> str | None:
    """Makes the ledger of a system whose tools have never used one; returns why not, if it does not.
    Call it before the Workers of the tools start. The Engine is asked: its history was never
    restored, no Tool is bound to a ledger, and none has an open intent of one."""
    from entelia_std import effects, effects_admin
    if path.exists():
        return None
    head = effects.head_path(path)
    try:
        engine = effects_admin.Engine(engine_url, admin_token)
        point = engine.point()
        if point["generation"] != 0:
            return "the effect ledger is missing, and the system has been restored: recover the ledger"
        snapshot = engine.snapshot(point["journal_length"])
        if not head.exists():
            effects_admin.init(path, namespace, snapshot)
        elif effects_admin.tools_of(snapshot):
            return "the effect ledger is missing, and its head file is there: recover the ledger"
        else:  # its making was cut off before the file was in place: no tool has run
            head.unlink()
            effects_admin.init(path, namespace, snapshot)
    except effects_admin.Refused as e:
        return f"the effect ledger is missing: {e}"
    log.info("made the effect ledger %s", path)
    return None


def ensure_when_up(path: Path, namespace: str, engine_url: str, admin_token: Path) -> None:
    """``ensure``, once the Engine answers. Refused, the Workers start and invoke nothing."""
    while True:
        try:
            why = ensure(path, namespace, engine_url, admin_token.read_text().strip())
            return log.error("%s", why) if why else None
        except (httpx.TransportError, OSError) as e:
            log.warning("the Engine does not answer yet: %s", type(e).__name__)
            time.sleep(2)
