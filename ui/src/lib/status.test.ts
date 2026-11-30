import { describe, expect, test } from "vitest";
import { agentEnd, agentEnded, agentStatus, callStatus, definitionStatus, processStatus, promiseStatus, runGroup, runStatus } from "./status";
import type { Attention, How, Life, RunStatus } from "../api/types";

const fault: Attention = { kind: "fault", agent: "r", fault: { step: 0, ep: 1, kind: "fault", reason: "boom" } };
const run = (status: RunStatus, attention: Attention[] = []) => ({ status, attention });

describe("runStatus follows the engine's status and attention", () => {
  test.each([
    [run("attention", [{ kind: "task", invocation: "r/2.1" }]), "Needs you", "waiting"],
    [run("attention", [{ kind: "unknown", invocation: "r/0.1" }]), "Needs you", "waiting"],
    [run("attention", [fault]), "Faulted", "danger"],
    [run("attention", [fault, { kind: "task", invocation: "r/2.1" }]), "Needs you", "waiting"],
    [run("running"), "Running", "success"],
    [run("stopped"), "Paused", "neutral"],
    [run("done"), "Finished", "neutral"],
    [run("failed"), "Failed", "danger"],
    [run("ended"), "Terminated", "neutral"],
  ])("%o → %s", (row, word, tone) => {
    expect(runStatus(row)).toMatchObject({ word, tone });
  });

  test("groups", () => {
    expect(runGroup(run("attention", [fault]))).toBe("needs");
    expect(runGroup(run("running"))).toBe("running");
    expect(runGroup(run("stopped"))).toBe("paused");
    expect(runGroup(run("done", [{ kind: "unknown", invocation: "r/0.1" }]))).toBe("finished");
    expect(runGroup(run("ended"))).toBe("finished");
  });
});

test("agents: life and how, as the engine derives a run's status; then a person; then pending", () => {
  const ag = (life: Life, how: How = "none", pending = false) => ({ life, how, pending });
  expect(agentStatus(ag("done", "finish"))).toEqual({ word: "Finished", tone: "neutral" });
  expect(agentStatus(ag("done", "fail"))).toEqual({ word: "Failed", tone: "danger" });
  expect(agentStatus(ag("done", "signal"))).toEqual({ word: "Terminated", tone: "neutral" });
  expect(agentStatus(ag("killed", "signal"))).toEqual({ word: "Terminated", tone: "neutral" });
  expect(agentStatus(ag("faulted"))).toEqual({ word: "Faulted", tone: "danger" });
  expect(agentStatus(ag("active", "none", true), true)).toEqual({ word: "Needs you", tone: "waiting" });
  expect(agentStatus(ag("active", "none", true))).toEqual({ word: "Waiting", tone: "neutral" });
  expect(agentStatus(ag("active"))).toEqual({ word: "Running", tone: "success" });
  expect(agentStatus(ag("stopped")).word).toBe("Paused");
  expect(agentStatus(ag("absent")).word).toBe("Not started");
  expect([agentEnded(ag("killed")), agentEnded(ag("done", "fail")), agentEnded(ag("terminating"))]).toEqual([true, true, false]);
  expect([agentEnd(ag("done", "finish")), agentEnd(ag("done", "fail")), agentEnd(ag("done", "signal")), agentEnd(ag("killed", "signal")), agentEnd(ag("active"))]).toEqual([
    "finish",
    "fail",
    "terminated",
    "terminated",
    null,
  ]);
});

test("promises and journal records", () => {
  expect(promiseStatus("pending")).toMatchObject({ word: "Pending", hollow: true });
  expect(promiseStatus("unknown").tone).toBe("waiting");
  expect(callStatus("done_ok")).toEqual({ word: "Done", tone: "neutral" });
  expect(callStatus("done_fail").tone).toBe("danger");
  expect(callStatus("unknown")).toEqual({ word: "Unknown", tone: "waiting" });
  expect(callStatus("decided", "fail").word).toBe("Decided: failed");
  expect(callStatus("something_new").word).toBe("something new");
});

test("processes", () => {
  expect(processStatus({ status: "running" }).tone).toBe("success");
  expect(processStatus({ status: "exited" })).toEqual({ word: "Exited", tone: "danger" });
  expect(processStatus({ status: "stopped" })).toEqual({ word: "Stopped", tone: "neutral" });
});

test("definitions: served is grey, never green; no worker is hollow", () => {
  expect(definitionStatus({ lifecycle: "active", served_by: ["s1"] })).toEqual({ word: "Served", tone: "neutral" });
  expect(definitionStatus({ lifecycle: "active", served_by: [] })).toEqual({ word: "No worker", tone: "neutral", hollow: true });
  expect(definitionStatus({ lifecycle: "active", served_by: [] }, true).word).toBe("Served");
  expect(definitionStatus({ lifecycle: "deprecated", served_by: ["s1"] }).word).toBe("Deprecated");
  expect(definitionStatus({ lifecycle: "retired", served_by: [] }).word).toBe("Disabled");
});
