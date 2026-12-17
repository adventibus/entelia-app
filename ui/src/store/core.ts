// The app's work between the API and the screens: sign-in, the session, conversations, prompts,
// files. One instance per page. Everything it learns goes into the store (state.ts).
import { TokenAuth, type Auth } from "../api/auth";
import { getConfig, Http, SignedOut, Unreachable } from "../api/http";
import { OidcAuth, OidcError } from "../api/oidc";
import { ControlElsewhere, randomId, Refused, SessionClient, sleep, type Body, type Posted, type Sent, type Settled } from "../api/session-client";
import { claimSlot, forgetSlots, leaveSlots } from "../api/slots";
import { follow } from "../api/stream";
import type { Effects, Me, Outcome, Prompt, SessionInfo, LocalStatus, LaneView } from "../api/types";
import { draft } from "../lib/drafts";
import { effectRefusal } from "../lib/effects";
import { limiter } from "../lib/limit";
import { asText, fromBase64, PART } from "../lib/files";
import { received } from "../lib/stream-text";
import { chain, isTranscriptFile, link, tips, title, type Link } from "../lib/transcript";
import { errorOf, type LocalSettings } from "../settings/local";
import { initial, open, unanswered, useApp, working, type Conversation, type Resolving, type Send, type SessionEffect, type State } from "./state";
import { message, outcomeError, refusal, unkept } from "./words";

const set = useApp.setState;
const get = useApp.getState;

export class FileError extends Error {
  constructor(
    text: string,
    /** The effect may have happened. */
    readonly uncertain = false,
    readonly code = "",
  ) {
    super(text);
  }
}

interface Remembered {
  session?: string;
  titles: Record<string, string>;
  closed: string[];
}

const blank = (key: string, session: string, id: string | null): Conversation => ({
  key, session, id, title: null, empty: false, closed: false, load: "no", progress: null, error: null, events: [], complete: true, tips: [], head: null, sends: [], stopping: false, idleAt: null,
});

/** From here a file's content counts as large (bytes, as sent). */
/** After this long an answer is waiting for something, and that is said. */
const SLOW = 6_000;
const LARGE = 64 * 1024;
const READS = new Set(["read", "list", "stat"]);

export class Core {
  auth: Auth | null = null;
  http: Http | null = null;
  private stopped = new AbortController();
  private readonly clients = new Map<string, Promise<SessionClient>>();
  private readonly watched = new Map<string, AbortController>();
  private readonly links = new Map<string, Map<string, Link>>();
  private readonly refreshing = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();
  private readonly pollers = new Set<string>();
  private readonly listedDirs = new Map<string, string[]>();
  private readonly titling = new Set<string>();
  private readonly files = limiter(6);
  private readonly large = limiter(1);
  private readonly titles = limiter(3);
  private readonly resolved = new Set<string>();
  private restarting = false;
  private starting = 0;
  private generation: number | null = null;
  private making: Promise<string> | null = null;
  private listing: Promise<void> | null = null;
  /** What waits for the person to take the control lane here. */
  private wanted: (() => Promise<void>) | null = null;
  private lastListed = 0;

  // ---- start and sign-in -------------------------------------------------------------------------

  async start(): Promise<void> {
    set({ ...initial }, true);
    try {
      const config = await getConfig();
      set({ config });
      if (!window.isSecureContext) throw new Error("This address is not secure. Open the app over https, or on this machine as http://127.0.0.1.");
      if (config.auth.kind === "token") {
        const auth = new TokenAuth();
        this.auth = auth;
        if (!auth.present) return set({ phase: { at: "signin" } });
      } else {
        const auth = new OidcAuth(config.auth);
        this.auth = auth;
        let done = false;
        try {
          done = await auth.complete();
        } catch (e) {
          auth.signOut();
          return set({ phase: { at: "signin", error: e instanceof OidcError ? e.message : "The sign-in could not be completed." } });
        }
        if (!done) {
          if (!auth.wasActive) return set({ phase: { at: "signin" } });
          return await this.signIn(); // a reload lost the tokens; the issuer still knows the person
        }
      }
      await this.enter();
    } catch (e) {
      set({ phase: { at: "broken", error: e instanceof Unreachable ? "The app's server cannot be reached." : message(e) } });
    }
  }

  async signIn(token?: string): Promise<void> {
    const auth = this.auth;
    if (auth instanceof TokenAuth) {
      if (!token?.trim()) return;
      auth.use(token);
      await this.enter();
    } else if (auth instanceof OidcAuth) {
      try {
        await auth.signIn();
      } catch (e) {
        set({ phase: { at: "signin", error: message(e) } });
      }
    }
  }

  /** Again after the sign-in ended in the middle of work. With a token the page goes on where it was;
   * with OpenID Connect it is left and comes back to the same place, with what was typed. */
  async signInAgain(token?: string): Promise<void> {
    if (this.auth instanceof TokenAuth) {
      if (!token?.trim()) return;
      this.auth.use(token);
      const a = await this.http!.call<Me>("GET", "/v1/me");
      if (a.status === 200 && a.body.principal !== get().me?.principal) return location.reload(); // someone else
      set({ signedOut: false });
    } else await this.signIn();
  }

  signOut(): void {
    this.auth?.signOut(true);
    const me = get().me;
    if (me) for (const k of [this.memoryKey(me.principal), `entelia.uploads/${encodeURIComponent(me.principal)}`]) localStorage.removeItem(k);
    draft.clear();
    this.stop();
    if (me) leaveSlots(me.principal);
    set({ ...initial, config: get().config, phase: { at: "signin" } }, true);
  }

  stop(): void {
    this.stopped.abort(new DOMException("stopped", "AbortError"));
    this.stopped = new AbortController();
    for (const c of this.clients.values()) void c.then((x) => x.dispose()).catch(() => {});
    for (const m of [this.clients, this.watched, this.links, this.refreshing, this.listedDirs]) m.clear();
    for (const s of [this.again, this.pollers, this.titling]) s.clear();
    this.generation = null;
    this.resolved.clear();
    this.making = this.listing = this.wanted = null;
  }

