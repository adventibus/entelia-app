// Data from the engine: each view's page is loaded once, then kept current by the event stream (sync.ts).
// Lists keep row identity across reloads (merge.ts).
import { create } from "zustand";
import type {
  Capabilities,
  DefinitionDetail,
  DefinitionRow,
  EngineEvent,
  Health,
  Invocation,
  Process,
  PromiseRecord,
  RunDetail,
  RunSummary,
  RuntimeConfig,
  Task,
  Token,
  WorkerSession,
  Workspace,
} from "../api/types";

export interface RunBundle {
  run: RunDetail | null;
  promises: PromiseRecord[];
  /** The run's events (the timeline), oldest first. */
  steps: EngineEvent[];
  /** False when the timeline holds only its first STEPS_MAX events (a very long run). */
  stepsComplete?: boolean;
  invocations: Invocation[];
}

export type StreamState = "off" | "connecting" | "live" | "polling";

export interface DataState {
  health: Health | null;
  caps: Capabilities | null;
  runs: RunSummary[] | null;
  /** More runs exist than the first page holds. */
  runsTruncated: boolean;
  /** Runs whose status is `attention`, for Needs You. */
  attention: RunSummary[] | null;
  tasks: Task[] | null;
  /** Journal records whose outcome is unknown. */
  unknown: Invocation[] | null;
  agents: DefinitionRow[] | null;
  effects: DefinitionRow[] | null;
  /** One definition with its graph, by `kind:name@version`. */
  definitions: Record<string, DefinitionDetail>;
  workers: WorkerSession[] | null;
  processes: Process[] | null;
  logs: Record<string, string[]>;
  workspaces: Workspace[] | null;
  files: Record<string, string[]>;
  tokens: Token[] | null;
  runtimeConfig: RuntimeConfig | null;
  runDetail: Record<string, RunBundle>;
  errors: Record<string, string | null>;
  connected: boolean;
  stream: StreamState;
  /** The last event seen; the stream resumes after it. */
  lastSeq: number | null;
  lastOk: number | null;
}

export const useData = create<DataState>(() => ({
  health: null,
  caps: null,
  runs: null,
  runsTruncated: false,
  attention: null,
  tasks: null,
  unknown: null,
  agents: null,
  effects: null,
  definitions: {},
  workers: null,
  processes: null,
  logs: {},
  workspaces: null,
  files: {},
  tokens: null,
  runtimeConfig: null,
  runDetail: {},
  errors: {},
  connected: false,
  stream: "off",
  lastSeq: null,
  lastOk: null,
}));

export const processManagement = (s: DataState) => Boolean(s.caps?.capabilities.process_management);
export const runtimeConfigurable = (s: DataState) => Boolean(s.caps?.capabilities.process_management && s.caps.capabilities.runtime_config);
export const workspaceBrowsing = (s: DataState) => Boolean(s.caps?.capabilities.workspace_management);

/** The engine speaks management API v1 and worker protocol 1; anything else gets a clear message, not broken screens. */
export function compatible(caps: Capabilities | null): boolean {
  if (!caps) return true;
  return caps.api_version === "1" && Array.isArray(caps.protocol) && caps.protocol.includes("1");
}
