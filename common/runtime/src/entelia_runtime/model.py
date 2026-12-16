"""The system's Model executor names the model ``default`` of the driver ``deployment``; this adapter
is that driver: it passes each request to the model the deployment has chosen (``model_binding``).
Changing the choice changes no state. With none chosen, SEL finds no service ``default`` and the
request waits."""

from __future__ import annotations

import importlib
from typing import Any, Callable

from entelia_model.targets import DRIVERS


class Configured:
    def __init__(self, cfg: dict[str, Any], connection: dict[str, Any]) -> None:
        binding = cfg["model_binding"]
        module, _, name = DRIVERS[binding["driver"]].partition(":")
        self.model = binding["model"]
        self.backend = getattr(importlib.import_module(module), name)(cfg, connection)
        if hasattr(self.backend, "infer_stream"):  # SEL streams through an adapter that has it
            self.infer_stream = self._infer_stream

    def infer(self, model: str, request: dict) -> dict:
        return self.backend.infer(self.model, request)

    def _infer_stream(self, model: str, request: dict, on_delta: Callable[[str], None]) -> dict:
        return self.backend.infer_stream(self.model, request, on_delta)
