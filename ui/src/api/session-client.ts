// A client of the User API for one user in one session: the TypeScript port of
// entelia_session.client.SessionClient (docs/spec/user-api.md §3; proposals/request-identity.md §4).
//
// It reserves lanes, numbers its requests in them, sends the generation it read with every mutating
// call, and remembers each request by a label of its own (sent as `key`, which nothing compares).
// It never sends a request again on its own: after a generation change an `unknown` or `retired` is an
// unknown outcome, for the person to decide.
//
// Beyond the reference client, for a page that lives long and can be reloaded:
// - three lanes: conversations and files use a work lane each, so that a message at work for minutes
//   does not keep hundreds of answered file requests from being released;
// - it releases what was read (`consumed`) by itself, up to its first unread request;
// - a request the session has no room for (R9 `quota`: nothing was done) is sent again a few times under
//   its own number, each time after a release of what was read; then it is the caller's;
// - its lanes and unread requests can be saved and taken up again by the same browser (slots.ts).
import { isGatewayDown, Unreachable, type Answer, type Call } from "./http";
import type { LaneKind, LanesView, LaneView, Outcome, RequestStatus } from "./types";

/** How often a request that found no room is sent again, and how long the first of these waits (ms). */
const ROOM_TRIES = 3;
const ROOM_WAIT_MS = 500;
/** A request sent again still reads `refused` until the session takes it: how long that may be (ms). */
const ROOM_SETTLE_MS = 5_000;

/** The requests a control lane takes (R9). */
const CONTROL = ["respond", "stop", "close", "end", "resolve"];

export type Group = "chat" | "files" | "control";

export interface Body {
  op: string;
  conversation?: string;
  [field: string]: unknown;
}

/** The gateway refused to give a lane: 404 a session not visible, 429 the lane limit, 403. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly answer: { error?: string },
  ) {
    super(answer.error ?? `refused (${status})`);
  }
}

/** Another device or tab holds this user's one open control lane; taking it is the person's choice. */
export class ControlElsewhere extends Error {
  constructor(readonly lane: string) {
    super("Answers and Stop are in use on another device or tab.");
  }
}

export interface Lane {
  id: string;
  group: Group;
  next: number;
  to: number;
  low: number;
}

export interface Sent {
  label: string;
  lane: string;
  seq: number;
  /** The generation it was decided and sent in. */
  generation: number;
  body: Body;
  /** Its outcome was read (or it was refused before it was taken): it may be released. */
  consumed: boolean;
}

/** Nothing was done. `max`: the bytes one such request may have (`too_large`). */
export type NotTaken = { kind: "refused"; status: number; error: string; max?: number };

export type Posted =
  | { kind: "sent" }
  | NotTaken
  /** No answer, or not the gateway's: it may or may not have been taken. */
  | { kind: "unconfirmed" };

export type Settled =
  /** `own`: the session's own answer, not a service's. */
  | { kind: "done"; result: Outcome; own?: boolean; conversation?: string }
  /** Taken in (202), and then there was no room for it (`quota`). */
  | NotTaken
  | { kind: "observed"; observation: NonNullable<RequestStatus["observation"]> }
  /** The generation changed and nothing is known of it: it may or may not have been carried out. */
  | { kind: "unknown" }
  /** Same generation, still not in the record: not taken (a 202 can still end so). */
  | { kind: "missing" };

export interface Saved {
  lanes: Lane[];
  sent: Sent[];
}

export interface Options {
  principal: string;
  pollMs?: number;
  laneTimeoutMs?: number;
  /** How long a request may stay `unknown` in its own generation before it counts as not taken. */
  missingMs?: number;
  releaseMs?: number;
  roomMs?: number;
  roomSettleMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  id?: () => string;
  save?: (state: Saved) => void;
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(t);
      reject(signal!.reason as Error);
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });

export const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export const groupOf = (body: Body): Group => (CONTROL.includes(body.op) ? "control" : body.op === "file" ? "files" : "chat");
const kindOf = (group: Group): LaneKind => (group === "control" ? "control" : "work");
const numberOf = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
const NO_ROOM: NotTaken = { kind: "refused", status: 429, error: "quota" };
const errorOf = (a: Answer): string => (typeof a.body?.error === "string" ? (a.body.error as string) : `http_${a.status}`);

