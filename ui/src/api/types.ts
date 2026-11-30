// Shapes of the engine's management API v1 as the UI reads them (docs/protocol.md §7 and docs/openapi.json in
// entelia; fields the UI does not use are left out). The engine is the source of truth; these types only
// describe what it sends. Times are epoch seconds unless named `time`.

export type JsonSchema = { type?: string | string[]; enum?: unknown[]; [key: string]: unknown };

/** Every list answers a page; `next` is the cursor of the following page, null at the end. */
export interface Page<T> {
  items: T[];
  next: string | number | null;
}

export type RunStatus = "running" | "stopped" | "attention" | "done" | "failed" | "ended";

export interface Fault {
  step: number;
  ep: number;
  /** `fault` (the handler raised) or `invalid` (the engine refused its transition). */
  kind: string;
  reason: string;
}

export type Attention =
  | { kind: "fault"; agent: string; fault: Fault }
  | { kind: "unknown"; invocation: string }
  | { kind: "task"; invocation: string };

export interface RunSummary {
  id: string;
  /** `name@version` of the root agent. */
  agent: string;
  status: RunStatus;
  created: number;
  updated: number;
  result: unknown;
  how: How;
  agents: number;
  promises: number;
  attention: Attention[];
}

/** An agent's life. How a `done` agent ended is `how`; `killed` ended its subtree at once. */
export type Life = "absent" | "active" | "stopped" | "faulted" | "terminating" | "done" | "killed";

/** How an agent ended: not yet, `finish`, `fail`, or a signal (TERM, KILL). */
export type How = "none" | "finish" | "fail" | "signal";

export interface RunAgent {
  id: string;
  parent: string | null;
  /** `name@version`. */
  definition: string;
  life: Life;
  state: string;
  step: number;
  how: How;
  result: unknown;
  data: unknown;
  input: unknown;
  /** Its last run reported pending: it waits for its next event. */
  pending: boolean;
  seq: number;
  handled: number | null;
  /** Its promises that are not resolved yet. */
  open: string[];
  children: string[];
  labels: Record<string, string[]>;
  inbox: number;
  fault: Fault | null;
}

export interface RunDetail extends Omit<RunSummary, "agents"> {
  agents: RunAgent[];
  input: unknown;
  workspace: string | null;
  definitions: string[];
}

export type PromiseStatus = "pending" | "ok" | "fail" | "unknown" | "cancelled";

/** A value: small ones inline, effect results by reference to an object. */
export type Value = { inline: unknown } | { ref: string; sha256: string } | null;

export interface JournalBrief {
  st: string;
  ep: number;
  r: string | null;
  src: string | null;
  dec: string | null;
}

export interface PromiseRecord {
  id: string;
  kind: "effect" | "child" | "timer";
  owner: string;
  label: string;
  import: string | null;
  effect: string | null;
  child: string | null;
  args: unknown;
  status: PromiseStatus;
  value: Value;
  error: unknown;
  rs: number;
  /** The owner's step whose join took it, or null. */
  joined: number | null;
  created: { step: number; state: string; n: number };
  invocation: JournalBrief | null;
}

export interface EngineEvent {
  seq: number;
  kind: string;
  run: string;
  at: number;
  time: string;
  detail: Record<string, unknown>;
}

/** A journal record: `queued → running → done_ok | done_fail`, or `unknown`, `decided`, cancellation states. */
export interface Invocation {
  id: string;
  run: string;
  agent: string;
  effect: string;
  version: string;
  policy: string;
  status: string;
  ep: number;
  args: unknown;
  /** A reported result by reference, or a decided or answered value inline. */
  result: { $ref: string; sha256: string } | { inline: unknown } | null;
  source: string | null;
  decision: string | null;
  error: { class?: string; message?: string } | null;
  /** The promise's resolution. */
  promise: PromiseStatus;
}

/** An open `human:ask` task; its id is the invocation's. */
export interface Task {
  id: string;
  run: string;
  agent: string;
  question: string;
  schema: JsonSchema | null;
  default: unknown;
}

export type Lifecycle = "active" | "deprecated" | "draining" | "retired" | (string & {});

export interface StateDecl {
  to: string[];
  uses: Record<string, number>;
}

export type Import = { agent: string; range: string } | { effect: string; range: string };

export interface Analysis {
  unreachable: string[];
  cannot_finish: string[];
  edges: { from: string; to: string }[];
}

/** A published definition as `/api/agents` and `/api/effects` list it. */
export interface DefinitionRow {
  name: string;
  version: string;
  digest: string;
  lifecycle: Lifecycle;
  description: string;
  /** Worker sessions serving this version. */
  served_by: string[];
  input_schema: JsonSchema | null;
  /** Effects only. */
  policy: string | null;
  /** Agents only: the declared states in declaration order. */
  graph: Record<string, StateDecl> | null;
  start: string | null;
  imports: Record<string, Import> | null;
  analysis: Analysis | null;
}

/** `GET /api/definitions/{kind}/{name}/{version}`. */
export interface DefinitionDetail {
  kind: "agent" | "effect";
  name: string;
  version: string;
  digest: string;
  definition: {
    description?: string;
    start?: string;
    states?: Record<string, StateDecl>;
    imports?: Record<string, Import>;
    reconcile?: boolean;
    timeout?: number;
    workspace?: string;
    policy?: string;
    [key: string]: unknown;
  };
  analysis?: Analysis | null;
  lifecycle: Lifecycle;
  published: number;
}

export interface WorkerSession {
  session: string;
  worker: string;
  language: string;
  agents: string[];
  effects: string[];
  /** Seconds since its last beat. */
  last_beat: number;
  started: number;
}

export interface Process {
  name: string;
  kind: "engine" | "worker";
  status: "running" | "stopped" | "exited" | string;
  pid: number | null;
  restarts: number;
  started: number | null;
  exit_code: number | null;
  command: string;
}

export interface Workspace {
  id: string;
  owner: string;
  provider: string;
  retention: string;
  created: number;
}

export interface Capabilities {
  engine: string;
  engine_version: string;
  api_version: string;
  protocol: string[];
  store: string;
  workspace: { provider: string; methods?: string[] };
  /** The attached runtime manager (`{url}`), "app" when the desktop app supervises, or null. */
  runtime?: { url: string } | "app" | null;
  capabilities: {
    events?: boolean;
    compile?: boolean;
    process_management?: boolean;
    runtime_config?: boolean;
    worker_registration?: boolean;
    workspace_management?: boolean;
    tokens?: boolean;
  };
}

export interface Health {
  ok: boolean;
  engine: string;
  version: string;
  uptime?: number;
}

export interface Token {
  name: string;
  scopes: string[];
  worker: boolean;
  prefix?: string | null;
}

export interface ProcessLogs {
  name: string;
  lines: string[];
}

export interface RuntimeConfig {
  path: string;
  engine: { binary?: string; data_dir?: string; port?: number; host?: string; url?: string };
  python?: string | null;
  workers: { name: string; command: string[] | string; replicas?: number }[];
}