  private async enter(): Promise<void> {
    const http = new Http(this.auth!);
    http.onReach = (reach) => {
      if (get().reach !== reach) set({ reach });
    };
    http.onSignedOut = () => {
      if (!get().signedOut && get().phase.at === "ready") set({ signedOut: true });
    };
    this.http = http;
    try {
      const local = Boolean(get().config?.settings);
      if (local && !(await this.localReady())) return;
      const me = await this.retrying(() => http.call<Me>("GET", "/v1/me"));
      set({ me: me.body, name: this.auth instanceof OidcAuth ? (this.auth.name ?? me.body.principal) : null, phase: { at: "ready" } });
      if (local) void this.watchLocal().catch(() => {});
      await this.enterSession();
    } catch (e) {
      if (e instanceof SignedOut) {
        this.auth!.signOut();
        set({ phase: { at: "signin", error: this.auth!.kind === "token" ? "This token is not accepted. Open the app again from its window or link." : "Your account is not accepted here." } });
      } else if (!isAbort(e)) throw e;
    }
  }

  /** Until the system answers: a start-up or a lost connection is waited out, and said. */
  private async retrying<T>(f: () => Promise<{ status: number; body: T }>): Promise<{ status: number; body: T }> {
    const signal = this.stopped.signal;
    for (let wait = 300; ; wait = Math.min(wait * 1.6, 3000)) {
      signal.throwIfAborted();
      try {
        const a = await f();
        if (a.status < 500) {
          if (a.status >= 400) throw new Error(refusal((a.body as { error?: string })?.error ?? `http_${a.status}`));
          return a;
        }
      } catch (e) {
        if (!(e instanceof Unreachable)) throw e;
      }
      await sleep(wait, signal);
    }
  }

  // ---- the local installation ----------------------------------------------------------------------

  async localStatus(): Promise<LocalStatus | null> {
    const a = await this.http!.call<LocalStatus>("GET", "/local/status");
    return a.status === 200 ? a.body : null;
  }

  /** Follows the installation's start; false when it waits for the person (settings). An error may be
   * repaired from outside: it is followed on. */
  private async localReady(): Promise<boolean> {
    const signal = this.stopped.signal;
    const mine = ++this.starting; // a start asked for anew takes over
    for (;;) {
      signal.throwIfAborted();
      let s: LocalStatus | null = null;
      try {
        s = await this.localStatus();
      } catch (e) {
        if (!(e instanceof Unreachable)) throw e;
      }
      if (mine !== this.starting) return false;
      if (s) {
        if (s.state === "ready") return true;
        // a system that runs and has a trouble: what is there is shown, with the reason over it
        if (s.state === "error" && (await this.hasSessions())) {
          set({ local: s });
          return true;
        }
        if (mine !== this.starting) return false;
        const { phase } = get();
        if (phase.at !== "local" || phase.status.state !== s.state || phase.status.error !== s.error) set({ phase: { at: "local", status: s } });
        if (s.state === "settings") return false;
      }
      await sleep(700, signal);
    }
  }

  private async hasSessions(): Promise<boolean> {
    const a = await this.http!.call<{ sessions?: SessionInfo[] }>("GET", "/v1/sessions").catch((e) => {
      if (e instanceof Unreachable) return null;
      throw e;
    });
    return a?.status === 200 && Boolean(a.body.sessions?.length);
  }

  /** The installation after it was ready: a trouble is said as long as it lasts. */
  private async watchLocal(): Promise<void> {
    const signal = this.stopped.signal;
    for (;;) {
      await sleep(document.hidden ? 15_000 : get().local ? 1_500 : 4_000, signal);
      if (get().signedOut || this.restarting) continue;
      const s = await this.localStatus().catch(() => null);
      if (!s || this.restarting || s.state === "starting") continue; // a part that comes back is said as that, if it lasts
      const before = get().local;
      if (s.state === "ready") {
        if (!before) continue;
        set({ local: null });
        if (before.state === "error") {
          void this.list(true);
          for (const c of Object.values(get().conversations)) if (c.load !== "no") void this.refresh(c.key);
        }
      } else if (before?.state !== s.state || before.error !== s.error) set({ local: s });
    }
  }

  /** While a conversation waits, whether it is the model that does not answer (a wrong address or key). */
  private async askModel(busy: boolean): Promise<void> {
    if (!get().config?.settings || get().signedOut) return;
    let error: string | null = null;
    if (busy) {
      const a = await this.http!.call<LocalSettings>("GET", "/local/settings");
      if (a.status !== 200) return;
      error = errorOf(a.body.model?.state);
    }
    if (get().modelError !== error) set({ modelError: error });
  }

  /** After the first settings were saved: follow the start, then go on. */
  async continueLocal(): Promise<void> {
    set({ phase: { at: "local", status: { state: "starting" } } });
    await this.enter().catch((e) => set({ phase: { at: "broken", error: message(e) } }));
  }

  /** After a change of the settings: the Workers restart, and the screens say so until they are back. */
  async followRestart(): Promise<void> {
    const signal = this.stopped.signal;
    set({ local: { state: "starting" } });
    this.restarting = true;
    try {
      for (;;) {
        await sleep(700, signal);
        const s = await this.localStatus().catch(() => null);
        if (!s) continue;
        set({ local: s.state === "ready" ? null : s });
        if (s.state !== "starting") return;
      }
    } finally {
      this.restarting = false;
    }
  }

  // ---- what this browser remembers (never a credential; forgotten at sign-out) ---------------------

  private memoryKey(principal: string): string {
    return `entelia.memory/${encodeURIComponent(principal)}`;
  }

  private memory(): Remembered {
    try {
      const m = JSON.parse(localStorage.getItem(this.memoryKey(get().me!.principal)) ?? "{}") as Partial<Remembered>;
      return { titles: {}, closed: [], ...m };
    } catch {
      return { titles: {}, closed: [] };
    }
  }

  private remember(change: (m: Remembered) => void): void {
    const m = this.memory();
    change(m);
    try {
      localStorage.setItem(this.memoryKey(get().me!.principal), JSON.stringify(m));
    } catch {
      // a reload finds it again in the transcripts
    }
  }

  // ---- the session ------------------------------------------------------------------------------------

  async readSessions(): Promise<SessionInfo[]> {
    const a = await this.retrying(() => this.http!.call<{ sessions: SessionInfo[] }>("GET", "/v1/sessions"));
    set({ sessions: a.body.sessions });
    return a.body.sessions;
  }