export class SessionClient {
  private readonly lanes = new Map<string, Lane>();
  private readonly current = new Map<Group, Lane>();
  private readonly reserving = new Map<Group, Promise<Lane>>();
  readonly sent = new Map<string, Sent>();
  /** How often each request without room was sent again. */
  private readonly tries = new Map<string, number>();
  private readonly sentAgain = new Map<string, number>();
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly o: Required<Omit<Options, "save">> & Pick<Options, "save">;

  /** `call` takes paths under `/v1/sessions/{id}`. */
  constructor(
    private readonly call: Call,
    options: Options,
  ) {
    this.o = { pollMs: 200, laneTimeoutMs: 60_000, missingMs: 20_000, releaseMs: 2_000, roomMs: ROOM_WAIT_MS, roomSettleMs: ROOM_SETTLE_MS, sleep, now: () => performance.now(), id: randomId, ...options };
  }

  // ---- lanes (R2, R4, R10) -----------------------------------------------------------------------

  /** `GET …/lanes`: `next_seq`, the caller's lanes, the generation and journal length. */
  async view(): Promise<LanesView> {
    const a = await this.call<LanesView & { error?: string }>("GET", "/lanes");
    if (a.status !== 200) throw this.notView(a);
    return a.body;
  }

  private notView(a: Answer): Error {
    return isGatewayDown(a.status) ? new Unreachable() : new Refused(a.status, a.body as { error?: string });
  }

  async generation(): Promise<number> {
    return (await this.view()).generation;
  }

  /** The lanes this client holds. */
  held(): string[] {
    return [...this.lanes.keys()];
  }

  /** Takes up the lanes and unread requests saved by an earlier page of this browser, as far as the
   * session still has them. The caller must hold the slot's lock: no lane is ever used by two clients. */
  async adopt(saved: Saved): Promise<Sent[]> {
    const view = await this.view();
    for (const lane of saved.lanes) {
      const there = view.lanes.find((l) => l.lane === lane.id && l.owner === this.o.principal);
      if (!there) continue;
      const mine: Lane = { ...lane, next: Math.max(lane.next, there.next), to: there.to, low: there.low };
      this.lanes.set(mine.id, mine);
      if (there.open && mine.next < mine.to) this.current.set(mine.group, mine);
    }
    for (const s of saved.sent) {
      this.sent.set(s.label, { ...s });
      this.tries.set(s.label, ROOM_TRIES); // after a reload nothing goes out again but at the person's word
    }
    this.persist();
    return [...this.sent.values()].filter((s) => !s.consumed);
  }

  private persist(): void {
    this.o.save?.({ lanes: [...this.lanes.values()], sent: [...this.sent.values()] });
  }

  /** The open lane of `group`, reserved when there is none or it is full. */
  private lane(group: Group): Promise<Lane> {
    const held = this.current.get(group);
    if (held && held.next < held.to) return Promise.resolve(held);
    let running = this.reserving.get(group);
    if (!running) {
      running = this.reserve(group)
        .catch((e: unknown) => this.shared(group, e))
        .finally(() => this.reserving.delete(group));
      this.reserving.set(group, running);
    }
    return running;
  }

  /** With no room for another lane a message goes into the one this client has for files: a person who
   * closed one place to make room is not refused because the files took it. */
  private async shared(group: Group, e: unknown): Promise<Lane> {
    if (group !== "chat" || !(e instanceof Refused) || e.answer.error !== "lanes") throw e;
    await this.reserving.get("files")?.catch(() => {});
    const held = this.current.get("files");
    if (!held || held.next >= held.to) throw e;
    return held;
  }

