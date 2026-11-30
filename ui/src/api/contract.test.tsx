// Payloads recorded from a real 0.0.1 engine (fixtures/): a run whose children failed, were killed and were
// terminated (life and how), the runs list, and capabilities with a runtime manager attached.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Capabilities, EngineEvent, Page, RunDetail, RunSummary, StateDecl } from "./types";
import { agentEnded, agentStatus, runStatus } from "../lib/status";
import { layoutRun, type Declared } from "../panes/runs/graph/layout";
import { compatible } from "../store/data";
import { runtimeWords } from "../panes/settings/SettingsPane";
import runJson from "./fixtures/fx-1.run.json";
import stepsJson from "./fixtures/fx-1.steps.json";
import agentsJson from "./fixtures/fx.agents.json";
import runsJson from "./fixtures/runs.json";
import capsJson from "./fixtures/capabilities.runtime.json";

const run = runJson as unknown as RunDetail;
const byId = Object.fromEntries(run.agents.map((a) => [a.id, a]));

test("life and how read as the engine means them", () => {
  expect(run.agents.map((a) => [a.id, a.life, a.how])).toEqual([
    ["fx-1", "active", "none"],
    ["fx-1/0.1", "done", "fail"],
    ["fx-1/0.2", "killed", "signal"],
    ["fx-1/0.3", "done", "signal"],
  ]);
  expect(run.agents.map((a) => agentStatus(a).word)).toEqual(["Waiting", "Failed", "Terminated", "Terminated"]);
  expect(run.agents.map((a) => agentEnded(a))).toEqual([false, true, true, true]);
});

test("the graph points a failed child at fail and a terminated one at nothing", () => {
  const declared = (d: string): Declared | undefined => {
    const row = agentsJson.find((a) => `${a.name}@${a.version}` === d);
    return row ? { start: row.start, states: row.graph as unknown as Record<string, StateDecl> } : undefined;
  };
  const L = layoutRun(run.agents, declared, stepsJson as unknown as EngineEvent[], 2000, (s) => s.length * 7);
  expect(L.boxes.get("fx-1/0.1")!.current).toBe("fail");
  expect(L.boxes.get("fx-1/0.1")!.edges.find((e) => e.to === "fail")?.count).toBe(1);
  expect(L.boxes.get("fx-1/0.2")!.current).toBeNull();
  expect(L.boxes.get("fx-1/0.3")!.current).toBeNull();
  expect(L.boxes.get("fx-1")!.current).toBe("watch");
  expect(byId["fx-1/0.1"]!.result).toEqual({ reason: "no" });
});

test("the runs list is a page; a run's status comes from the engine", () => {
  const page = runsJson as unknown as Page<RunSummary>;
  expect(page.next).toBeNull();
  expect(runStatus(page.items[0]!).word).toBe("Running");
});

test("capabilities with a runtime manager attached render its url", () => {
  const caps = capsJson as unknown as Capabilities;
  expect(compatible(caps)).toBe(true);
  expect(caps.runtime).toEqual({ url: "http://127.0.0.1:18799" });
  expect(renderToStaticMarkup(<>{runtimeWords(caps.runtime, true)}</>)).toContain("http://127.0.0.1:18799");
  expect(runtimeWords("app", true)).toBe("This app");
  expect(runtimeWords(null, false)).toBe("None");
});
