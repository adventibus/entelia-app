// Engine events in words, for the run's timeline. Each event is `{seq, kind, run, at, time, detail}`;
// lease and activation events are bookkeeping and hidden unless the person asks for every event.
import type { EngineEvent } from "../api/types";
import { faultSummary } from "./needs";

const NOISE = new Set(["agent.activated", "lease.step", "lease.invoke", "lease.reconcile", "invocation.progress"]);

export function isChange(e: EngineEvent): boolean {
  return !NOISE.has(e.kind);
}

/** The agent an event concerns: its own `agent`, else the run's root. */
export function eventAgent(e: EngineEvent): string {
  const a = e.detail.agent;
  return typeof a === "string" && a ? a : e.run;
}

const ACTIONS: Record<string, string> = {
  go: "went on",
  emit: "started effects",
  spawn: "spawned",
  join: "joined",
  cancel: "cancelled",
  signal: "signalled",
  drop: "dropped",
  finish: "finished",
  fail: "failed",
};

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));

export interface EventWords {
  title: string;
  detail: string;
}

export function describeEvent(e: EngineEvent): EventWords {
  const d = e.detail;
  const ids = Array.isArray(d.ids) ? (d.ids as unknown[]).map(String) : [];
  switch (e.kind) {
    case "run.started":
      return { title: "Run started", detail: s(d.agent) };
    case "run.ended":
      return { title: "Run ended", detail: s(d.status) };
    case "step.committed": {
      const action = s(d.action);
      const move = d.from === d.to || action === "finish" || action === "fail" ? s(d.from) : `${s(d.from)} → ${s(d.to)}`;
      return { title: `Step ${s(d.step)}: ${ACTIONS[action] ?? action}`, detail: [move, ids.join(", ")].filter(Boolean).join(" · ") };
    }
    case "step.pending":
      return { title: `Step ${s(d.step)}: pending`, detail: "Waits for its next event" };
    case "step.fault":
      return { title: `Step ${s(d.step)}: faulted`, detail: faultSummary(s(d.reason)) };
    case "step.invalid":
      return { title: `Step ${s(d.step)}: refused`, detail: faultSummary(s(d.reason)) };
    case "agent.activated":
      return { title: "Activated", detail: `event ${s(d.seq)}` };
    case "agent.changed":
      return { title: `Now ${s(d.life)}`, detail: "" };
    case "agent.ended":
      return { title: "Agent ended", detail: s(d.how) };
    case "signal.received":
      return { title: `Signal ${s(d.signal)}`, detail: "" };
    case "promise.settled":
      return { title: d.kind === "timer" ? "Timer fired" : "Promise settled", detail: [s(d.promise), s(d.status)].filter(Boolean).join(" · ") };
    case "task.opened":
      return { title: "Task opened", detail: s(d.invocation) };
    case "task.answered":
      return { title: "Task answered", detail: s(d.invocation) };
    case "run.lease_lost":
      return { title: "Lease lost", detail: s(d.invocation ?? d.agent) };
  }
  if (e.kind.startsWith("invocation.")) {
    const what = e.kind.slice("invocation.".length);
    return { title: `Call ${what}`, detail: [s(d.invocation), s(d.status)].filter(Boolean).join(" · ") };
  }
  if (e.kind.startsWith("lease.")) return { title: `Leased (${e.kind.slice(6)})`, detail: s(d.invocation ?? d.agent) };
  return { title: e.kind, detail: "" };
}

/** Events whose kind says something went wrong, for the timeline's red word. */
export function isTrouble(e: EngineEvent): boolean {
  return e.kind === "step.fault" || e.kind === "step.invalid" || e.kind === "invocation.lost" || e.kind === "run.lease_lost";
}
