// The event store: an event marks what it changes stale, the open run's timeline takes it directly, and
// only what the current route shows is fetched again.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EngineEvent } from "../api/types";
import { useData } from "./data";
import { applyEvents, engineRestarted } from "./sync";

const ev = (seq: number, kind: string, run: string, detail: Record<string, unknown> = {}) => ({ seq, kind, run, at: 0, time: "", detail }) as EngineEvent;
let fetched: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  fetched = [];
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return new Response(JSON.stringify(url.startsWith("api/runs/job-1") && !url.includes("/promises") ? { id: "job-1", agents: [], attention: [], definitions: [] } : { items: [], next: null }), { status: 200 });
  });
  location.hash = "#/runs/job-1";
  useData.setState({ caps: null, runDetail: { "job-1": { run: null, promises: [], steps: [ev(1, "run.started", "job-1")], invocations: [] } } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("events of the open run join its timeline; stale keys the route shows reload once, coalesced", async () => {
  applyEvents([ev(2, "step.committed", "job-1", { agent: "job-1" }), ev(3, "lease.step", "job-1"), ev(4, "step.fault", "job-1")]);
  applyEvents([ev(5, "step.committed", "other")]);
  expect(fetched).toEqual([]);
  await vi.advanceTimersByTimeAsync(300);
  expect(useData.getState().runDetail["job-1"]!.steps.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
  expect(fetched.filter((u) => u === "api/runs/job-1")).toHaveLength(1);
  expect(fetched).toEqual(expect.arrayContaining(["api/runs?limit=500", "api/runs?status=attention", "api/runs/job-1/promises"]));
  // The other run is not open: its detail is not fetched, and nothing becomes its timeline.
  expect(fetched.some((u) => u.includes("other"))).toBe(false);
  expect(useData.getState().runDetail.other).toBeUndefined();
});

test("bookkeeping events alone fetch nothing", async () => {
  applyEvents([ev(6, "lease.invoke", "job-1")]);
  await vi.advanceTimersByTimeAsync(300);
  expect(fetched).toEqual([]);
});

test("events of the open run that arrive before its first load are kept", async () => {
  location.hash = "#/runs/new-1";
  useData.setState({ runDetail: {} });
  applyEvents([ev(10, "run.started", "new-1"), ev(11, "step.committed", "new-1"), ev(12, "step.committed", "elsewhere")]);
  await vi.advanceTimersByTimeAsync(300);
  expect(useData.getState().runDetail["new-1"]?.steps.map((e) => e.seq)).toEqual([10, 11]);
  expect(useData.getState().runDetail.elsewhere).toBeUndefined();
});

test("a restarted engine is noticed by its uptime, name or version", () => {
  const h = (uptime: number, version = "0.0.1") => ({ ok: true, engine: "entelia-engine", version, uptime });
  expect(engineRestarted(null, h(1))).toBe(false);
  expect(engineRestarted(h(10), h(15))).toBe(false);
  expect(engineRestarted(h(100), h(2))).toBe(true);
  expect(engineRestarted(h(10), h(15, "0.0.6"))).toBe(true);
});