  /** One reserve is repeated with the same id and `at` until it is granted; a 409 (another reserve took
   * the number, or a restore) starts again with a new id at the new `next_seq`. */
  private async reserve(group: Group): Promise<Lane> {
    const deadline = this.o.now() + this.o.laneTimeoutMs;
    let asked: { lane: string; body: { at: number; generation: number; kind: LaneKind } } | null = null;
    for (;;) {
      if (!asked) {
        const view = await this.view();
        if (group === "control") {
          const other = view.lanes.find((l) => l.kind === "control" && l.open && l.owner === this.o.principal && !this.lanes.has(l.lane));
          if (other) throw new ControlElsewhere(other.lane);
        }
        asked = { lane: this.o.id(), body: { at: view.next_seq, generation: view.generation, kind: kindOf(group) } };
      }
      const a: Answer<LaneView & { error?: string }> = await this.call("PUT", `/lanes/${asked.lane}`, asked.body);
      if (a.status === 200) {
        const lane: Lane = { id: a.body.lane, group, next: a.body.next, to: a.body.to, low: a.body.low };
        this.lanes.set(lane.id, lane);
        this.current.set(group, lane);
        this.persist();
        return lane;
      }
      if (a.status === 409) asked = null;
      else if (a.status !== 202) throw this.notView(a);
      if (this.o.now() > deadline) throw new Error("The session did not give this app a place to work in. Try again.");
      await this.o.sleep(this.o.pollMs);
    }
  }

  /** The person's choice to answer and stop here: the other client's control lane is closed (what it
   * sent settles) and released as far as it is settled, so that it can go. */
  async takeControl(lane: string): Promise<void> {
    const a = await this.call("POST", `/lanes/${lane}/close`, { generation: await this.generation() });
    if (a.status !== 202 && a.status !== 200 && errorOf(a) !== "lane") throw this.notView(a);
    const deadline = this.o.now() + this.o.laneTimeoutMs;
    for (;;) {
      const there = (await this.view()).lanes.find((l) => l.lane === lane);
      if (!there) return;
      if (!there.open) {
        await this.call("POST", "/requests", { op: "release", lane, below: there.to, generation: await this.generation() });
        return; // refused while something in it is unsettled: it stays, closed, and is in nobody's way
      }
      if (this.o.now() > deadline) throw new Error("The other device's place could not be closed. Try again.");
      await this.o.sleep(this.o.pollMs);
    }
  }

  // ---- requests (R3) -------------------------------------------------------------------------------

  /** A new request labelled `label`. If its lane is gone (removed by a restore, or closed from another
   * device) nothing was submitted and it goes into a new lane: a new request, never a resend of one
   * whose outcome is unknown. */
  async post(label: string, body: Body): Promise<Posted> {
    const group = groupOf(body);
    let posted = await this.send(label, body, group);
    if (posted.kind === "refused" && posted.status === 409 && ["lane", "closed", "released"].includes(posted.error)) {
      this.current.delete(group);
      posted = await this.send(label, body, group);
    }
    return this.untilRoom(label, posted);
  }

  private async untilRoom(label: string, posted: Posted): Promise<Posted> {
    while (posted.kind === "refused" && posted.error === "quota") {
      const again = await this.sendWithRoom(label);
      if (!again) break;
      posted = again;
    }
    return posted;
  }

  /** The request the session had no room for, again under its number once what was read is released;
   * null when that was tried often enough. It then stays unread: `retry` sends it under the same number,
   * so that it can never count twice, and `consumed` gives it up. */
  private async sendWithRoom(label: string, signal?: AbortSignal): Promise<Posted | null> {
    const sent = this.sent.get(label);
    const n = this.tries.get(label) ?? 0;
    if (!sent || n >= ROOM_TRIES) return null;
    this.tries.set(label, n + 1);
    await this.release().catch(() => {});
    await this.o.sleep(this.o.roomMs * 2 ** n, signal);
    this.sentAgain.set(label, this.o.now());
    return this.submit(sent);
  }

  private async send(label: string, body: Body, group: Group): Promise<Posted> {
    const lane = await this.lane(group);
    const generation = await this.generation();
    if (lane.next >= lane.to) return this.send(label, body, group); // filled meanwhile
    const sent: Sent = { label, lane: lane.id, seq: lane.next++, generation, body, consumed: false };
    this.sent.set(label, sent);
    this.persist(); // before it leaves: a reload never uses the number again
    return this.submit(sent);
  }

