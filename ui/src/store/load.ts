// One loader per key (lib/keys.ts): fetch the resource and store it, keeping unchanged rows. A failure is
// remembered per key and shown where it matters.
import { api, enc, withQuery } from "../api/client";
import type {
  Capabilities,
  DefinitionDetail,
  DefinitionRow,
  EngineEvent,
  Invocation,
  Page,
  Process,
  ProcessLogs,
  PromiseRecord,
  RunDetail,
  RunSummary,
  RuntimeConfig,
  Task,
  Token,
  WorkerSession,
  Workspace,
} from "../api/types";
import { splitRef } from "../lib/keys";
import { useData, type DataState, type RunBundle } from "./data";
import { keepIfSame, mergeById } from "./merge";

/** Runs listed at once; the list says when more exist. */
export const RUN_PAGE = 500;
/** Timeline events loaded for one run; a longer timeline says it is incomplete. */
export const STEPS_MAX = 5000;

/** A list as the API pages it (`{items, next}`), or as a plain array (the desktop supervisor). */
const itemsOf = <T,>(v: T[] | Page<T>): T[] => (Array.isArray(v) ? v : v.items);

export function setError(key: string, error: unknown) {
  const message = error === null ? null : error instanceof Error ? error.message : String(error);
  const errors = useData.getState().errors;
  if (errors[key] === message) return;
  useData.setState({ errors: { ...errors, [key]: message } });
}

const byId = <T extends { id: string }>(x: T) => x.id;
const byName = (x: DefinitionRow) => `${x.name}@${x.version}`;

function bundle(id: string, patch: Partial<RunBundle>, s: DataState): Partial<DataState> {
  const prev = s.runDetail[id] ?? { run: null, promises: [], steps: [], invocations: [] };
  return { runDetail: { ...s.runDetail, [id]: { ...prev, ...patch } } };
}

type Apply<T> = (value: T, s: DataState) => Partial<DataState>;
type Loader = (signal: AbortSignal) => Promise<void>;

function simple<T>(key: string, path: string, apply: Apply<T>): Loader {
  return async (signal) => {
    const value = await api.get<T>(path, signal);
    useData.setState((s) => apply(value, s));
    setError(key, null);
  };
}

function listed<T>(key: string, path: string, apply: Apply<T[]>): Loader {
  return async (signal) => {
    const { items } = await api.all<T>(path, signal);
    useData.setState((s) => apply(items, s));
    setError(key, null);
  };
}

