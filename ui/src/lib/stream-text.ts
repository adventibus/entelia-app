// The streamed text of a conversation by turn. An inference is a segment (its deltas count from n = 0); a
// turn has one per inference. Segments go as the transcript brings the committed text of each.
import type { StreamEvent } from "../api/stream";

export interface Segment {
  text: string;
  ended: boolean;
  /** Deltas were lost: the text is incomplete until the committed one replaces it. */
  gap: boolean;
}

export interface Live {
  /** Turn → its segments. Only the latest few turns are kept. */
  turns: ReadonlyMap<number, readonly Segment[]>;
  last: number | null;
}

export const NOTHING: Live = { turns: new Map(), last: null };

/** Each conversation's text (by its key) with what came for the session. Every event names its
 * conversation; a gap is of the session, so whatever was being written there may miss some. */
export function received(live: Record<string, Live>, session: string, events: StreamEvent[]): Record<string, Live> {
  const out = { ...live };
  for (const e of events) {
    const keys = "gap" in e ? Object.keys(out).filter((k) => k.startsWith(`${session}/`)) : e.conversation ? [`${session}/${e.conversation}`] : [];
    for (const k of keys) out[k] = applyEvents(out[k] ?? NOTHING, [e]);
  }
  return out;
}

export function applyEvents(live: Live, events: StreamEvent[]): Live {
  const turns = new Map(live.turns);
  let last = live.last;
  for (const e of events) {
    if ("gap" in e) {
      if (last !== null) {
        const segs = turns.get(last);
        const tail = segs?.at(-1);
        if (segs && tail && !tail.ended) turns.set(last, [...segs.slice(0, -1), { ...tail, gap: true }]);
      }
      continue;
    }
    const segs = [...(turns.get(e.turn) ?? [])];
    const tail = segs.at(-1);
    last = e.turn;
    if ("end" in e) {
      if (tail && !tail.ended) segs[segs.length - 1] = { ...tail, ended: true };
      else if (e.n === 0) segs.push({ text: "", ended: true, gap: false }); // an inference without text
    } else if (!tail || tail.ended || e.n === 0) {
      const fresh = { text: e.delta, ended: false, gap: e.n > 0 };
      // n = 0 again without an end: the inference was started over (its Worker was lost)
      if (tail && !tail.ended) segs[segs.length - 1] = fresh;
      else segs.push(fresh);
    } else segs[segs.length - 1] = { ...tail, text: tail.text + e.delta };
    turns.delete(e.turn);
    turns.set(e.turn, segs);
  }
  while (turns.size > 8) turns.delete(turns.keys().next().value!);
  return { turns, last };
}