  /** A refusal for room leaves the request unread, so that its number is kept for another sending. */
  private async submit(sent: Sent): Promise<Posted> {
    const { body, generation } = sent;
    const value = { ...body, key: sent.label, lane: sent.lane, seq: sent.seq, generation };
    let a: Answer<{ error?: string; max_bytes?: unknown; max_body_bytes?: unknown }>;
    try {
      if (body.op === "respond") {
        const { prompt, op: _op, ...rest } = value as typeof value & { prompt: string };
        a = await this.call("POST", `/prompts/${encodeURIComponent(prompt)}`, rest);
      } else if (body.op === "resolve") {
        const { call_id, op: _op, ...rest } = value as typeof value & { call_id: string };
        a = await this.call("POST", `/effects/${encodeURIComponent(call_id)}`, rest);
      } else a = await this.call("POST", "/requests", value);
    } catch (e) {
      if (e instanceof Unreachable) return { kind: "unconfirmed" };
      this.consumed(sent.label); // the credential was refused: nothing was submitted
      throw e;
    }
    if (a.status === 202 || a.status === 200) return { kind: "sent" };
    if (a.status >= 500) return { kind: "unconfirmed" };
    const error = errorOf(a);
    if (error !== "quota") this.consumed(sent.label);
    const max = numberOf(a.body.max_bytes) ?? numberOf(a.body.max_body_bytes);
    return { kind: "refused", status: a.status, error, ...(max === undefined ? {} : { max }) };
  }

  /** The same request again under its own number and generation, at the person's word: if it was
   * taken this changes nothing, and after a restore it is refused. */
  async retry(label: string): Promise<Posted> {
    const sent = this.sent.get(label);
    if (!sent) return { kind: "refused", status: 409, error: "released" };
    this.tries.delete(label);
    this.sentAgain.set(label, this.o.now());
    const posted = await this.untilRoom(label, await this.submit(sent));
    // refused after a restore: what became of the first sending is not known, so it stays unread
    if (posted.kind === "refused" && posted.error === "generation_changed") sent.consumed = false;
    return posted;
  }

  /** The request's status as the session has it now. */
  async status(label: string): Promise<RequestStatus & { restored: boolean }> {
    const sent = this.sent.get(label);
    if (!sent) return { status: "unknown", restored: false };
    const a = await this.call<RequestStatus & { error?: string }>("GET", `/lanes/${sent.lane}/requests/${sent.seq}`);
    if (a.status !== 200) throw this.notView(a);
    return { ...a.body, restored: a.body.generation !== undefined && a.body.generation !== sent.generation };
  }

  /** Waits until the request's outcome can be read. A lost connection is waited out. */
  async settled(label: string, signal?: AbortSignal, onStatus?: (s: RequestStatus) => void): Promise<Settled> {
    let delay = this.o.pollMs / 2;
    let unknownSince: number | null = null;
    for (;;) {
      signal?.throwIfAborted();
      let s: (RequestStatus & { restored: boolean }) | null = null;
      try {
        s = await this.status(label);
      } catch (e) {
        if (!(e instanceof Unreachable)) throw e;
      }
      if (s) {
        onStatus?.(s);
        if (s.status === "done" && s.result !== undefined) return { kind: "done", result: s.result, ...(s.own ? { own: true } : {}), ...(s.conversation ? { conversation: s.conversation } : {}) };
        if (s.observation) return { kind: "observed", observation: s.observation };
        if (s.status === "refused") {
          if (s.restored) return { kind: "unknown" }; // what a later sending did may have been rolled back
          if (this.o.now() - (this.sentAgain.get(label) ?? -Infinity) < this.o.roomSettleMs) {
            await this.o.sleep(this.o.pollMs, signal);
            continue;
          }
          const again = await this.sendWithRoom(label, signal);
          if (!again) return NO_ROOM;
          if (again.kind === "refused" && again.error === "generation_changed") return { kind: "unknown" };
          if (again.kind === "refused" && again.error !== "quota") return again;
          continue;
        }
        if (s.status === "retired") return { kind: "unknown" };
        if (s.status === "unknown") {
          if (s.restored) return { kind: "unknown" };
          unknownSince ??= this.o.now();
          if (this.o.now() - unknownSince > this.o.missingMs) return { kind: "missing" };
        } else unknownSince = null;
      }
      await this.o.sleep(delay, signal);
      delay = Math.min(delay * 1.5, 1_000);
    }
  }

