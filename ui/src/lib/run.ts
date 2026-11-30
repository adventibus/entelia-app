// Facts about one run that several views share: which agents a person must act for, each agent's declared
// graph, and the run's root agent.
import type { DefinitionDetail, DefinitionRow, PromiseRecord, RunDetail, Task } from "../api/types";
import type { Declared } from "../panes/runs/graph/layout";

/** Agents with an open task, or whose effect's outcome is unknown. */
export function personAgents(run: RunDetail, tasks: Task[] | null, promises: PromiseRecord[]): Set<string> {
  const out = new Set<string>();
  for (const t of tasks ?? []) if (t.run === run.id) out.add(t.agent);
  const owner = new Map(promises.map((p) => [p.id, p.owner]));
  for (const a of run.attention) {
    if (a.kind === "unknown" || a.kind === "task") {
      const o = owner.get(a.invocation);
      if (o) out.add(o);
    }
  }
  return out;
}

/** The declared graph of a definition (`name@version`): its own record when loaded, else the registry row. */
export function declaredGraph(definition: string, details: Record<string, DefinitionDetail>, registry: DefinitionRow[] | null): Declared | undefined {
  const d = details[`agent:${definition}`]?.definition;
  if (d?.states && d.start) return { start: d.start, states: d.states };
  const row = registry?.find((a) => `${a.name}@${a.version}` === definition);
  if (row?.graph && row.start) return { start: row.start, states: row.graph };
  return undefined;
}

export function rootAgent(run: RunDetail) {
  return run.agents.find((a) => a.id === run.id) ?? run.agents.find((a) => !a.parent) ?? null;
}
