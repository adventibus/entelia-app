import { expect, test } from "vitest";
import { faultSummary, needsItems } from "./needs";
import type { Invocation, RunSummary, Task } from "../api/types";

test("tasks first, then unknown calls (blocked before observed), then faults", () => {
  const task = { id: "job-1/2.1", run: "job-1", agent: "job-1", question: "?", schema: null, default: null } as Task;
  const call = (id: string, promise: string, status = "unknown") => ({ id, run: id.split("/")[0], status, promise }) as Invocation;
  const run = {
    id: "flaky-1",
    status: "attention",
    attention: [{ kind: "fault", agent: "flaky-1", fault: { step: 0, ep: 1, kind: "fault", reason: "RuntimeError: x\n  File" } }],
  } as RunSummary;
  const items = needsItems([task], [call("pay-2/0.1", "unknown"), call("pay-1/0.1", "pending"), call("x/0.1", "ok", "done_ok")], [run]);
  expect(items.map((i) => i.id)).toEqual(["job-1/2.1", "pay-1/0.1", "pay-2/0.1", "fault:flaky-1"]);
  expect(items.map((i) => i.run)).toEqual(["job-1", "pay-1", "pay-2", "flaky-1"]);
});

test("nothing loaded yet is an empty queue", () => {
  expect(needsItems(null, null, null)).toEqual([]);
});

test("a fault reads as its first line", () => {
  expect(faultSummary("RuntimeError: the first run breaks\n  File \"x.py\", line 1\n")).toBe("RuntimeError: the first run breaks");
  expect(faultSummary("")).toBe("The step failed.");
});
