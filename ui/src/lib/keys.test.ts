import { describe, expect, test } from "vitest";
import { runDefinitions, splitRef, staleKeys, timedKeys, wantedKeys } from "./keys";
import type { EngineEvent, RunDetail } from "../api/types";

const ev = (kind: string, run = "job-1", detail: Record<string, unknown> = {}) => ({ seq: 1, kind, run, at: 0, time: "", detail }) as EngineEvent;
const none = { managed: false, workspaces: false, tokens: false, runtimeConfig: false };

describe("what a route loads", () => {
  test("an open run: its detail, promises, timeline and its agents' definitions", () => {
    const keys = wantedKeys({ pane: "runs", id: "job-1" }, { ...none, runDefinitions: ["quickstart:total@1.0.0"] });
    expect(keys).toEqual(expect.arrayContaining(["runs", "tasks", "run:job-1", "promises:job-1", "steps:job-1", "def:agent:quickstart:total@1.0.0"]));
    expect(keys).not.toContain("calls:job-1");
    expect(wantedKeys({ pane: "runs", id: "job-1", view: "calls" }, none)).toContain("calls:job-1");
  });

  test("capabilities gate what does not exist in API v1", () => {
    expect(wantedKeys({ pane: "workspaces" }, none)).not.toContain("workspaces");
    expect(wantedKeys({ pane: "settings" }, none)).not.toContain("tokens");
    expect(wantedKeys({ pane: "workers", id: "w" }, none)).not.toContain("processes");
    expect(wantedKeys({ pane: "workers", id: "w" }, { ...none, managed: true })).toEqual(expect.arrayContaining(["processes", "logs:w"]));
  });

  test("only lists no event announces are reloaded on a timer", () => {
    expect(timedKeys(["runs", "workers", "processes", "logs:w", "run:x"])).toEqual(["workers", "processes", "logs:w"]);
  });
});

describe("what an event makes stale", () => {
  test("bookkeeping changes no list", () => {
    expect(staleKeys(ev("lease.step"))).toEqual([]);
    expect(staleKeys(ev("agent.activated"))).toEqual(["run:job-1"]);
  });
  test("a commit changes the run, not its status; status changes reach the run lists", () => {
    expect(staleKeys(ev("step.committed"))).toEqual(["run:job-1", "promises:job-1"]);
    for (const kind of ["run.started", "run.ended", "step.fault", "step.invalid", "signal.received", "agent.changed"]) {
      expect(staleKeys(ev(kind)), kind).toEqual(["runs", "attention", "run:job-1", "promises:job-1"]);
    }
    expect(staleKeys(ev("agent.ended"))).not.toContain("runs");
  });
  test("tasks and unknown calls reach Needs You", () => {
    expect(staleKeys(ev("task.opened"))).toEqual(expect.arrayContaining(["tasks", "attention", "calls:job-1"]));
    expect(staleKeys(ev("invocation.lost"))).toEqual(expect.arrayContaining(["unknown", "attention"]));
    expect(staleKeys(ev("invocation.reported"))).not.toContain("unknown");
  });
  test("definitions", () => {
    expect(staleKeys(ev("definition.published", ""))).toEqual(["agents", "effects"]);
  });
});

test("definitions of a run and name@version", () => {
  const run = { definitions: ["b@1"], agents: [{ definition: "a@2" }, { definition: "b@1" }] } as unknown as RunDetail;
  expect(runDefinitions(run)).toEqual(["a@2", "b@1"]);
  expect(splitRef("quickstart:total@1.0.0")).toEqual({ name: "quickstart:total", version: "1.0.0" });
});
