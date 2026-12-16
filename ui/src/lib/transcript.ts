// A conversation's history: the transcript its Agent archives, a hash chain of immutable files
// `<seq:08d>-<digest>.json`, each `{event, prev}` (entelia_agent.harness.archived and .transcript).
import type { TranscriptEvent } from "../api/types";
import { parseExact } from "./exact";

const NAME = /^(\d{8})-([0-9a-f]{16})\.json$/;

export interface Link {
  digest: string;
  prev: string;
  event: TranscriptEvent;
}

export const isTranscriptFile = (name: string): boolean => NAME.test(name);

/** The first 16 hex digits of the SHA-256 of the file's text: what its name must say. */
export async function digest(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The file as a link of the chain, or null if its content is not what its name says. */
export async function link(name: string, text: string): Promise<Link | null> {
  const m = NAME.exec(name);
  if (!m || (await digest(text)) !== m[2]) return null;
  const { prev, ...event } = parseExact(text) as TranscriptEvent & { prev: string };
  const told = "resolves" in event ? ({ ...event, kind: "resolution" } as unknown as TranscriptEvent) : (event as TranscriptEvent);
  return { digest: m[2]!, prev, event: told };
}

/** The chains' last events, latest first. One, unless a restore left an abandoned continuation: then
 * the API does not tell which is the conversation's own (it does not give the Agent's head). */
export function tips(links: Iterable<Link>): Link[] {
  const all = [...links];
  const before = new Set(all.map((l) => l.prev));
  return all.filter((l) => !before.has(l.digest)).sort((a, b) => b.event.seq - a.event.seq || (a.digest < b.digest ? -1 : 1));
}

/** The events back from `head`, oldest first, and whether they reach the beginning (a file that is
 * missing or altered ends the chain). */
export function chain(links: Map<string, Link>, head: string): { events: TranscriptEvent[]; complete: boolean } {
  const events: TranscriptEvent[] = [];
  let at = head;
  while (links.has(at)) {
    const l = links.get(at)!;
    events.push(l.event);
    at = l.prev;
  }
  return { events: events.reverse(), complete: at === "" };
}

export function title(text: string): string {
  const line = text.trim().split(/\r?\n/, 1)[0] ?? "";
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line || "Untitled";
}
