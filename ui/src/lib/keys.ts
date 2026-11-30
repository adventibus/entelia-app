// What the app loads, by key, and which keys an engine event makes stale. A route wants a set of keys; an
// event marks some stale; only stale keys the current route wants are fetched again. Keys:
//   caps runs attention tasks unknown agents effects workers processes workspaces tokens runtimeConfig
//   run:<id> promises:<id> steps:<id> calls:<id> logs:<name> files:<workspace> def:<kind>:<name>@<version>
import type { EngineEvent, RunDetail } from "../api/types";
import type { Route } from "./route";

export interface Wants {
  managed: boolean;
  workspaces: boolean;
  tokens: boolean;
  runtimeConfig: boolean;
  /** The open run's agents' definitions (`name@version`), once the run is loaded. */
  runDefinitions?: string[];
  runWorkspace?: string | null;
}

/** Keys every route needs: the sidebar's counts, the command menu, the run list. */
const ALWAYS = ["caps", "runs", "attention", "tasks", "unknown", "agents"];

export function wantedKeys(route: Route, w: Wants): string[] {
  const keys = [...ALWAYS];
  if (route.pane === "runs" && route.id) {
    const id = route.id;
    keys.push(`run:${id}`, `promises:${id}`, `steps:${id}`);
    if (route.view === "calls") keys.push(`calls:${id}`);
    if (route.view === "files" && w.workspaces && w.runWorkspace) keys.push(`files:${w.runWorkspace}`);
    for (const d of w.runDefinitions ?? []) keys.push(`def:agent:${d}`);
  }
  if (route.pane === "agents" || route.pane === "effects") keys.push("effects", "workers");
  if (route.pane === "effects" && route.id?.includes("@")) keys.push(`def:effect:${route.id}`);
  if (route.pane === "workers") {
    keys.push("workers");
    if (w.managed) keys.push("processes");
    if (w.managed && route.id) keys.push(`logs:${route.id}`);
  }
  if (route.pane === "workspaces" && w.workspaces) {
    keys.push("workspaces");
    if (route.id) keys.push(`files:${route.id}`);
  }
  if (route.pane === "settings") {
    if (w.tokens) keys.push("tokens");
    if (w.runtimeConfig) keys.push("runtimeConfig");
  }
  return keys;
}

/** Keys reloaded on a timer: nothing in the event stream says when they change. */
export function timedKeys(keys: string[]): string[] {
  return keys.filter((k) => k === "workers" || k === "processes" || k.startsWith("logs:"));
}

const RUN_LISTS = ["runs", "attention"];

/** Events that can change a run's status or attention (the run lists); everything else leaves them alone. */
const LIST_CHANGES = new Set(["step.fault", "step.invalid", "signal.received", "agent.changed", "invocation.lost", "invocation.decided", "invocation.reconciled"]);

/** The keys an event makes stale. The open run's timeline takes the event itself (no reload). */
export function staleKeys(event: EngineEvent): string[] {
  const run = event.run;
  const detail = run ? [`run:${run}`, `promises:${run}`] : [];
  const kind = event.kind;
  if (kind.startsWith("definition.")) return ["agents", "effects"];
  if (kind === "capabilities.changed") return ["caps"];
  if (kind.startsWith("worker.")) return ["workers"];
  if (!run || kind.startsWith("lease.")) return [];
  if (kind === "step.pending" || kind === "agent.activated") return [`run:${run}`];
  const lists = kind.startsWith("run.") || kind.startsWith("task.") || LIST_CHANGES.has(kind) ? RUN_LISTS : [];
  if (kind.startsWith("task.")) return ["tasks", ...lists, ...detail, `calls:${run}`];
  if (kind.startsWith("invocation.")) return [...(lists.length ? ["unknown"] : []), ...lists, ...detail, `calls:${run}`];
  return [...lists, ...detail];
}

/** The definitions a run's graph needs, as `name@version`. */
export function runDefinitions(run: RunDetail | null | undefined): string[] {
  if (!run) return [];
  return [...new Set([...(run.definitions ?? []), ...run.agents.map((a) => a.definition)])].sort();
}

/** `name@version` split at its last `@` (names may not hold one, versions never do). */
export function splitRef(ref: string): { name: string; version: string } {
  const at = ref.lastIndexOf("@");
  return at < 0 ? { name: ref, version: "" } : { name: ref.slice(0, at), version: ref.slice(at + 1) };
}
