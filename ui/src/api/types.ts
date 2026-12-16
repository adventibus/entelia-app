// The User API's answers (entelia-sel docs/spec/user-api.md §3) and the host's (docs/plans/mvp.md §2).

/** A service's outcome: ok, refused (with the reason) or uncertain (the effect may have happened). */
export type Outcome = { ok: unknown } | { refused: string } | { uncertain: unknown };

export interface Meta {
  generation: number;
  journal_length: number;
}

export interface LaneView {
  lane: string;
  owner: string;
  kind: LaneKind;
  from: number;
  low: number;
  to: number;
  next: number;
  open: boolean;
}

export type LaneKind = "work" | "control";

export interface LanesView extends Meta {
  next_seq: number;
  lanes: LaneView[];
}

export interface Resolution {
  answer: unknown;
  by: string;
}

export interface RequestStatus {
  /** `deriving`, `ready` and `reading` are steps between accepted and dispatched. */
  status: "accepted" | "deriving" | "ready" | "reading" | "dispatched" | "done" | "retired" | "unknown";
  result?: Outcome;
  /** The answer is the session's own (a refusal), not the service's. */
  own?: boolean;
  /** Of a response that did not win: how its question was settled. It has no result and stays
   * `accepted` or `dispatched`. Without `resolution` this person may not see it. */
  observation?: { status: "already_resolved" | "withdrawn"; resolution?: Resolution };
  conversation?: string;
  conflict?: boolean;
  generation?: number;
  journal_length?: number;
}

export interface Prompt {
  prompt: string;
  question: string;
  status: "pending" | "resolved" | "withdrawn";
  answer?: unknown;
  by?: string;
}

export interface SessionInfo {
  session: string;
  ready: boolean;
  ended: boolean;
}

export interface Me {
  principal: string;
  home: string;
}

export interface OidcConfig {
  kind: "oidc";
  issuer: string;
  client_id: string;
  scope?: string;
}

export interface HostConfig {
  auth: { kind: "token" } | OidcConfig;
  settings?: boolean;
}

export interface LocalStatus {
  state: "starting" | "settings" | "ready" | "error";
  error?: string;
}

/** Tool calls of an assistant event. */
export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** An archived transcript event (entelia_agent.harness.archived, docs/spec/agent.md §5.4). */
export type TranscriptEvent =
  | { seq: number; kind: "user"; text: string }
  | { seq: number; kind: "assistant"; text: string; calls: ToolCall[] }
  | { seq: number; kind: "result"; cid: string; content: unknown }
  | { seq: number; kind: "answer"; text: string };

export function outcome(out: unknown): "ok" | "refused" | "uncertain" | "other" {
  if (typeof out !== "object" || out === null) return "other";
  return "ok" in out ? "ok" : "refused" in out ? "refused" : "uncertain" in out ? "uncertain" : "other";
}