  async enterSession(): Promise<void> {
    set({ sessionError: null });
    try {
      const sessions = await this.readSessions();
      forgetSlots(get().me!.principal, new Set(sessions.map((s) => s.session)));
      await this.currentSession();
      for (const s of get().sessions) if (!s.ended) this.watch(s.session);
      await this.list(true);
    } catch (e) {
      if (isAbort(e) || e instanceof SignedOut) return;
      set({ sessionError: message(e) });
    }
  }

  /** The session new work goes to: the one used before, else any of the person's that takes work, else a
   * new one. */
  currentSession(): Promise<string> {
    const s = get();
    if (s.session && s.sessions.some((x) => x.session === s.session && x.ready)) return Promise.resolve(s.session);
    this.making ??= this.findSession().finally(() => (this.making = null));
    return this.making;
  }

  private async findSession(): Promise<string> {
    const signal = this.stopped.signal;
    const usable = (await this.readSessions()).filter((s) => !s.ended);
    const before = this.memory().session;
    let id = (usable.find((s) => s.session === before) ?? usable.find((s) => s.ready) ?? usable[0])?.session;
    if (!id) {
      const a = await this.http!.call<{ session?: string; error?: string }>("POST", "/v1/sessions", {});
      if (a.status !== 202 || !a.body.session) throw new Error(a.status === 403 ? "Your account may not start a session here." : "A session could not be started. Try again.");
      id = a.body.session;
    }
    const deadline = performance.now() + 120_000;
    for (;;) {
      const a = await this.retrying(async () => {
        const r = await this.http!.call<{ ready?: boolean }>("GET", `/v1/sessions/${id}`);
        return r.status === 404 ? { status: 200, body: { ready: false } } : r;
      });
      if (a.body.ready) break;
      if (performance.now() > deadline) throw new Error("The session did not start. Try again.");
      await sleep(250, signal);
    }
    const sessions = get().sessions.filter((s) => s.session !== id);
    set({ session: id, sessions: [...sessions, { session: id, ready: true, ended: false }] });
    this.remember((m) => (m.session = id));
    this.watch(id);
    return id;
  }

  client(session: string): Promise<SessionClient> {
    let c = this.clients.get(session);
    if (!c) {
      c = this.makeClient(session);
      this.clients.set(session, c);
      c.catch(() => this.clients.delete(session));
    }
    return c;
  }

  private async makeClient(session: string): Promise<SessionClient> {
    const principal = get().me!.principal;
    const slot = await claimSlot(principal, session);
    const client = new SessionClient((method, path, body, signal) => this.http!.call(method, `/v1/sessions/${session}${path}`, body, signal), {
      principal,
      save: slot.save,
    });
    if (slot.saved) {
      const unread = await client.adopt(slot.saved);
      for (const s of unread) void this.resume(client, session, s).catch(() => {});
    }
    return client;
  }

  /** A request of before a reload: its outcome is still to be read. */
  private async resume(client: SessionClient, session: string, s: Sent): Promise<void> {
    if (s.body.op === "message" && typeof s.body.conversation === "string" && typeof s.body.text === "string") {
      const key = `${session}/${s.body.conversation}`;
      this.ensure(session, s.body.conversation);
      this.change(key, (c) => (c.sends.some((x) => x.label === s.label) ? {} : { sends: [...c.sends, { label: s.label, text: String(s.body.text), state: "taken" }] }));
      return this.followSend(client, key, s.label);
    }
    await client.settled(s.label, this.stopped.signal);
    client.consumed(s.label);
    if (s.body.op === "end") await client.releaseAll();
  }

  /** Follows a live session: its stream, its prompts, and whether it is still there. */
  private watch(session: string): void {
    if (this.watched.has(session)) return;
    const stop = new AbortController();
    this.watched.set(session, stop);
    const signal = AbortSignal.any([stop.signal, this.stopped.signal]);
    void follow(this.http!, session, (events) => {
      set((s) => ({ live: received(s.live, session, events) }));
      // an inference ended: its calls, or the answer, are being archived
      if (events.some((e) => "end" in e || "gap" in e)) this.refreshWorking(session);
    }, signal).catch(() => {});
    void this.watchPrompts(session, signal).catch(() => {});
  }

  private async watchPrompts(session: string, signal: AbortSignal): Promise<void> {
    for (;;) {
      signal.throwIfAborted();
      try {
        const a = await this.http!.call<{ prompts: Prompt[]; generation: number }>("GET", `/v1/sessions/${session}/prompts`, undefined, signal);
        if (a.status === 404) return this.gone(session);
        if (a.status === 200) {
          this.sawGeneration(a.body.generation);
          const mine = a.body.prompts.map((p) => ({ ...p, session }));
          const before = get().prompts.filter((p) => p.session === session);
          if (JSON.stringify(before) !== JSON.stringify(mine)) set((s) => ({ prompts: [...s.prompts.filter((p) => p.session !== session), ...mine] }));
          const known = new Set(before.map((p) => p.prompt));
          for (const p of mine) if (p.status === "pending" && p.conversation !== null && !known.has(p.prompt)) this.asked(session, p.conversation);
        }
      } catch (e) {
        if (signal.aborted) throw e;
        if (e instanceof SignedOut) await this.signedInAgain(signal);
      }
      const busy = Object.values(get().conversations).some((c) => c.session === session && working(c));
      await this.askEffects(session, signal).catch((e) => {
        if (signal.aborted) throw e;
      });
      await this.askModel(busy).catch(() => {});
      await sleep(busy ? 1_000 : document.hidden ? 15_000 : 4_000, signal);
    }
  }

  /** The session's uncertain actions. Who may not settle them is not shown them (403). */
  private async askEffects(session: string, signal: AbortSignal): Promise<void> {
    const a = await this.http!.call<Effects>("GET", `/v1/sessions/${session}/effects`, undefined, signal);
    if (a.status !== 200 && a.status !== 403) return; // an outage says nothing about them
    const mine = a.status === 200 ? a.body.unresolved.filter((e) => !this.resolved.has(e.call_id)).map((e) => ({ ...e, session })) : [];
    const gone = a.status === 200 ? (a.body.effects_abandoned ?? []).map((e) => ({ ...e, session })) : [];
    const before = get();
    const of = <T extends { session: string }>(l: T[]) => l.filter((e) => e.session === session);
    const known = new Set(of(before.effects).map((e) => e.call_id));
    if (JSON.stringify([of(before.effects), of(before.abandoned)]) !== JSON.stringify([mine, gone]))
      set((s) => ({ effects: [...s.effects.filter((e) => e.session !== session), ...mine], abandoned: [...s.abandoned.filter((e) => e.session !== session), ...gone] }));
    for (const e of mine) if (e.conversation !== null && !known.has(e.call_id)) this.asked(session, e.conversation);
  }

