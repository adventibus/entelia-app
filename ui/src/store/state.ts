// What the screens show. Only core.ts writes it.
import { create } from "zustand";
import type { AbandonedEffect, HostConfig, LocalStatus, Me, Outcome, Prompt, SessionInfo, TranscriptEvent, UncertainEffect } from "../api/types";
import type { Reach } from "../api/http";
import type { Live } from "../lib/stream-text";

export type SendState =
  | "sending"
  /** In the session's record; the agent has it or will get it. */
  | "taken"
  | "answered"
  | "refused"
  /** No answer came to the request: it may or may not have been taken. */
  | "unconfirmed"
  /** The system was restored meanwhile: it may or may not have been carried out. */
  | "unknown"
  /** Not in the record: it was not taken. */
  | "missing";

export interface Send {
  label: string;
  text: string;
  state: SendState;
  error?: string;
  /** Refused for want of room: sent again under its own number, so it can never count twice. */
  noRoom?: boolean;
  result?: Outcome;
  /** The transcript's event of this message, once archived. */
  seq?: number;
}

export interface Conversation {
  /** `<session>/<id>`, or `opening/<label>` until the session named it. */
  key: string;
  session: string;
  id: string | null;
  title: string | null;
  /** Its title could not be read. Asked again after a while. */
  titleFailed?: boolean;
  /** Looked for, and nothing was ever sent to it. */
  empty: boolean;
  closed: boolean;
  load: "no" | "loading" | "yes" | "error";
  progress: { done: number; total: number } | null;
  error: string | null;
  events: TranscriptEvent[];
  /** The history reaches back to the beginning. */
  complete: boolean;
  /** The last events of each continuation (more than one only after a restore). */
  tips: { digest: string; seq: number }[];
  head: string | null;
  sends: Send[];
  stopping: boolean;
  /** The turn's last event when nothing works on it any more although it has no answer: the system was
   * restored to before it, or the agent said that there is nothing to stop. */
  idleAt: number | null;
}

/** A file on its way into the Workspace (store/uploads.ts). */
export interface Upload {
  key: string;
  /** The folder it goes to, and its whole path there. */
  dir: string;
  path: string;
  name: string;
  size: number;
  /** null: it was chosen before this page was loaded (`cut`); the browser gives it only when chosen again. */
  file: File | null;
  state: "waiting" | "reading" | "sending" | "finishing" | "stopping" | "exists" | "failed" | "cut" | "done";
  /** Bytes read (`reading`) or sent. */
  done: number;
  replace?: boolean;
  error?: string | undefined;
}

export interface PromptAction {
  state: "sending" | "taken" | "unconfirmed" | "unknown" | "refused" | "other" | "withdrawn" | "done";
  label: string;
  answer: string;
  error?: string;
}

export type SessionPrompt = Prompt & { session: string };
export type SessionEffect = UncertainEffect & { session: string };

/** The person's word on an uncertain action, on its way; gone once it is recorded. `slow`: it waits for
 * the record of actions, which cannot be used now. */
export interface Resolving {
  state: "sending" | "slow" | "refused" | "unsure";
  error?: string | undefined;
}

export type Phase =
  | { at: "loading" }
  | { at: "broken"; error: string }
  | { at: "signin"; error?: string }
  /** Local: the installation starts, or waits for its settings. */
  | { at: "local"; status: LocalStatus }
  | { at: "ready" };

export interface State {
  phase: Phase;
  config: HostConfig | null;
  me: Me | null;
  /** The person's name as the sign-in gives it; null for the one person of a local installation. */
  name: string | null;
  reach: Reach;
  /** The sign-in ended while the person was working: what is typed stays. */
  signedOut: boolean;
  /** Local: the Workers restart after a change of the settings. */
  local: LocalStatus | null;
  /** Local: why the model did not answer the last time, while something waits for it. */
  modelError: string | null;
  restored: boolean;
  sessions: SessionInfo[];
  session: string | null;
  /** Why there is no session to work in. */
  sessionError: string | null;
  listed: boolean;
  listError: string | null;
  conversations: Record<string, Conversation>;
  prompts: SessionPrompt[];
  actions: Record<string, PromptAction>;
  effects: SessionEffect[];
  resolving: Record<string, Resolving>;
  uploads: Upload[];
  /** The largest file the server takes (`write_status`); null: not known yet. */
  maxFile: number | null;
  abandoned: (AbandonedEffect & { session: string })[];
  /** What is being written, by the conversation's key. */
  live: Record<string, Live>;
  /** This user's control lane is held by another device or tab. */
  control: { session: string; lane: string } | null;
  lanesFull: string | null;
}

export const initial: State = {
  phase: { at: "loading" },
  config: null,
  me: null,
  name: null,
  reach: "ok",
  signedOut: false,
  local: null,
  modelError: null,
  restored: false,
  sessions: [],
  session: null,
  sessionError: null,
  listed: false,
  listError: null,
  conversations: {},
  prompts: [],
  actions: {},
  effects: [],
  resolving: {},
  uploads: [],
  maxFile: null,
  abandoned: [],
  live: {},
  control: null,
  lanesFull: null,
};

export const useApp = create<State>(() => initial);

/** Its last turn has no end yet. (A result may still come after the end of a turn that was stopped.) */
export const unanswered = (c: Conversation): boolean =>
  c.events.length > 0 && !c.events.slice(c.events.findLastIndex((e) => e.kind === "user") + 1).some((e) => e.kind === "answer");

/** Work goes on in it: a message without its answer, or a turn the transcript has not ended. */
export function working(c: Conversation): boolean {
  if (c.sends.some((s) => s.state === "sending" || s.state === "taken")) return true;
  return !c.closed && unanswered(c) && c.events.at(-1)!.seq !== c.idleAt;
}

/** What waits for the person: open questions, and uncertain actions that they can settle. */
export const needing = (s: Pick<State, "prompts" | "effects">): number => s.prompts.filter((p) => p.status === "pending").length + s.effects.filter((e) => e.resolvable).length;

export const sessionLive = (s: Pick<State, "sessions">, session: string): boolean => s.sessions.some((x) => x.session === session && !x.ended);

/** New messages can be sent to it. */
export const open = (s: Pick<State, "sessions">, c: Conversation): boolean => !c.closed && (c.id === null || sessionLive(s, c.session));

/** Newest first. Ids come from the Engine's rights, which only count up (`alloc.<right>.…`). */
export function byNewest(a: Conversation, b: Conversation): number {
  const n = (c: Conversation) => (c.id ?? "").split(".").map(Number).filter(Number.isFinite);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return a.key < b.key ? 1 : -1;
}
