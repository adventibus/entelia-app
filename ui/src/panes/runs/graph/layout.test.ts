// Recorded from a real 0.0.1 engine: job-1 (quickstart:total, waiting on a person's task) and sup-1
// (demo:supervisor with nested workers and helpers, finished).
import { describe, expect, test } from "vitest";
import type { EngineEvent, RunAgent, RunDetail, StateDecl } from "../../../api/types";
import { layoutAgent, layoutRun, shortId, stateOrder, takenOf, type Declared } from "./layout";
import agents from "./fixtures/agents.json";
import jobRun from "./fixtures/job-1.run.json";
import jobSteps from "./fixtures/job-1.steps.json";
import supRun from "./fixtures/sup-1.run.json";
import supSteps from "./fixtures/sup-1.steps.json";

const measure = (s: string) => s.length * 7.2;
const declared = (definition: string): Declared | undefined => {
  const row = agents.find((a) => `${a.name}@${a.version}` === definition);
  return row?.graph && row.start ? { start: row.start, states: row.graph as unknown as Record<string, StateDecl> } : undefined;
};

function layout(run: unknown, steps: unknown, maxWidth = 2400) {
  return layoutRun((run as RunDetail).agents, declared, steps as EngineEvent[], maxWidth, measure);
}

const edgeKeys = (edges: { from: string; to: string }[]) => edges.map((e) => `${e.from}>${e.to}`);

describe("job-1 (waiting on a task in multiply)", () => {
  const L = layout(jobRun, jobSteps);
  const root = L.boxes.get("job-1")!;

  test("states follow the declared graph from the start, then the terminals it may reach", () => {
    expect([...root.nodes.keys()]).toEqual(["split", "gather", "scale", "multiply", "finish"]);
    const xs = [...root.nodes.values()].map((n) => n.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  test("every declared edge is drawn; taken ones carry their count", () => {
    expect(edgeKeys(root.edges)).toEqual(["split>gather", "gather>scale", "scale>multiply", "multiply>finish"]);
    const counts = Object.fromEntries(root.edges.map((e) => [`${e.from}>${e.to}`, e.count]));
    expect(counts).toEqual({ "split>gather": 1, "gather>scale": 1, "scale>multiply": 1, "multiply>finish": 0 });
    expect(root.edges.every((e) => e.declared && e.route === "next")).toBe(true);
  });

  test("it is in multiply and waits on its open promise", () => {
    expect(root.current).toBe("multiply");
    expect(root.ended).toBe(false);
    expect(root.waits).toEqual([{ label: "factor", open: 1 }]);
  });

  test("finished children end at finish, in a row under the parent", () => {
    const kids = ["job-1/0.1", "job-1/0.2"].map((id) => L.boxes.get(id)!);
    for (const k of kids) {
      expect(k.y).toBeGreaterThanOrEqual(root.y + root.height);
      expect(k.current).toBe("finish");
      expect(k.edges.find((e) => e.to === "finish")?.count).toBe(1);
      expect(k.waits).toEqual([]);
    }
    expect(new Set(kids.map((k) => k.y)).size).toBe(1);
    expect(shortId(kids[0]!.agent)).toBe("0.1");
  });
});

describe("sup-1 (a supervisor that looped and finished)", () => {
  const L = layout(supRun, supSteps);
  const root = L.boxes.get("sup-1")!;

  test("a loop is a backward edge, counted", () => {
    const back = root.edges.find((e) => e.from === "decide" && e.to === "watch")!;
    expect(back).toMatchObject({ route: "back", count: 1, declared: true });
    expect(root.edges.find((e) => e.from === "watch" && e.to === "decide")?.count).toBe(2);
    expect(root.current).toBe("finish");
  });

  test("grandchildren sit under their own parent", () => {
    const worker = L.boxes.get("sup-1/0.1")!;
    const helper = L.boxes.get("sup-1/0.1/1.1")!;
    expect(helper.y).toBeGreaterThan(worker.y);
    expect(helper.x).toBeGreaterThan(worker.x);
    expect(L.boxes.size).toBe(5);
  });

  test("children wrap into more rows in a narrow graph", () => {
    const narrow = layout(supRun, supSteps, 500);
    const ys = new Set(["sup-1/0.1", "sup-1/0.2"].map((id) => narrow.boxes.get(id)!.y));
    expect(ys.size).toBe(2);
  });
});

test("forward skips arc over, loops arc under, and the box makes room for both", () => {
  const states = { a: { to: ["b", "c"], uses: {} }, b: { to: ["a", "c"], uses: {} }, c: { to: ["finish", "c"], uses: {} } };
  const agent = { id: "r", parent: null, definition: "x@1", life: "active", state: "b", pending: false, open: [], labels: {} } as unknown as RunAgent;
  const box = layoutAgent(agent, { start: "a", states }, [], measure);
  const route = Object.fromEntries(box.edges.map((e) => [`${e.from}>${e.to}`, e.route]));
  expect(route).toMatchObject({ "a>b": "next", "a>c": "over", "b>a": "back", "c>c": "back", "c>finish": "next" });
  expect(box.rowY).toBeGreaterThan(36 + 18);
  expect(box.height).toBeGreaterThan(box.rowY + 32 + 18);
});

test("the timeline's finish and fail actions go to the terminals", () => {
  const ev = (from: string, to: string, action: string) => ({ kind: "step.committed", detail: { agent: "r", from, to, action } }) as unknown as EngineEvent;
  expect(takenOf("r", [ev("a", "b", "go"), ev("b", "b", "finish"), ev("x", "x", "fail")])).toEqual([
    { from: "a", to: "b" },
    { from: "b", to: "finish" },
    { from: "x", to: "fail" },
  ]);
});

test("without a definition, the states the timeline names still get nodes", () => {
  expect(stateOrder(undefined, ["legacy", "finish", "legacy"])).toEqual(["legacy"]);
  expect(stateOrder({ start: "a", states: { z: { to: [], uses: {} }, a: { to: ["finish"], uses: {} } } })).toEqual(["a", "z"]);
});