  /** A question came from this conversation: it is listed, and what it has done until now is read. */
  private asked(session: string, id: string): void {
    this.ensure(session, id);
    const key = `${session}/${id}`;
    void (async () => {
      await this.refresh(key);
      this.poll(key);
      if (get().conversations[key]?.events.length) return;
      await sleep(2_000, this.stopped.signal); // its message may be archived a moment after it asks
      await this.refresh(key);
      this.poll(key);
    })().catch(() => {});
  }

  private async signedInAgain(signal: AbortSignal): Promise<void> {
    while (get().signedOut) await sleep(500, signal);
  }

  /** A restore put the system back: what was read may be gone, so it is read again. */
  private sawGeneration(generation: number | undefined): void {
    if (generation === undefined) return;
    const before = this.generation;
    this.generation = generation;
    if (before === null || generation === before) return;
    set({ restored: true, live: {}, resolving: {} });
    this.resolved.clear(); // what was settled since then is open again
    this.listedDirs.clear();
    void this.list(true);
    for (const c of Object.values(get().conversations)) if (c.load === "yes") void this.refresh(c.key);
  }

  private gone(session: string): void {
    this.watched.get(session)?.abort(new DOMException("gone", "AbortError"));
    this.watched.delete(session);
    void this.clients.get(session)?.then((c) => c.dispose());
    this.clients.delete(session);
    set((s) => ({
      sessions: s.sessions.filter((x) => x.session !== session),
      prompts: s.prompts.filter((p) => p.session !== session),
      effects: s.effects.filter((e) => e.session !== session),
      abandoned: s.abandoned.filter((e) => e.session !== session),
      session: s.session === session ? null : s.session,
    }));
  }

  /** The person's choice: every conversation of the session closes; its history and files stay. */
  async endSession(session: string): Promise<void> {
    const client = await this.client(session);
    const out = await this.controlled(session, () => this.endSession(session), () => client.request({ op: "end" }));
    if (out.kind === "refused" && out.error !== "ended") throw new Error(refusal(out.error));
    if (out.kind === "unknown" || out.kind === "missing") throw new Error("Whether the session ended is not known. Look again in a moment.");
    await client.releaseAll();
    set((s) => ({ sessions: s.sessions.map((x) => (x.session === session ? { ...x, ready: false, ended: true } : x)), session: s.session === session ? null : s.session }));
    this.remember((m) => {
      if (m.session === session) delete m.session;
    });
    await this.currentSession();
  }

