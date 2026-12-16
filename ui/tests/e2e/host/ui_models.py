"""Scripted models for the UI's end-to-end tests: what the person writes says what the model does.
The SEL tests' ``chat`` script, and what it lacks: Markdown, a question, a write (which the test
definition puts under approval), a plan, a subagent, and slow streaming."""

from __future__ import annotations

import posixpath
import time
from typing import Any, Callable

from entelia_model.protocol import result
from fixtures.model_backends import HeldModel
from fixtures.model_scripts import chat, last, summary, task_of, use

MARKDOWN = """## What I found

The folder has **two** files that matter. `plan.md` is the one to keep.

1. Read the plan
2. Check the numbers
   - totals
   - dates

| File | Lines | State |
|---|---:|---|
| plan.md | 3 | current |
| old.md | 120 | superseded |

```python
def total(rows: list[dict]) -> int:
    return sum(r["amount"] for r in rows)  # a long line to see how code scrolls inside its own box, not the page
```

> Nothing here was changed.

See [the guide](https://example.com/guide), not [this](javascript:alert(1)). <img src=x onerror=alert(1)> <b>raw</b>
![a picture](https://tracker.example/pixel.png)
"""


def script(request: dict) -> dict:
    if (s := summary(request)) is not None:
        return s
    text = task_of(request)
    tools = {t["name"] for t in request.get("tools", [])}
    m = request["messages"][-1]
    got = m["content"] if m["role"] == "tool" else None
    if text == "markdown":
        return result(MARKDOWN)
    if text.startswith("slow"):
        return result("The answer comes word by word, and is only yours once it is saved. " * 12)
    if text.startswith("ask "):
        if got is None:
            return use("ui__ask", {"question": text[4:]}, request)
        return result(f"You said: {got['ok']['answer']}" if "ok" in got else f"No answer: {got}")
    if text.startswith("write "):
        if got is None:
            return {**use("workspace__write", {"path": text[6:].strip(), "text": "written by the agent\n"}, request),
                    "text": "I will write the file now."}
        return result("Written." if "ok" in got else f"Not written: {got}")
    if text.startswith("plan "):
        path = text[5:].strip()
        if last(request, "plan__propose") is None:
            return use("plan__propose", {"steps": [{"tool": "workspace__write", "why": f"save the result in {path}"},
                                                   {"tool": "workspace__read", "why": "check what was saved"}]}, request)
        return result(f"The plan: {last(request, 'plan__propose')}")
    if text.startswith("delegate "):
        path = text[9:].strip()
        if got is None:
            return use("agent__delegate", {"task": f"read {path}", "prefix": posixpath.dirname(path),
                                           "tools": ["workspace__read"]}, request)
        return result(f"The subagent says: {got['ok']['text']}" if "ok" in got else f"It failed: {got}")
    if text == "tools":
        return result(", ".join(sorted(tools)))
    return chat(request)


SCRIPTS = {"ui": script}


class SlowModel(HeldModel):
    def infer_stream(self, model: str, request: dict, on_delta: Callable[[str], None]) -> dict:
        out = self.infer(model, request)
        text: Any = out.get("text") or ""
        words = text.split(" ")
        pause = 0.04 if task_of(request).startswith("slow") else 0.0
        for i in range(0, len(words), 2):
            on_delta(" ".join(words[i:i + 2]) + (" " if i + 2 < len(words) else ""))
            time.sleep(pause)
        return out
