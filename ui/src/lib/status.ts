// One status vocabulary for the whole app. Colour has one meaning per hue: orange waits for a person, red
// failed or faulted, green is running; everything else is grey with a word. A hollow dot means "not there"
// (no worker serves it). Runs read the engine's own `status` and `attention`; nothing is inferred.
import type { Attention, DefinitionRow, Process, PromiseStatus, RunAgent, RunStatus } from "../api/types";

export type Tone = "waiting" | "danger" | "success" | "neutral";

export interface Status {
  word: string;
  tone: Tone;
  hollow?: boolean;
}

export type RunGroup = "needs" | "running" | "paused" | "finished";

export const RUN_GROUPS: { id: RunGroup; title: string }[] = [
  { id: "needs", title: "Needs You" },
  { id: "running", title: "Running" },
  { id: "paused", title: "Paused" },
  { id: "finished", title: "Finished" },
];

const ENDED: RunStatus[] = ["done", "failed", "ended"];

export function isEnded(run: { status: RunStatus }): boolean {
  return ENDED.includes(run.status);
}

/** What a person must do, in one word: answer (task), decide (unknown) or recover (fault). */
export function attentionStatus(attention: Attention[]): Status | null {
  if (attention.some((a) => a.kind === "task" || a.kind === "unknown")) return { word: "Needs you", tone: "waiting" };
  if (attention.some((a) => a.kind === "fault")) return { word: "Faulted", tone: "danger" };
  return null;
}

export function runStatus(run: { status: RunStatus; attention?: Attention[] }): Status {
  switch (run.status) {
    case "attention":
      return attentionStatus(run.attention ?? []) ?? { word: "Needs you", tone: "waiting" };
    case "running":
      return { word: "Running", tone: "success" };
    case "stopped":
      return { word: "Paused", tone: "neutral" };
    case "done":
      return { word: "Finished", tone: "neutral" };
    case "failed":
      return { word: "Failed", tone: "danger" };
    case "ended":
      return { word: "Terminated", tone: "neutral" };
  }
  return { word: String(run.status), tone: "neutral" };
}

export function runGroup(run: { status: RunStatus }): RunGroup {
  if (run.status === "attention") return "needs";
  if (run.status === "stopped") return "paused";
  if (isEnded(run)) return "finished";
  return "running";
}

/** An agent has ended: `done` (finished, failed, or terminated by a signal) or `killed`. */
export function agentEnded(agent: Pick<RunAgent, "life">): boolean {
  return agent.life === "done" || agent.life === "killed";
}

/** Where an ended agent ended, as the engine derives a run's status: `done+finish`, `done+fail`, else terminated. */
export function agentEnd(agent: Pick<RunAgent, "life" | "how">): "finish" | "fail" | "terminated" | null {
  if (agent.life === "killed") return "terminated";
  if (agent.life !== "done") return null;
  return agent.how === "finish" ? "finish" : agent.how === "fail" ? "fail" : "terminated";
}

/** One agent of a run: its life (and how it ended), then whether a person must act for it, then pending. */
export function agentStatus(agent: Pick<RunAgent, "life" | "how" | "pending">, needsPerson = false): Status {
  switch (agentEnd(agent)) {
    case "finish":
      return { word: "Finished", tone: "neutral" };
    case "fail":
      return { word: "Failed", tone: "danger" };
    case "terminated":
      return { word: "Terminated", tone: "neutral" };
  }
  switch (agent.life) {
    case "faulted":
      return { word: "Faulted", tone: "danger" };
    case "stopped":
      return { word: "Paused", tone: "neutral" };
    case "terminating":
      return { word: "Ending", tone: "neutral" };
    case "absent":
      return { word: "Not started", tone: "neutral", hollow: true };
  }
  if (needsPerson) return { word: "Needs you", tone: "waiting" };
  if (agent.pending) return { word: "Waiting", tone: "neutral" };
  return { word: "Running", tone: "success" };
}

const PROMISE: Record<PromiseStatus, Status> = {
  pending: { word: "Pending", tone: "neutral", hollow: true },
  ok: { word: "Done", tone: "neutral" },
  fail: { word: "Failed", tone: "danger" },
  unknown: { word: "Unknown", tone: "waiting" },
  cancelled: { word: "Cancelled", tone: "neutral" },
};

export function promiseStatus(status: PromiseStatus | string): Status {
  return PROMISE[status as PromiseStatus] ?? { word: status, tone: "neutral" };
}

/** Journal statuses (`queued → running → done_ok | done_fail`, with retry, unknown, decided, cancellation). */
export function callStatus(status: string, decision?: string | null): Status {
  switch (status) {
    case "queued":
      return { word: "Queued", tone: "neutral", hollow: true };
    case "running":
      return { word: "Running", tone: "success" };
    case "retry":
      return { word: "Retrying", tone: "success" };
    case "done_ok":
      return { word: "Done", tone: "neutral" };
    case "done_fail":
      return { word: "Failed", tone: "danger" };
    case "unknown":
      return { word: "Unknown", tone: "waiting" };
    case "absent":
      return { word: "Did not run", tone: "neutral" };
    case "decided":
      return { word: decision === "fail" ? "Decided: failed" : "Decided: done", tone: "neutral" };
    case "cancel_req":
      return { word: "Cancelling", tone: "neutral" };
    case "cancelled":
    case "after_cancel":
      return { word: "Cancelled", tone: "neutral" };
  }
  return { word: status.replace(/_/g, " "), tone: "neutral" };
}

export function processStatus(process: Pick<Process, "status">): Status {
  if (process.status === "running") return { word: "Running", tone: "success" };
  if (process.status === "exited") return { word: "Exited", tone: "danger" };
  if (process.status === "stopped") return { word: "Stopped", tone: "neutral" };
  return { word: process.status, tone: "neutral" };
}

function lifecycleStatus(lifecycle: string): Status | null {
  if (lifecycle === "deprecated") return { word: "Deprecated", tone: "neutral" };
  if (lifecycle === "draining" || lifecycle === "retired") return { word: "Disabled", tone: "neutral" };
  return null;
}

/** A definition: its lifecycle, else whether a worker serves it now. Ready is grey, never green. */
export function definitionStatus(def: Pick<DefinitionRow, "lifecycle" | "served_by">, builtin = false): Status {
  return lifecycleStatus(def.lifecycle) ?? (def.served_by.length || builtin ? { word: "Served", tone: "neutral" } : { word: "No worker", tone: "neutral", hollow: true });
}

/** The engine's four effect policies, in words. */
export const POLICY_WORDS: Record<string, string> = {
  read_only: "Read only",
  idempotent: "Idempotent",
  deduplicated: "Deduplicated",
  non_repeatable: "Not repeatable",
};

export function policyWord(kind: string | null | undefined): string {
  if (!kind) return "—";
  return POLICY_WORDS[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export const POLICY_EXPLAINED: Record<string, string> = {
  read_only: "It only reads, so entelia sends it again when its worker is lost.",
  idempotent: "Running it twice with the same key has the same effect as once, so entelia sends it again when its worker is lost.",
  deduplicated: "The provider drops a second call with the same key, so entelia sends it again when its worker is lost.",
  non_repeatable: "It must never run twice. When its worker is lost, its outcome is unknown: the provider reconciles it, or a person decides.",
};
