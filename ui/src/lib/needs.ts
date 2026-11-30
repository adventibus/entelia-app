// Needs You: one queue of what only a person can settle. People's tasks first (an agent waits on each), then
// invocations whose outcome is unknown (those an agent is blocked on before those it already observed), then
// faulted agents (CONT runs the step again; TERM or KILL ends it).
import type { Fault, Invocation, RunSummary, Task } from "../api/types";

export type NeedsItem =
  | { kind: "task"; id: string; run: string; task: Task }
  | { kind: "unknown"; id: string; run: string; call: Invocation }
  | { kind: "fault"; id: string; run: string; agent: string; fault: Fault };

export const faultId = (agent: string) => `fault:${agent}`;

export function needsItems(tasks: Task[] | null, unknown: Invocation[] | null, attention: RunSummary[] | null): NeedsItem[] {
  const calls = (unknown ?? []).filter((c) => c.status === "unknown");
  // A blocked agent (its promise still pending) waits on the decision; an observing one already went on.
  const blocked = (c: Invocation) => (c.promise === "pending" ? 0 : 1);
  calls.sort((a, b) => blocked(a) - blocked(b) || a.id.localeCompare(b.id));
  const faults: NeedsItem[] = [];
  for (const run of attention ?? []) {
    for (const a of run.attention) {
      if (a.kind === "fault") faults.push({ kind: "fault", id: faultId(a.agent), run: run.id, agent: a.agent, fault: a.fault });
    }
  }
  return [
    ...(tasks ?? []).map((task) => ({ kind: "task" as const, id: task.id, run: task.run, task })),
    ...calls.map((call) => ({ kind: "unknown" as const, id: call.id, run: call.run, call })),
    ...faults,
  ];
}

/** The first line of a fault's reason: the exception, without its traceback. */
export function faultSummary(reason: string): string {
  const lines = reason.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines[0] ?? "The step failed.";
}

/** One line for a queue row or the command menu. */
export function itemText(item: NeedsItem): string {
  if (item.kind === "task") return item.task.question;
  if (item.kind === "unknown") return `Did ${item.call.effect} run?`;
  return `${item.agent}: ${faultSummary(item.fault.reason)}`;
}