  /** Runs a control request; if another device holds the control lane, the person is asked. */
  private async controlled<T>(session: string, again: () => Promise<void>, f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (e instanceof ControlElsewhere) {
        this.wanted = again;
        set({ control: { session, lane: e.lane } });
      }
      throw e;
    }
  }

  /** The person chose this page: it takes the place, and does what was asked for. */
  async takeControl(): Promise<void> {
    const c = get().control;
    if (!c) return;
    await (await this.client(c.session)).takeControl(c.lane);
    set({ control: null });
    const again = this.wanted;
    this.wanted = null;
    await again?.();
  }

  leaveControl(): void {
    this.wanted = null;
    set({ control: null });
  }

  private laneTrouble(session: string, e: unknown): void {
    if (e instanceof Refused && e.status === 429) set({ lanesFull: session });
    if (e instanceof Refused && e.status === 404) this.gone(session);
  }

  async lanes(session: string): Promise<LaneView[]> {
    return (await (await this.client(session)).view()).lanes;
  }

  async closeLane(session: string, lane: string): Promise<void> {
    await (await this.client(session)).takeControl(lane);
    if (!get().lanesFull) return;
    set({ lanesFull: null });
    void this.list(true);
  }

  // ---- files (user-api.md "Files") ---------------------------------------------------------------------

  /** One file request in the current session; its answer's `ok`. Reading again is harmless, so a read
   * that was not carried out is asked once more; a write or delete never is. `bytes`: what its content
   * takes as it is sent. */
  async file<T = Record<string, unknown>>(action: string, path: string, fields: Record<string, unknown> = {}, bytes = 0): Promise<T> {
    if (bytes < LARGE) return this.files(() => this.askFile<T>(action, path, fields));
    return this.large(() => this.alone(() => this.askFile<T>(action, path, fields)));
  }

  /** A session holds every request and answer until it is released, and has room for about two large
   * ones: they go one at a time, each released before the next. */
  private async alone<T>(f: () => Promise<T>): Promise<T> {
    const settle = async () => (await this.client(await this.currentSession())).released("files");
    await settle();
    try {
      return await f();
    } finally {
      await settle().catch(() => {});
    }
  }

  private async askFile<T>(action: string, path: string, fields: Record<string, unknown>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const session = await this.currentSession();
      let out: Posted | Settled;
      try {
        out = await (await this.client(session)).request({ op: "file", action, path, ...fields }, this.stopped.signal);
      } catch (e) {
        this.laneTrouble(session, e);
        if (attempt === 0 && e instanceof Refused && e.status === 404) continue; // the session went: in a new one
        throw e;
      }
      if (out.kind === "done") {
        if ("ok" in out.result) return (out.result.ok ?? {}) as T;
        const unsure = "uncertain" in out.result || (unkept(out.result, out.own) && !READS.has(action));
        throw new FileError(outcomeError(out.result, out.own), unsure, "refused" in out.result ? String(out.result.refused) : "");
      }
      if (out.kind === "refused" && out.error === "ended") set((s) => ({ session: s.session === session ? null : s.session }));
      const lasting = out.kind === "refused" && ["quota", "too_large"].includes(out.error);
      if (READS.has(action) && attempt < 2 && !lasting) continue;
      if (out.kind === "refused") throw new FileError(refusal(out.error, out.max), false, out.error);
      throw out.kind === "missing" ? new FileError("The request was not taken. Try again.") : new FileError("It may or may not have happened: the connection or the system was interrupted. Look before doing it again.", true);
    }
  }

  /** The whole file, in parts of their own requests if it is large. Bytes, so that no character is cut at
   * a part's edge. All parts are of one `version`: when the file changes meanwhile it is read anew, then
   * given up. The parts are the browser's to keep (a Blob), so a large file need not fit in memory. */
  async readWhole(path: string, size: number, onProgress: (done: number, of: number) => void = () => {}, signal?: AbortSignal): Promise<Blob> {
    let part = PART;
    attempts: for (let attempt = 0; attempt < 5; attempt++) {
      const parts: Blob[] = [];
      let at = 0;
      let first: { size: number; version?: string } | null = null;
      do {
        signal?.throwIfAborted();
        let r: { data: string; size: number; next: number; version?: string };
        try {
          r = await this.file("read", path, { encoding: "base64", offset: at, length: part }, Math.min(part, Math.max(size - at, 1)) * 1.4);
        } catch (e) {
          // a deployment may take less in one answer, and says how much
          const most = e instanceof FileError ? /^too_large: .* at most (\d+) in one read/.exec(e.code) : null;
          if (!most || Number(most[1]) < 1 || Number(most[1]) >= part) throw e;
          part = Number(most[1]);
          continue;
        }
        if (first && (r.version !== first.version || r.size !== first.size)) continue attempts;
        first ??= r;
        const bytes = fromBase64(r.data);
        if (r.next !== at + bytes.length || (bytes.length === 0 && r.next < r.size)) throw new FileError("The file could not be read: its parts do not fit together.");
        parts.push(new Blob([bytes]));
        at = r.next;
        onProgress(at, r.size);
      } while (!first || at < first.size);
      return new Blob(parts, { type: "application/octet-stream" });
    }
    throw new FileError("The file is being changed while it is read. Try again when it is finished.");
  }

  /** A text file, whole. */
  async readText(path: string): Promise<string> {
    try {
      return (await this.file<{ text: string }>("read", path)).text;
    } catch (e) {
      const size = e instanceof FileError ? /^too_large: (\d+) bytes/.exec(e.code) : null;
      if (!size) throw e;
      const text = asText(new Uint8Array(await (await this.readWhole(path, Number(size[1]))).arrayBuffer()));
      if (text === null) throw new FileError("The file is not text.");
      return text;
    }
  }

  async names(path: string): Promise<string[]> {
    return (await this.file<{ names: string[] }>("list", path)).names;
  }

  // ---- the list of conversations ---------------------------------------------------------------------------

  /** From the archived transcripts, so that another device or a reload finds them all. The folders of
   * sessions that are gone do not change: they are read once. */
  list(force = false): Promise<void> {
    if (!force && Date.now() - this.lastListed < 10_000) return Promise.resolve();
    this.listing ??= this.readList()
      .then(() => set({ listed: true, listError: null }))
      .catch((e) => {
        if (!isAbort(e) && !(e instanceof SignedOut)) set({ listed: true, listError: message(e) });
      })
      .finally(() => {
        this.listing = null;
        this.lastListed = Date.now();
      });
    return this.listing;
  }

  private async readList(): Promise<void> {
    const root = `${get().me!.home}/conversations`;
    const sessions = await this.names(root);
    const live = new Set(get().sessions.map((s) => s.session));
    await Promise.all(
      sessions.map(async (session) => {
        let ids = live.has(session) ? undefined : this.listedDirs.get(session);
        if (!ids) {
          ids = await this.names(`${root}/${session}`);
          this.listedDirs.set(session, ids);
        }
        for (const id of ids) this.ensure(session, id);
      }),
    );
  }

  private ensure(session: string, id: string): void {
    const key = `${session}/${id}`;
    if (get().conversations[key]) return;
    const m = this.memory();
    set((s) => ({ conversations: { ...s.conversations, [key]: { ...blank(key, session, id), title: m.titles[key] ?? null, closed: m.closed.includes(key) } } }));
  }

  private change(key: string, f: (c: Conversation) => Partial<Conversation>): void {
    set((s) => {
      const c = s.conversations[key];
      return c ? { conversations: { ...s.conversations, [key]: { ...c, ...f(c) } } } : {};
    });
  }

  /** The title of a conversation that is in view: its first message. A few at a time, each to its end, so
   * that the first ones in the list have theirs soon. One that cannot be read is asked for again. */
  async title(key: string): Promise<void> {
    if (this.titling.has(key)) return;
    this.titling.add(key);
    const signal = this.stopped.signal;
    try {
      for (let wait = 3_000; ; wait = Math.min(wait * 2, 60_000)) {
        try {
          return await this.titles(() => this.readTitle(key));
        } catch (e) {
          if (isAbort(e)) return;
          this.change(key, () => ({ titleFailed: true }));
        }
        await sleep(wait, signal);
      }
    } catch {
      // the page is left
    } finally {
      this.titling.delete(key);
    }
  }

  private async readTitle(key: string): Promise<void> {
    const c = get().conversations[key];
    if (!c || c.title !== null || c.id === null) return;
    const dir = this.folder(c);
    const first = (await this.names(dir)).filter(isTranscriptFile).sort()[0];
    if (!first) return this.change(key, () => ({ empty: true, titleFailed: false }));
    const l = await link(first, await this.readText(`${dir}/${first}`));
    if (l?.event.kind === "user") this.titled(key, l.event.text);
    else this.change(key, () => ({ titleFailed: true })); // the file is not what its name says: no use in asking again
  }

  private titled(key: string, text: string): void {
    if (get().conversations[key]?.title) return;
    this.change(key, () => ({ title: title(text), empty: false, titleFailed: false }));
    this.remember((m) => (m.titles[key] = title(text)));
  }

  private folder(c: Conversation): string {
    return `${get().me!.home}/conversations/${c.session}/${c.id}/transcript`;
  }

  // ---- a conversation's history ---------------------------------------------------------------------------

  /** Reads what the transcript has that is not here yet. Asked again while it runs, it runs once more. */
  refresh(key: string): Promise<void> {
    const running = this.refreshing.get(key);
    if (running) {
      this.again.add(key);
      return running;
    }
    const run = (async () => {
      do {
        this.again.delete(key);
        await this.readTranscript(key);
      } while (this.again.has(key));
    })().finally(() => this.refreshing.delete(key));
    this.refreshing.set(key, run);
    return run;
  }

  async openConversation(key: string): Promise<void> {
    const [session = "", id = ""] = key.split("/");
    if (session === "opening") return;
    this.ensure(session, id);
    await this.refresh(key);
    this.poll(key);
  }

  private async readTranscript(key: string): Promise<void> {
    const c = get().conversations[key];
    if (!c || c.id === null) return;
    if (c.load !== "yes") this.change(key, () => ({ load: "loading", error: null }));
    let have = this.links.get(key);
    if (!have) this.links.set(key, (have = new Map()));
    try {
      const dir = this.folder(c);
      const missing = (await this.names(dir)).filter(isTranscriptFile).filter((n) => !have.has(n.slice(9, 25)));
      let done = 0;
      const progress = () => get().conversations[key]?.load === "loading" && missing.length > 8 && this.change(key, () => ({ progress: { done, total: missing.length } }));
      progress();
      const before = new Set(have.keys());
      const read = await Promise.all(
        missing.map(async (n) => {
          const l = await link(n, await this.readText(`${dir}/${n}`));
          done++;
          progress();
          return l;
        }),
      );
      for (const l of read) if (l) have.set(l.digest, l);
      this.arrange(key, have, before);
    } catch (e) {
      if (isAbort(e)) return;
      this.change(key, (x) => (x.load === "yes" ? {} : { load: "error", error: e instanceof SignedOut ? null : message(e), progress: null }));
    }
  }

  private arrange(key: string, have: Map<string, Link>, before: Set<string>): void {
    const c = get().conversations[key];
    if (!c) return;
    const ends = tips(have.values());
    // the continuation that grew while we looked is the one at work; else the one shown before; else the longest
    const grew = before.size ? ends.find((t) => !before.has(t.digest)) : undefined;
    const head = grew?.digest ?? (ends.some((t) => t.digest === c.head) ? c.head : (ends[0]?.digest ?? null));
    this.show(key, have, head);
  }

  /** Shows the continuation that ends with `head`. */
  choose(key: string, head: string): void {
    const have = this.links.get(key);
    if (have) this.show(key, have, head);
  }

  private show(key: string, have: Map<string, Link>, head: string | null): void {
    const { events, complete } = head ? chain(have, head) : { events: [], complete: true };
    this.change(key, (c) => {
      // messages sent here, found in the transcript: shown there from now on
      const used = new Set(c.sends.flatMap((s) => (s.seq === undefined ? [] : [s.seq])));
      const known = c.events.at(-1)?.seq ?? -1;
      let idleAt = c.idleAt;
      const fresh = events.filter((e) => e.kind === "user" && !used.has(e.seq) && (e.seq > known || c.load !== "yes"));
      let sends = c.sends.map((s) => {
        if (s.seq !== undefined || s.state === "refused" || s.state === "missing") return s;
        const i = fresh.findLastIndex((e) => e.kind === "user" && e.text === s.text);
        // with several equal texts the earliest of this page's sends takes the earliest new event
        const j = c.load === "yes" ? fresh.findIndex((e) => e.kind === "user" && e.text === s.text) : i;
        if (j < 0) return s;
        const [e] = fresh.splice(j, 1);
        // Being archived says that it was taken, so it confirms an unconfirmed one. It does not say what
        // became of it: one that a restore made unknown stays so, unless its answer is there too.
        const told = s.state === "unconfirmed" || (s.state === "unknown" && events.some((x) => x.kind === "answer" && x.seq > e!.seq));
        if (s.state === "unknown" && !told) idleAt = events.at(-1)!.seq; // nobody works on it
        return { ...s, seq: e!.seq, ...(told ? { state: "taken" as const } : {}) };
      });
      // a send is over once the transcript has its answer
      sends = sends.filter((s) => s.seq === undefined || !(s.state === "answered" || s.state === "taken") || !events.some((e) => e.kind === "answer" && e.seq > s.seq!));
      return { events, complete, head, tips: tips(have.values()).map((t) => ({ digest: t.digest, seq: t.event.seq })), load: "yes", progress: null, error: null, sends, idleAt };
    });
    const first = events[0];
    if (first?.kind === "user") this.titled(key, first.text);
    const c = get().conversations[key];
    if (c && !working(c)) this.forgetStream(key);
  }

  private forgetStream(key: string): void {
    if (get().live[key]) set((s) => ({ live: Object.fromEntries(Object.entries(s.live).filter(([k]) => k !== key)) }));
  }

  private refreshWorking(session: string): void {
    for (const c of Object.values(get().conversations)) if (c.session === session && c.id && c.load === "yes" && working(c)) void this.refresh(c.key);
  }

  /** While it works, its transcript is read again and again (the API tells of no progress by itself). */
  private poll(key: string): void {
    if (this.pollers.has(key)) return;
    this.pollers.add(key);
    const signal = this.stopped.signal;
    void (async () => {
      for (let idle = 0; ; ) {
        const s = get();
        const c = s.conversations[key];
        if (!c || !working(c) || !open(s, c)) return;
        const before = c.events.length;
        await sleep(Math.min(1_500 + idle * 500, 6_000), signal);
        if (!get().signedOut) await this.refresh(key);
        idle = (get().conversations[key]?.events.length ?? 0) > before ? 0 : idle + 1;
      }
    })()
      .catch(() => {})
      .finally(() => this.pollers.delete(key));
  }

  // ---- messages ---------------------------------------------------------------------------------------------

  /** A new conversation with its first message. Answers its key once the session has named it; until
   * then the message is the caller's to keep. */
  async begin(text: string): Promise<string> {
    const session = await this.currentSession();
    const client = await this.client(session);
    let out: Posted | Settled;
    try {
      out = await client.request({ op: "open" }, this.stopped.signal);
    } catch (e) {
      this.laneTrouble(session, e);
      throw e;
    }
    if (out.kind !== "done") {
      if (out.kind === "refused" && out.error === "ended") set({ session: null });
      throw new Error(out.kind === "refused" ? refusal(out.error, out.max) : "The conversation could not be opened: the connection or the system was interrupted. Your message was not sent.");
    }
    const id = out.conversation ?? ("ok" in out.result ? (out.result.ok as { conversation?: string }).conversation : undefined);
    if (!id) throw new Error(outcomeError(out.result, out.own));
    const key = `${session}/${id}`;
    this.ensure(session, id);
    this.change(key, () => ({ load: "yes" })); // nothing is archived before its first message
    this.titled(key, text);
    void this.send(key, text);
    return key;
  }

  async send(key: string, text: string): Promise<void> {
    const c = get().conversations[key];
    if (!c?.id) return;
    const label = randomId();
    if (!working(c)) this.forgetStream(key);
    this.change(key, (x) => ({ sends: [...x.sends, { label, text, state: "sending" }] }));
    try {
      const client = await this.client(c.session);
      await this.posted(client, key, label, await client.post(label, { op: "message", conversation: c.id, text }));
    } catch (e) {
      if (isAbort(e)) return;
      this.laneTrouble(c.session, e);
      if (e instanceof SignedOut) {
        this.change(key, (x) => ({ sends: x.sends.filter((s) => s.label !== label) }));
        return draft.restore(key, text); // it outlives the page, which a new sign-in may leave
      }
      // the lane could not be had or the sign-in ended: the request was never submitted
      this.sendChange(key, label, { state: "refused", error: e instanceof Unreachable ? "The server cannot be reached." : message(e) });
    }
  }

  private idle(key: string): void {
    this.change(key, (c) => ({ idleAt: c.events.at(-1)?.seq ?? null }));
  }

  private sendChange(key: string, label: string, change: Partial<Send>): void {
    this.change(key, (c) => ({ sends: c.sends.map((s) => (s.label === label ? { ...s, ...change } : s)) }));
  }

  private async posted(client: SessionClient, key: string, label: string, posted: Posted): Promise<void> {
    if (posted.kind === "refused") {
      if (posted.error === "closed" || posted.error === "ended") void this.readSessions().catch(() => {});
      return this.sendChange(key, label, { state: "refused", error: refusal(posted.error, posted.max), noRoom: posted.error === "quota" });
    }
    this.sendChange(key, label, { state: posted.kind === "sent" ? "taken" : "unconfirmed" });
    this.poll(key);
    await this.followSend(client, key, label);
  }

  private async followSend(client: SessionClient, key: string, label: string): Promise<void> {
    let out: Settled;
    try {
      out = await client.settled(label, this.stopped.signal, (s) => {
        if (s.status !== "unknown" && get().conversations[key]?.sends.find((x) => x.label === label)?.state === "unconfirmed") {
          this.sendChange(key, label, { state: "taken" });
          this.poll(key);
        }
      });
    } catch (e) {
      if (isAbort(e)) return;
      if (e instanceof SignedOut) {
        await this.signedInAgain(this.stopped.signal);
        return this.followSend(client, key, label);
      }
      this.laneTrouble(get().conversations[key]?.session ?? "", e);
      return this.sendChange(key, label, { state: "unknown", error: message(e) });
    }
    if (out.kind === "done") {
      client.consumed(label);
      if ("refused" in out.result && !unkept(out.result, out.own)) {
        const why = String(out.result.refused);
        if (why === "closed" || why === "unknown_conversation") this.markClosed(key);
        this.sendChange(key, label, { state: "refused", error: refusal(why), noRoom: false, result: out.result });
      } else this.sendChange(key, label, { state: "answered", result: out.result });
      // the answer is archived just after it is given
      for (const wait of [0, 400, 1_000, 2_500]) {
        await sleep(wait, this.stopped.signal);
        await this.refresh(key);
        const now = get().conversations[key];
        if (!now || !unanswered(now)) break;
      }
      return;
    }
    if (out.kind === "observed") return;
    if (out.kind === "refused") return this.sendChange(key, label, { state: "refused", error: refusal(out.error, out.max), noRoom: out.error === "quota" });
    this.sendChange(key, label, { state: out.kind });
    if (out.kind === "unknown") this.idle(key);
  }

  /** The person asks again for a message whose outcome is not known. In the same generation it is the same
   * request (nothing happens twice); after a restore it is a new one, which may repeat what was done. */
  async sendAgain(key: string, label: string): Promise<void> {
    const c = get().conversations[key];
    const s = c?.sends.find((x) => x.label === label);
    if (!c || !s) return;
    const client = await this.client(c.session);
    if (s.state === "unconfirmed" || s.state === "missing" || (s.state === "refused" && s.noRoom)) {
      this.sendChange(key, label, { state: "sending", error: undefined, noRoom: false });
      const posted = await client.retry(label);
      if (posted.kind === "refused" && posted.error === "generation_changed") return this.sendChange(key, label, { state: "unknown" });
      return this.posted(client, key, label, posted);
    }
    this.dismiss(key, label);
    await this.send(key, s.text);
  }

  /** The person has read the outcome: the message is taken off the screen and may be released. */
  dismiss(key: string, label: string): void {
    const session = get().conversations[key]?.session;
    this.change(key, (c) => ({ sends: c.sends.filter((s) => s.label !== label) }));
    if (session) void this.client(session).then((c) => c.consumed(label)).catch(() => {});
  }

  // ---- control: stop, close, refresh, respond --------------------------------------------------------------

  private async control(key: string, body: Body, again: () => Promise<void>): Promise<Outcome> {
    const c = get().conversations[key]!;
    const client = await this.client(c.session);
    const out = await this.controlled(c.session, again, () => client.request({ ...body, conversation: c.id! }, this.stopped.signal));
    if (out.kind === "done") return out.result;
    throw new Error(out.kind === "refused" ? refusal(out.error, out.max) : "Whether this was done is not known. Look at the conversation before trying again.");
  }

  async stopTurn(key: string): Promise<void> {
    this.change(key, () => ({ stopping: true }));
    try {
      const out = await this.control(key, { op: "stop" }, () => this.stopTurn(key));
      if ("refused" in out) {
        if (out.refused !== "already_stopped") throw new Error(outcomeError(out));
        this.markClosed(key);
      } else if ("ok" in out && (out.ok as { stopped?: boolean } | null)?.stopped === false) {
        // nothing is at work in it, whatever its history looks like (a restore)
        await this.refresh(key);
        this.idle(key);
      }
    } finally {
      this.change(key, () => ({ stopping: false }));
      void this.refresh(key);
    }
  }

  async closeConversation(key: string): Promise<void> {
    const out = await this.control(key, { op: "close" }, () => this.closeConversation(key));
    if ("refused" in out && !["closed", "closing", "unknown_conversation"].includes(String(out.refused))) throw new Error(outcomeError(out));
    this.markClosed(key);
    void this.refresh(key);
  }

  private markClosed(key: string): void {
    this.change(key, () => ({ closed: true }));
    this.remember((m) => {
      if (!m.closed.includes(key)) m.closed.push(key);
    });
  }

  /** The agent looks again for tools, MCP servers and skills. */
  async rediscover(key: string): Promise<{ tools: number; skills: number }> {
    const out = await this.control(key, { op: "refresh" }, async () => {});
    if (!("ok" in out)) throw new Error(outcomeError(out));
    const ok = out.ok as { tools?: unknown[]; skills?: unknown[] };
    return { tools: ok.tools?.length ?? 0, skills: ok.skills?.length ?? 0 };
  }

  async respond(session: string, prompt: string, answer: string): Promise<void> {
    const label = randomId();
    const act = (a: Partial<State["actions"][string]>) => set((s) => ({ actions: { ...s.actions, [prompt]: { ...(s.actions[prompt] ?? { label, answer, state: "sending" }), ...a } } }));
    act({ label, answer, state: "sending", error: undefined });
    let client: SessionClient;
    let posted: Posted;
    try {
      client = await this.client(session);
      posted = await this.controlled(session, () => this.respond(session, prompt, answer), () => client.post(label, { op: "respond", prompt, answer }));
    } catch (e) {
      if (e instanceof ControlElsewhere) set((s) => ({ actions: Object.fromEntries(Object.entries(s.actions).filter(([k]) => k !== prompt)) }));
      else if (!isAbort(e)) act({ state: "refused", error: message(e) });
      return;
    }
    await this.followResponse(client, label, posted, act);
  }

  async respondAgain(session: string, prompt: string): Promise<void> {
    const a = get().actions[prompt];
    if (!a) return;
    const client = await this.client(session);
    const act = (x: Partial<State["actions"][string]>) => set((s) => ({ actions: { ...s.actions, [prompt]: { ...s.actions[prompt]!, ...x } } }));
    if (a.state === "unconfirmed") {
      act({ state: "sending" });
      return this.followResponse(client, a.label, await client.retry(a.label), act);
    }
    client.consumed(a.label);
    await this.respond(session, prompt, a.answer);
  }

  private async followResponse(client: SessionClient, label: string, posted: Posted, act: (a: Partial<State["actions"][string]>) => void): Promise<void> {
    const refused = (r: { error: string; max?: number }) => {
      if (r.error === "quota") client.consumed(label); // an answer is given anew, not repeated
      act(r.error === "generation_changed" ? { state: "unknown" } : { state: "refused", error: refusal(r.error, r.max) });
    };
    if (posted.kind === "refused") return refused(posted);
    act({ state: posted.kind === "sent" ? "taken" : "unconfirmed" });
    try {
      const out = await client.settled(label, this.stopped.signal, (s) => {
        if (s.status !== "unknown") act({ state: "taken" });
      });
      if (out.kind === "missing") return act({ state: "unconfirmed" });
      if (out.kind === "unknown") return act({ state: "unknown" });
      if (out.kind === "refused") return refused(out);
      client.consumed(label);
      // the question is shown as it was settled at once, not only when the prompts are read again
      const prompt = this.promptOf(label);
      const settle = (change: Partial<Prompt>) => set((s) => ({ prompts: s.prompts.map((p) => (p.prompt === prompt && p.status === "pending" ? { ...p, ...change } : p)) }));
      if (out.kind === "observed") {
        // it did not win, and gets no result: the question is shown as it was settled
        const { status, resolution } = out.observation;
        settle({ status: status === "withdrawn" ? status : "resolved", ...resolution });
        return act({ state: status === "withdrawn" ? "withdrawn" : "other" });
      }
      if ("refused" in out.result) return act({ state: "refused", error: refusal(String(out.result.refused)) });
      const r = "ok" in out.result ? (out.result.ok as { answer?: unknown; by?: string }) : {};
      if (r.by !== undefined) settle({ status: "resolved", answer: r.answer, by: r.by });
      act({ state: r.by !== undefined && (r.by !== get().me?.principal || r.answer !== get().actions[prompt]?.answer) ? "other" : "done" });
    } catch (e) {
      if (!isAbort(e)) act({ state: "unknown", error: message(e) });
    }
  }

  /** The person's word on an uncertain action. Refused, the action stays open and the reason is shown. */
  async resolveEffect(e: SessionEffect, disposition: "happened" | "not_happened", evidence: string): Promise<void> {
    const id = e.call_id;
    const act = (a: Resolving | null) =>
      set((s) => {
        const { [id]: _, ...rest } = s.resolving;
        return { resolving: a ? { ...rest, [id]: a } : rest };
      });
    act({ state: "sending" });
    const refused = (code: string, max?: number) => act({ state: "refused", error: effectRefusal(code) ?? refusal(code, max) });
    const label = randomId();
    try {
      const client = await this.client(e.session);
      const body = { op: "resolve", call_id: id, disposition, ...(evidence ? { evidence } : {}) };
      const posted = await this.controlled(e.session, () => this.resolveEffect(e, disposition, evidence), () => client.post(label, body));
      if (posted.kind === "refused") {
        if (posted.error === "quota") client.consumed(label); // an answer is given anew, not repeated
        return refused(posted.error, posted.max);
      }
      const since = performance.now();
      const out = await client.settled(label, this.stopped.signal, () => {
        if (performance.now() - since > SLOW && get().resolving[id]?.state === "sending") act({ state: "slow" });
      });
      if (out.kind === "refused") {
        if (out.error === "quota") client.consumed(label);
        return refused(out.error, out.max);
      }
      if (out.kind !== "done") return act({ state: "unsure" });
      client.consumed(label);
      if ("refused" in out.result) return refused(String(out.result.refused));
      if (!("ok" in out.result)) return act({ state: "unsure" });
      this.resolved.add(id);
      draft.set(`effect/${id}`, "");
      act(null);
      set((s) => ({ effects: s.effects.filter((x) => x.call_id !== id) }));
      if (e.conversation !== null) void this.refresh(`${e.session}/${e.conversation}`); // it is told there
    } catch (x) {
      if (x instanceof ControlElsewhere) act(null); // the banner asks about that one
      else if (!isAbort(x)) act({ state: "refused", error: message(x) });
    }
  }

  private promptOf(label: string): string {
    return Object.entries(get().actions).find(([, a]) => a.label === label)?.[0] ?? "";
  }
}

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";

export const core = new Core();
