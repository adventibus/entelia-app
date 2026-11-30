import { expect, test } from "vitest";
import { declaredGraph, personAgents } from "./run";
import type { DefinitionDetail, DefinitionRow, PromiseRecord, RunDetail, Task } from "../api/types";

test("a person acts for the agent that owns the task or the unknown call", () => {
  const run = { id: "r", attention: [{ kind: "unknown", invocation: "r/0.1/0.1" }], agents: [] } as unknown as RunDetail;
  const tasks = [{ id: "r/2.1", run: "r", agent: "r" }, { id: "x/1.1", run: "x", agent: "x" }] as Task[];
  const promises = [{ id: "r/0.1/0.1", owner: "r/0.1" }] as PromiseRecord[];
  expect([...personAgents(run, tasks, promises)].sort()).toEqual(["r", "r/0.1"]);
});

test("a definition's own record wins over the registry row", () => {
  const states = { a: { to: ["finish"], uses: {} } };
  const detail = { definition: { start: "a", states } } as unknown as DefinitionDetail;
  const row = { name: "n", version: "1.0.0", start: "b", graph: { b: { to: [], uses: {} } } } as unknown as DefinitionRow;
  expect(declaredGraph("n@1.0.0", { "agent:n@1.0.0": detail }, [row])?.start).toBe("a");
  expect(declaredGraph("n@1.0.0", {}, [row])?.start).toBe("b");
  expect(declaredGraph("n@2.0.0", {}, [row])).toBeUndefined();
});
