// Which conversation streamed text belongs to. The stream names the turn but not the conversation (the
// API has no field for it), so text is shown only where it can be of one conversation alone.
import type { StreamEvent } from "../api/stream";
import { working, type Conversation, type State } from "../store/state";
import { askingIt } from "./asking";
import { applyEvents, NOTHING, type Live } from "./stream-text";

type Seen = Pick<State, "live" | "conversations" | "prompts">;

const turnOf = (c: Conversation): number | undefined => c.events.findLast((e) => e.kind === "user")?.seq;

/** The session's conversations whose agent may be writing: at work, and not waiting for the person (its
 * model is asked again only once the question is answered). */
export function writing(s: Seen, session: string): Conversation[] {
  const waits = new Set(s.prompts.filter((p) => p.session === session && p.status === "pending").flatMap((p) => askingIt(s, p).map((c) => c.key)));
  return Object.values(s.conversations).filter((c) => c.session === session && working(c) && !waits.has(c.key));
}

/** The session's streamed text with `events`. Text of a turn that several may be in is dropped: it stays
 * mixed even after all but one have ended. */
export function received(s: Seen, session: string, events: StreamEvent[]): Live {
  const turns = writing(s, session).map(turnOf);
  const mixed = (turn: number) => turns.length > 1 && (turns.includes(undefined) || turns.filter((t) => t === turn).length > 1);
  const live = applyEvents(s.live[session] ?? NOTHING, events.filter((e) => "gap" in e || !mixed(e.turn)));
  return { ...live, turns: new Map([...live.turns].filter(([turn]) => !mixed(turn))) };
}

export function liveFor(s: Seen, c: Conversation): Live {
  const live = s.live[c.session] ?? NOTHING;
  const all = writing(s, c.session);
  if (live.last === null || !all.some((x) => x.key === c.key)) return NOTHING;
  const others = all.filter((x) => x.key !== c.key);
  const start = turnOf(c);
  const turn = others.length === 0 ? live.last : start; // with several at work, only a turn that no other is in
  if (turn === undefined || (start !== undefined && turn < start)) return NOTHING;
  if (others.some((x) => turnOf(x) === turn)) return NOTHING;
  const segments = live.turns.get(turn);
  return segments ? { turns: new Map([[turn, segments]]), last: turn } : NOTHING;
}
