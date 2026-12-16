"""The system's Model executor names the model ``default`` of the driver ``deployment``; this adapter
is that driver: it passes each request to the model the deployment has chosen (``model_binding``).
Changing the choice changes no state. With none chosen, SEL finds no service ``default`` and the
request waits. What the model last answered, or why it did not, is kept for the settings screen
(``model_state_file``): a wrong address is otherwise only a conversation that waits."""

from __future__ import annotations

import importlib
import json
from pathlib import Path
from typing import Any, Callable

from entelia_model.targets import DRIVERS

from .config import write


class Configured:
    def __init__(self, cfg: dict[str, Any], connection: dict[str, Any]) -> None:
        binding = cfg["model_binding"]
        module, _, name = DRIVERS[binding["driver"]].partition(":")
        self.model = binding["model"]
        self.backend = getattr(importlib.import_module(module), name)(cfg, connection)
        self.state_file = Path(cfg["model_state_file"])
        self.said: str | None = None
        if hasattr(self.backend, "infer_stream"):  # SEL streams through an adapter that has it
            self.infer_stream = lambda model, request, on_delta: self._ask(
                lambda: self.backend.infer_stream(self.model, request, on_delta))

    def infer(self, model: str, request: dict) -> dict:
        return self._ask(lambda: self.backend.infer(self.model, request))

    def _ask(self, infer: Callable[[], dict]) -> dict:
        try:
            out = infer()
        except Exception as e:
            self._say({"error": f"{type(e).__name__}: {e}"[:500]})
            raise
        self._say({"ok": True})
        return out

    def _say(self, state: dict) -> None:
        text = json.dumps(state)
        if text != self.said:
            write(self.state_file, text)
            self.said = text