  /** Posts and waits for the answer. A read whose answer had no room (`quota`, the session's own
   * answer) is asked again as a new request once what was read is released. */
  async request(body: Body, signal?: AbortSignal): Promise<Posted | Settled> {
    for (let n = 0; ; n++) {
      const label = this.o.id();
      const posted = await this.post(label, body);
      if (posted.kind === "refused") {
        this.consumed(label);
        return posted;
      }
      const settled = await this.settled(label, signal);
      this.consumed(label);
      if (!(settled.kind === "done" && settled.own && "refused" in settled.result && settled.result.refused === "quota")) return settled;
      if (n >= ROOM_TRIES) return NO_ROOM;
      await this.release().catch(() => {});
      await this.o.sleep(this.o.roomMs * 2 ** n, signal);
    }
  }

  // ---- release (R4) ----------------------------------------------------------------------------------

  /** The outcome was read (and shown): the request may be released. */
  consumed(label: string): void {
    const sent = this.sent.get(label);
    if (!sent) return;
    sent.consumed = true;
    this.tries.delete(label);
    this.sentAgain.delete(label);
    this.persist();
    this.releaseTimer ??= setTimeout(() => {
      this.releaseTimer = undefined;
      void this.release().catch(() => {}); // refused or unreachable: the next one covers it
    }, this.o.releaseMs);
  }

  /** Releases each of the client's lanes up to its first unread request. */
  async release(): Promise<void> {
    for (const lane of [...this.lanes.values()]) {
      const unread = [...this.sent.values()].filter((s) => s.lane === lane.id && !s.consumed).map((s) => s.seq);
      const below = Math.min(lane.next, ...unread);
      if (below <= lane.low) continue;
      const a = await this.call("POST", "/requests", { op: "release", lane: lane.id, below, generation: await this.generation() });
      const gone = a.status === 409 && errorOf(a) === "lane";
      if (a.status !== 200 && a.status !== 202 && !gone) continue;
      lane.low = below;
      for (const s of [...this.sent.values()]) if (s.lane === lane.id && s.seq < below) this.sent.delete(s.label);
      if (gone || below >= lane.to) {
        this.lanes.delete(lane.id);
        if (this.current.get(lane.group) === lane) this.current.delete(lane.group);
      }
      this.persist();
    }
  }

  /** Releases, and waits until the session has dropped what this client read in `group`'s lanes. */
  async released(group: Group): Promise<void> {
    const deadline = this.o.now() + 15_000;
    while (this.o.now() < deadline) {
      await this.release();
      const { lanes } = await this.view();
      const behind = [...this.lanes.values()].some((l) => l.group === group && (lanes.find((x) => x.lane === l.id)?.low ?? l.low) < l.low);
      const read = [...this.sent.values()].some((s) => s.consumed && this.lanes.get(s.lane)?.group === group);
      if (!behind && !read) return;
      await this.o.sleep(this.o.pollMs);
    }
    throw new Error("The session still holds earlier requests. Try again when the agent has finished.");
  }

  /** After `end`: everything settled in the session is released, other clients' lanes too (the person
   * ended it for all of them), so that the session can go. */
  async releaseAll(): Promise<void> {
    const view = await this.view();
    for (const l of view.lanes)
      if (l.next > l.low) await this.call("POST", "/requests", { op: "release", lane: l.lane, below: l.next, generation: view.generation });
    this.sent.clear();
    this.persist();
  }

  dispose(): void {
    clearTimeout(this.releaseTimer);
    this.releaseTimer = undefined;
  }
}
