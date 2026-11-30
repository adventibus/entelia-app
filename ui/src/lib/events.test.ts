import { expect, test } from "vitest";
import { describeEvent, eventAgent, isChange } from "./events";
import type { EngineEvent } from "../api/types";

const ev = (kind: string, detail: Record<string, unknown>, run = "job-1") => ({ seq: 1, kind, run, at: 0, time: "", detail }) as EngineEvent;

test("commits name the step, what it did and where it went", () => {
  expect(describeEvent(ev("step.committed", { agent: "job-1", step: 0, from: "split", to: "gather", action: "spawn", ids: ["job-1/0.1", "job-1/0.2"] }))).toEqual({
    title: "Step 0: spawned",
    detail: "split → gather · job-1/0.1, job-1/0.2",
  });
  expect(describeEvent(ev("step.committed", { step: 3, from: "done", to: "done", action: "finish", ids: [] })).detail).toBe("done");
});

test("faults read as their first line", () => {
  expect(describeEvent(ev("step.fault", { step: 0, reason: "RuntimeError: x\n  File …" })).detail).toBe("RuntimeError: x");
});

test("bookkeeping is not a change; the agent defaults to the run's root", () => {
  expect(isChange(ev("lease.step", {}))).toBe(false);
  expect(isChange(ev("agent.activated", {}))).toBe(false);
  expect(isChange(ev("step.pending", {}))).toBe(true);
  expect(eventAgent(ev("run.started", {}))).toBe("job-1");
  expect(eventAgent(ev("step.pending", { agent: "job-1/0.1" }))).toBe("job-1/0.1");
});
