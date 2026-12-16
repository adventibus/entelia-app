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
  status: "accepted" | "deriving" | "ready" | "reading" | "dispatched" | "done" | "refused" | "retired" | "unknown";
  /** Of `refused`: `quota`. The session had no room for it and nothing was done. */
  reason?: string;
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

/** What is asked. Only the code that asks sets it; the question's words say nothing about it. */
export type PromptKind = "question" | "approve" | "plan" | "authorize";

export interface Prompt {
  prompt: string;
  kind: PromptKind;
  /** The conversation the asker works for; null if it named none. */
  conversation: string | null;
  question: string;
  /** approve: the call that waits. A text in `input` may be cut, and then `cut` says so. */
  tool?: string;
  input?: unknown;
  cut?: boolean;
  /** plan: the model's words. */
  plan?: { tool: string; reason: string }[];
  /** authorize */
  service?: string;
  url?: string;
  /** `uncertain` is in no contract yet: shown as no longer asked, with its outcome unknown. */
  status: "pending" | "resolved" | "withdrawn" | "uncertain";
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

/** An agent's answer as its request has it. One that is too large for that is cut there (the transcript
 * has all of it): `kept` of its `chars` characters. */
export interface AgentAnswer {
  text?: string;
  truncated?: { chars: number; kept: number };
}

/** An action outside whose answer was lost. `resolvable` is false once its conversation has ended. */
export interface UncertainEffect {
  call_id: string;
  conversation: string | null;
  tool: string;
  req: Record<string, unknown> | null;
  resolvable: boolean;
}

/** After a restore: what the history that was taken back had done outside. */
export interface AbandonedEffect {
  call_id: string;
  op: string;
  intent: "rolled_back" | "unknown";
  effect: "finished" | "failed" | "running" | "unknown" | "none";
}

export interface Effects {
  unresolved: UncertainEffect[];
  /** null: this server cannot tell. */
  effects_abandoned: AbandonedEffect[] | null;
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
  | { seq: number; kind: "answer"; text: string }
  /** A person's word on an uncertain action (`resolves` its call): archived as a user's, but no message. */
  | { seq: number; kind: "resolution"; resolves: string; text: string };

export function outcome(out: unknown): "ok" | "refused" | "uncertain" | "other" {
  if (typeof out !== "object" || out === null) return "other";
  return "ok" in out ? "ok" : "refused" in out ? "refused" : "uncertain" in out ? "uncertain" : "other";
}
