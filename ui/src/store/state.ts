// What the screens show. Only core.ts writes it.
import { create } from "zustand";
import type { HostConfig, LocalStatus, Me, Outcome, Prompt, SessionInfo, TranscriptEvent } from "../api/types";
import type { Reach } from "../api/http";
import { NOTHING, type Live } from "../lib/stream-text";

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

export interface PromptAction {
  state: "sending" | "taken" | "unconfirmed" | "unknown" | "refused" | "other" | "withdrawn" | "done";
  label: string;
  answer: string;
  error?: string;
}

export type SessionPrompt = Prompt & { session: string };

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
  live: {},
  control: null,
  lanesFull: null,
};

export const useApp = create<State>(() => initial);

/** Work goes on in it: a message without its answer, or a turn the transcript has not ended. */
export function working(c: Conversation): boolean {
  if (c.sends.some((s) => s.state === "sending" || s.state === "taken")) return true;
  const last = c.events.at(-1);
  return !c.closed && last !== undefined && last.kind !== "answer" && last.seq !== c.idleAt;
}

export const sessionLive = (s: Pick<State, "sessions">, session: string): boolean => s.sessions.some((x) => x.session === session && !x.ended);

/** New messages can be sent to it. */
export const open = (s: Pick<State, "sessions">, c: Conversation): boolean => !c.closed && (c.id === null || sessionLive(s, c.session));

export const liveFor = (s: Pick<State, "live" | "conversations" | "sessions">, c: Conversation): Live => {
  const live = s.live[c.session] ?? NOTHING;
  if (live.last === null || !working(c)) return NOTHING;
  const start = c.events.findLast((e) => e.kind === "user")?.seq;
  const others = Object.values(s.conversations).filter((x) => x.session === c.session && x.key !== c.key && working(x));
  // The stream names the turn but not the conversation (the API has no field for it): with one at
  // work it is this one's; with several, only a turn number that no other has.
  const turn = others.length === 0 ? live.last : start;
  if (turn === undefined || (start !== undefined && turn < start)) return NOTHING;
  if (others.some((x) => x.events.findLast((e) => e.kind === "user")?.seq === turn)) return NOTHING;
  const segments = live.turns.get(turn);
  return segments ? { turns: new Map([[turn, segments]]), last: turn } : NOTHING;
};

/** Newest first. Ids come from the Engine's rights, which only count up (`alloc.<right>.…`). */
export function byNewest(a: Conversation, b: Conversation): number {
  const n = (c: Conversation) => (c.id ?? "").split(".").map(Number).filter(Number.isFinite);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return a.key < b.key ? 1 : -1;
}
