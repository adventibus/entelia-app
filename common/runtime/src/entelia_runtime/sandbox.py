"""The system's Sandboxes name the driver ``deployment``; here it becomes the runtime the deployment
has chosen (``sandbox_runtime``). ``off`` refuses every run, before anything runs. There is no
fallback from one runtime to another."""

from __future__ import annotations

from typing import Any

from entelia_sandbox.attachment import NotAttachable


class Off:
    isolated = True

    def __init__(self, cfg: dict[str, Any]) -> None:
        pass

    def _refuse(self, *args: Any, **kw: Any) -> Any:
        raise NotAttachable("no sandbox is configured: commands cannot be run")

    run = ensure = exec = launch = _refuse

    def poll(self, rid: str, run: str, attached: dict) -> dict:
        return {"status": "unknown"}

    def cancel(self, rid: str, run: str) -> bool:
        return False

    def dispose(self, rid: str) -> bool:
        return True


def selected(cfg: dict[str, Any]) -> Any:
    from entelia_sandbox.runtimes import BwrapRuntime, ContainerRuntime, LocalRuntime
    return {"bwrap": BwrapRuntime, "container": ContainerRuntime, "process": LocalRuntime,
            "off": Off}[cfg.get("sandbox_runtime", "off")](cfg)