/** The loader for a key, or null when the key names nothing this app knows. */
export function loaderFor(key: string): Loader | null {
  const at = key.indexOf(":");
  const head = at < 0 ? key : key.slice(0, at);
  const arg = at < 0 ? "" : key.slice(at + 1);
  switch (head) {
    case "caps":
      return simple<Capabilities>(key, "api/capabilities", (v, s) => ({ caps: keepIfSame(s.caps, v) }));
    case "runs":
      return simple<Page<RunSummary>>(key, withQuery("api/runs", { limit: RUN_PAGE }), (v, s) => ({
        runs: mergeById(s.runs, v.items, byId),
        runsTruncated: v.next !== null,
      }));
    case "attention":
      return listed<RunSummary>(key, "api/runs?status=attention", (v, s) => ({ attention: mergeById(s.attention, v, byId) }));
    case "tasks":
      return listed<Task>(key, "api/tasks", (v, s) => ({ tasks: mergeById(s.tasks, v, byId) }));
    case "unknown":
      return listed<Invocation>(key, "api/invocations?status=unknown", (v, s) => ({ unknown: mergeById(s.unknown, v, byId) }));
    case "agents":
      return listed<DefinitionRow>(key, "api/agents", (v, s) => ({ agents: mergeById(s.agents, v, byName) }));
    case "effects":
      return listed<DefinitionRow>(key, "api/effects", (v, s) => ({ effects: mergeById(s.effects, v, byName) }));
    case "workers":
      return listed<WorkerSession>(key, "api/workers", (v, s) => ({ workers: mergeById(s.workers, v, (w) => w.session) }));
    case "processes":
      // The desktop supervisor answers a list; a runtime manager behind the engine may answer a page.
      return simple<Process[] | Page<Process>>(key, "api/runtime/processes", (v, s) => ({
        processes: mergeById(s.processes, itemsOf(v), (p) => p.name),
      }));
    case "logs":
      return simple<ProcessLogs>(key, `api/runtime/processes/${enc(arg)}/logs?lines=400`, (v, s) => ({
        logs: { ...s.logs, [arg]: keepIfSame(s.logs[arg] ?? [], v.lines) },
      }));
    case "workspaces":
      return simple<Workspace[] | Page<Workspace>>(key, "api/workspaces", (v, s) => ({ workspaces: mergeById(s.workspaces, itemsOf(v), byId) }));
    case "files":
      return simple<string[] | Page<string | { path: string }>>(key, `api/workspaces/${enc(arg)}/files`, (v, s) => {
        const paths = itemsOf<string | { path: string }>(v).map((f) => (typeof f === "string" ? f : f.path));
        return { files: { ...s.files, [arg]: keepIfSame(s.files[arg] ?? [], paths) } };
      });
    case "tokens":
      return simple<Token[] | Page<Token>>(key, "api/auth/tokens", (v, s) => ({ tokens: mergeById(s.tokens, itemsOf(v), (t) => t.name) }));
    case "runtimeConfig":
      return simple<RuntimeConfig>(key, "api/runtime/config", (v, s) => ({ runtimeConfig: keepIfSame(s.runtimeConfig, v) }));
    case "run":
      return simple<RunDetail>(key, `api/runs/${enc(arg)}`, (v, s) => bundle(arg, { run: keepIfSame(s.runDetail[arg]?.run ?? null, v) }, s));
    case "promises":
      return listed<PromiseRecord>(key, `api/runs/${enc(arg)}/promises`, (v, s) => bundle(arg, { promises: mergeById(s.runDetail[arg]?.promises, v, byId) }, s));
    case "calls":
      return listed<Invocation>(key, withQuery("api/invocations", { run: arg }), (v, s) => bundle(arg, { invocations: mergeById(s.runDetail[arg]?.invocations, v, byId) }, s));
    case "steps":
      return async (signal) => {
        const { items, complete } = await api.all<EngineEvent>(`api/runs/${enc(arg)}/steps`, signal, STEPS_MAX);
        useData.setState((s) => bundle(arg, { steps: mergeSteps(s.runDetail[arg]?.steps ?? [], items), stepsComplete: complete }, s));
        setError(key, null);
      };
    case "def": {
      const colon = arg.indexOf(":");
      const kind = arg.slice(0, colon);
      const { name, version } = splitRef(arg.slice(colon + 1));
      if (!name || !version) return null;
      return simple<DefinitionDetail>(key, `api/definitions/${enc(kind)}/${enc(name)}/${enc(version)}`, (v, s) => ({
        definitions: { ...s.definitions, [arg]: s.definitions[arg] ? keepIfSame(s.definitions[arg], v) : v },
      }));
    }
  }
  return null;
}

/** Events in seq order without repeats; the previous list when nothing new arrived. */
export function mergeSteps(prev: EngineEvent[], more: EngineEvent[]): EngineEvent[] {
  if (!more.length) return prev;
  const last = prev.length ? prev[prev.length - 1]!.seq : -1;
  if (more.every((e) => e.seq > last) && more.every((e, i) => i === 0 || e.seq > more[i - 1]!.seq)) return [...prev, ...more];
  const bySeq = new Map(prev.map((e) => [e.seq, e]));
  let changed = false;
  for (const e of more) {
    if (!bySeq.has(e.seq)) {
      bySeq.set(e.seq, e);
      changed = true;
    }
  }
  return changed ? [...bySeq.values()].sort((a, b) => a.seq - b.seq) : prev;
}
