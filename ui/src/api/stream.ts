// The session's streamed output (user-api.md "Streamed output"): not committed, a display aid.
import { SignedOut, Unreachable, type Http } from "./http";
import { sleep } from "./session-client";

/** `turn` counts within its conversation. A gap is of the session: whose deltas are gone is not told. */
export type StreamEvent =
  | { id: number; conversation: string; turn: number; n: number; delta: string }
  | { id: number; conversation: string; turn: number; n: number; end: true }
  | { id: number; gap: { from: number; to: number }; next: number };

export function parseEvents(text: string): StreamEvent[] {
  const out: StreamEvent[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data) out.push(JSON.parse(data) as StreamEvent);
  }
  return out;
}

/** Follows the stream until `signal`: long polls, each from where the last one ended. `gone` when
 * the session is not there (any more). */
export async function follow(http: Pick<Http, "send">, session: string, onEvents: (events: StreamEvent[]) => void, signal: AbortSignal, waitS = 20): Promise<"gone"> {
  let from = 0;
  let pause = 500;
  let broken = false;
  const read = async (start: number, wait: number): Promise<StreamEvent[] | null> => {
    const r = await http.send("GET", `/v1/sessions/${session}/stream?from=${start}&wait=${wait}`, undefined, signal);
    if (r.status === 404) return null;
    if (!r.ok) throw new Unreachable();
    return parseEvents(await r.text());
  };
  const after = (events: StreamEvent[], start: number) => events.reduce((n, e) => Math.max(n, "gap" in e ? e.next : e.id + 1), start);
  for (;;) {
    signal.throwIfAborted();
    try {
      if (broken) {
        // The gateway keeps the numbers in memory: one that was restarted counts from 0 again, and
        // would never reach `from`. Its whole buffer then says so.
        const all = await read(0, 0);
        if (all === null) return "gone";
        const last = after(all, 0);
        if (last < from) {
          from = last;
          if (all.length) onEvents(all);
        }
        broken = false;
      }
      const events = await read(from, waitS);
      if (events === null) return "gone";
      from = after(events, from);
      if (events.length) onEvents(events);
      pause = 500;
    } catch (e) {
      if (signal.aborted || e instanceof SignedOut) throw e;
      broken = true;
      await sleep(pause, signal);
      pause = Math.min(pause * 2, 5_000);
    }
  }
}
