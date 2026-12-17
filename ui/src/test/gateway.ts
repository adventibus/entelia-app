// The gateway and the User executor as the tests need them, in memory: lanes, numbered requests with
// generation fencing, release, files, prompts, conversations archived as the Agent archives them.
// Written from entelia_session/gateway.py, user.py and lanes.py; the real ones are used end to end.
import { createHash } from "node:crypto";
import type { AbandonedEffect, LaneKind, Outcome, Prompt, UncertainEffect } from "../api/types";

interface Entry {
  op: string;
  lane: string;
  seq: number;
  body: string;
  status: string;
  out?: Outcome;
  own?: boolean;
  conversation?: string;
  observation?: unknown;
}

interface LaneState {
  owner: string;
  kind: LaneKind;
  from: number;
  low: number;
  to: number;
  open: boolean;
}

const kindOf = (op: string): LaneKind => (["respond", "stop", "close", "end", "resolve"].includes(op) ? "control" : "work");
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(", ")}]` : v && typeof v === "object" ? `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}: ${canonical(x)}`).join(", ")}}` : JSON.stringify(v);

export class FakeSession {
  lanes: Record<string, LaneState> = {};
  requests: Record<string, Entry> = {};
  prompts: ({ prompt: string; question: string; status: string } & Partial<Prompt>)[] = [];
  effects: UncertainEffect[] = [];
  abandoned: AbandonedEffect[] | null = null;
  /** Numbers refused for want of room after a 202. */
  full = new Set<number>();
  nextSeq = 0;
  ending = false;
  conversations: Record<string, { open: boolean; seq: number; prev: string }> = {};
  stream: Record<string, unknown>[] = [];
  streamFirst = 0;
}

export class FakeGateway {
  generation = 1;
  /** What a response finds instead of being dispatched, though the question still reads pending. */
  late: unknown;
  /** Why the Agent does not accept a person's word on an uncertain action; null: it accepts it. "held": its
   * record cannot be used, and the answer is not given yet. */
  check: (body: Record<string, unknown>) => string | null = () => null;
  /** Who asks may settle uncertain actions. */
  mayResolve = true;
  journal = 10;
  laneSize = 1024;
  maxWorkLanes = 16;
  files = new Map<string, string | Buffer>();
  /** Uploads under way, by what names them; and the storage's bounds. */
  uploads = new Map<string, Buffer>();
  ended = new Map<string, Outcome>();
  partBytes = 200_000;
  maxFile = 5_000_000;
  /** Answers instead of the Workspace, for one file request. */
  onFile: (b: Record<string, unknown>) => Outcome | undefined = () => undefined;
  /** The bytes one read answers at most, as text; as base64 three quarters of it. */
  mostRead = 1_100_000;
  /** R9: what a session holds (requests and answers), and what one request may have. */
  room = Infinity;
  mostRequest = Infinity;
  /** The want of room is found only after the 202. */
  lateQuota = false;
  onRead: (path: string, offset: number) => void = () => {};
  sessions = new Map<string, FakeSession>();
  tokens: Record<string, string> = { tok: "alice" };
  log: { method: string; path: string; body: Record<string, unknown> }[] = [];
  /** A chance for a test to answer, or to fail, before (return) or after (a function) the gateway does. */
  intercept: (method: string, path: string, body: Record<string, unknown>) => Response | "drop" | "drop-after" | undefined = () => undefined;
  /** What the Agent does with a message; null leaves it dispatched. */
  agent: (text: string, session: string, conversation: string) => Outcome | null = (text) => ({ ok: { text: `echo: ${text}` } });
  config: unknown = { auth: { kind: "token" } };
  local: (method: string, path: string, body: Record<string, unknown>) => [number, unknown] = () => [404, {}];
  private ids = 0;

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const path = String(input);
    const method = init.method ?? "GET";
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    init.signal?.throwIfAborted();
    const act = this.intercept(method, path, body);
    if (act instanceof Response) return act;
    if (act === "drop") throw new TypeError("network");
    const bearer = new Headers(init.headers).get("Authorization")?.replace("Bearer ", "") ?? "";
    this.log.push({ method, path, body });
    if (path.includes("/stream?")) return this.streamed(path, init.signal ?? undefined);
    const [status, out] = this.route(method, path, body, bearer);
    if (act === "drop-after") throw new TypeError("network");
    return new Response(JSON.stringify(out), { status, headers: { "Content-Type": "application/json" } });
  };

  posts(op?: string): Record<string, unknown>[] {
    return this.log.filter((l) => l.method === "POST" && /\/(requests|(prompts|effects)\/[^/]+)$/.test(l.path) && (op === undefined || l.body.op === op || (op === "respond" && l.path.includes("/prompts/")) || (op === "resolve" && l.path.includes("/effects/")))).map((l) => l.body);
  }

  session(id = "session0"): FakeSession {
    let s = this.sessions.get(id);
    if (!s) this.sessions.set(id, (s = new FakeSession()));
    return s;
  }

  /** A restore to before `keep` requests: the rest of the record is gone, and the generation is new. */
  restore(keep: (r: Entry) => boolean = () => false): void {
    this.generation++;
    for (const s of this.sessions.values()) for (const [k, r] of Object.entries(s.requests)) if (!keep(r)) delete s.requests[k];
  }

  archive(session: string, conv: string, event: Record<string, unknown>): void {
    const c = (this.session(session).conversations[conv] ??= { open: true, seq: 0, prev: "" });
    const text = canonical({ ...event, seq: c.seq, prev: c.prev });
    const digest = createHash("sha256").update(text).digest("hex").slice(0, 16);
    this.files.set(`/users/alice/.entelia/conversations/${session}/${conv}/transcript/${String(c.seq).padStart(8, "0")}-${digest}.json`, text);
    c.seq++;
    c.prev = digest;
  }

  /** The request `seq` is answered (a message held by `agent` answering null). */
  finish(session: string, op: string, out: Outcome): void {
    const s = this.session(session);
    const r = Object.values(s.requests).find((x) => x.op === op && x.status === "dispatched");
    if (!r) throw new Error(`no ${op} at work`);
    r.status = "done";
    r.out = out;
    if (op === "message" && "ok" in out) this.archive(session, r.conversation!, { kind: "answer", text: (out.ok as { text: string }).text });
  }

  private async streamed(path: string, signal?: AbortSignal): Promise<Response> {
    const m = /sessions\/([^/]+)\/stream\?from=(\d+)&wait=(\d+)/.exec(path)!;
    const s = this.sessions.get(m[1]!);
    if (!s) return new Response("{}", { status: 404 });
    const from = Number(m[2]);
    const events = () => {
      const kept = s.stream.filter((e) => (e.id as number) >= from);
      return from < s.streamFirst ? [{ id: from, gap: { from, to: s.streamFirst }, next: s.streamFirst, committed: false }, ...kept] : kept;
    };
    for (let i = 0; i < Number(m[3]) * 50 && events().length === 0; i++) {
      await new Promise((r) => setTimeout(r, 20));
      signal?.throwIfAborted();
    }
    return new Response(events().map((e) => `id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { status: 200 });
  }

  held(s: FakeSession): number {
    return Object.values(s.requests).reduce((n, r) => n + r.body.length + JSON.stringify(r.out ?? null).length, 0);
  }

  delta(session: string, conversation: string, turn: number, n: number, rest: Record<string, unknown>): void {
    const s = this.session(session);
    s.stream.push({ id: (s.stream.at(-1)?.id as number | undefined ?? s.streamFirst - 1) + 1, conversation, turn, n, ...rest, committed: false });
  }

  private route(method: string, path: string, body: Record<string, unknown>, bearer: string): [number, unknown] {
    if (path === "/config.json") return [200, this.config];
    const principal = this.tokens[bearer];
    if (!principal) return [401, { error: "unauthorized" }];
    if (path.startsWith("/local/")) return this.local(method, path, body);
    const meta = { generation: this.generation, journal_length: ++this.journal };
    if (path === "/v1/me") return [200, { principal, home: `/users/${principal}/.entelia` }];
    if (path === "/v1/sessions" && method === "GET") return [200, { sessions: [...this.sessions].map(([session, s]) => ({ session, ready: !s.ending, ended: s.ending })), ...meta }];
    if (path === "/v1/sessions") {
      const id = `session${this.sessions.size}`;
      this.session(id);
      return [202, { session: id }];
    }
    const [, , , sid = "", ...rest] = path.split("/");
    const s = this.sessions.get(sid);
    if (!s) return [404, { error: "unknown_session" }];
    if (rest.length === 0) return [200, { ready: !s.ending, ended: s.ending, ...meta }];
    if (rest[0] === "prompts" && method === "GET") return [200, { prompts: s.prompts.map((p) => ({ kind: "question", conversation: null, ...p })), ...meta }];
    if (rest[0] === "effects" && method === "GET") return this.mayResolve ? [200, { unresolved: s.effects, effects_abandoned: s.abandoned, ...meta }] : [403, { error: "forbidden" }];
    if (rest[0] === "lanes" && rest.length === 1) return [200, { next_seq: s.nextSeq, lanes: Object.entries(s.lanes).map(([id, l]) => this.laneView(s, id, l)), ...meta }];
    if (rest[0] === "lanes" && method === "GET") return [200, { ...this.status(s, rest[1]!, Number(rest[3])), ...meta }];
    if (body.generation !== this.generation) return [409, { error: "generation_changed", generation: this.generation }];
    if (rest[0] === "lanes" && method === "PUT") return this.reserve(s, principal, rest[1]!, body, meta);
    if (rest[0] === "lanes") {
      const l = s.lanes[rest[1]!];
      if (!l) return [409, { error: "lane" }];
      l.open = false;
      return [202, { lane: rest[1] }];
    }
    if (body.op === "release") return this.release(s, body);
    if (rest[0] === "effects") return this.take(s, sid, principal, { ...body, op: "resolve", call_id: decodeURIComponent(rest[1]!) });
    return this.take(s, sid, principal, rest[0] === "prompts" ? { ...body, op: "respond", prompt: decodeURIComponent(rest[1]!) } : body);
  }

  private laneView(s: FakeSession, id: string, l: LaneState) {
    const held = Object.values(s.requests).filter((r) => r.lane === id).map((r) => r.seq);
    return { lane: id, ...l, next: held.length ? Math.max(...held) + 1 : l.low };
  }

  private reserve(s: FakeSession, owner: string, id: string, body: Record<string, unknown>, meta: object): [number, unknown] {
    const at = s.lanes[id];
    if (at) return [200, { ...this.laneView(s, id, at), ...meta }];
    if (body.at !== s.nextSeq) return [409, { error: "stale", next_seq: s.nextSeq }];
    const mine = Object.values(s.lanes).filter((l) => l.owner === owner && l.open && l.kind === body.kind);
    if (body.kind === "work" && mine.length >= this.maxWorkLanes) return [429, { error: "lanes" }];
    if (body.kind === "control" && mine.length) return [202, { lane: id }]; // U refuses it silently
    s.lanes[id] = { owner, kind: body.kind as LaneKind, from: s.nextSeq, low: s.nextSeq, to: s.nextSeq + this.laneSize, open: true };
    s.nextSeq += this.laneSize;
    return [202, { lane: id }];
  }

  private release(s: FakeSession, body: Record<string, unknown>): [number, unknown] {
    const l = s.lanes[body.lane as string];
    const below = body.below as number;
    if (!l) return [409, { error: "lane" }];
    if (below > l.to) return [400, { error: "bad_request" }];
    const covered = Object.entries(s.requests).filter(([, r]) => r.lane === body.lane && r.seq < below);
    if (covered.some(([, r]) => r.status !== "done" && !r.observation)) return [409, { error: "unsettled" }];
    for (const [k] of covered) delete s.requests[k];
    l.low = Math.max(l.low, below);
    if (l.low === l.to) delete s.lanes[body.lane as string];
    return [202, { lane: body.lane }];
  }

  private status(s: FakeSession, lane: string, seq: number): Record<string, unknown> {
    const l = s.lanes[lane];
    const r = s.requests[seq];
    if (!l) return { status: "unknown" };
    if (r && r.lane === lane) return { status: r.status, ...(r.out ? { result: r.out } : {}), ...(r.own ? { own: true } : {}), ...(r.conversation ? { conversation: r.conversation } : {}), ...(r.observation ? { observation: r.observation } : {}) };
    if (seq < l.low) return { status: "retired" };
    return s.full.has(seq) ? { status: "refused", reason: "quota" } : { status: "unknown" };
  }

  private take(s: FakeSession, sid: string, principal: string, body: Record<string, unknown>): [number, unknown] {
    const op = body.op as string;
    const seq = body.seq as number;
    const l = s.lanes[body.lane as string];
    if (typeof seq !== "number") return [400, { error: "seq_required" }];
    if (!l || l.owner !== principal || seq < l.from || seq >= l.to || l.kind !== kindOf(op)) return [409, { error: "lane" }];
    if (seq < l.low) return [409, { error: "released" }];
    if (!l.open) return [409, { error: "closed" }];
    if (s.ending && !["respond", "end"].includes(op)) return [409, { error: "ended" }];
    const same = JSON.stringify({ ...body, generation: 0, key: 0 });
    if (s.requests[seq]) return [202, { seq }];
    if (same.length > this.mostRequest) return [413, { error: "too_large", max_bytes: this.mostRequest }];
    if (kindOf(op) === "work" && this.held(s) + same.length > this.room) {
      if (!this.lateQuota) return [429, { error: "quota" }];
      s.full.add(seq);
      return [202, { seq }];
    }
    s.full.delete(seq);
    const r: Entry = { op, lane: body.lane as string, seq, body: same, status: "done" };
    s.requests[seq] = r;
    const conv = body.conversation as string | undefined;
    if (op === "open") {
      const id = `alloc.${++this.ids}.0.5`;
      s.conversations[id] = { open: true, seq: 0, prev: "" };
      r.out = { ok: { conversation: id } };
      r.conversation = id;
    } else if (op === "file") {
      r.out = this.file(body);
      if (body.action === "read" && this.held(s) > this.room) Object.assign(r, { out: { refused: "quota" }, own: true });
    }
    else if (op === "end") {
      s.ending = true;
      r.out = { ok: {} };
    } else if (op === "respond") {
      const p = s.prompts.find((x) => x.prompt === body.prompt);
      if (!p) r.out = { refused: "unknown_prompt" };
      else if (this.late) {
        r.status = "accepted";
        r.observation = this.late;
      }
      else if (p.status === "pending") {
        Object.assign(p, { status: "resolved", answer: body.answer, by: principal });
        r.out = { ok: { answer: body.answer, by: principal } };
      } else {
        r.status = "accepted";
        r.observation = p.status === "withdrawn" ? { status: "withdrawn" } : { status: "already_resolved", resolution: { answer: p.answer, by: p.by } };
      }
    } else if (op === "resolve") {
      const e = s.effects.find((x) => x.call_id === body.call_id);
      const why = e ? this.check(body) : "unknown_effect";
      if (why === "held") r.status = "dispatched";
      else if (why) r.out = { refused: why };
      else {
        s.effects = s.effects.filter((x) => x !== e);
        const said = body.disposition === "happened" ? "it happened" : "it did not happen, and can no longer happen";
        this.archive(sid, e!.conversation!, { kind: "user", resolves: e!.call_id, text: `[Statement by ${principal} about the uncertain call {"tool": "${e!.tool}"}: ${said}.]${body.evidence ? `\nEvidence: ${body.evidence as string}` : ""}\nIt is not repeated automatically. A new call is yours to decide.` });
        r.out = { ok: { resolution: { call_id: body.call_id, disposition: body.disposition } } };
      }
    } else if (!conv || !s.conversations[conv]) r.out = { refused: "unknown_conversation" };
    else if (!s.conversations[conv].open) r.out = { refused: "closed" };
    else if (op === "close") {
      s.conversations[conv].open = false;
      r.out = { ok: {} };
    } else if (op === "message") {
      r.conversation = conv;
      r.status = "dispatched";
      const out = this.agent(String(body.text), sid, conv);
      if (!(out && "refused" in out)) this.archive(sid, conv, { kind: "user", text: body.text });
      if (out) this.finishEntry(sid, conv, r, out);
    } else r.out = { ok: op === "stop" ? { stopped: true } : { tools: ["a"], skills: [] } };
    return [202, { seq }];
  }

  private finishEntry(sid: string, conv: string, r: Entry, out: Outcome): void {
    r.status = "done";
    r.out = out;
    if ("ok" in out) this.archive(sid, conv, { kind: "answer", text: (out.ok as { text: string }).text });
  }

  private file(b: Record<string, unknown>): Outcome {
    const path = String(b.path);
    const instead = this.onFile(b);
    if (instead) return instead;
    if (String(b.action).startsWith("write_")) return this.parts(b, path);
    const version = (f: string | Buffer) => createHash("sha256").update(f).digest("hex").slice(0, 12);
    const under = [...this.files.keys()].filter((p) => p.startsWith(`${path}/`));
    switch (b.action) {
      case "list":
        return { ok: { names: [...new Set(under.map((p) => p.slice(path.length + 1).split("/")[0]!))].sort() } };
      case "read": {
        const offset = (b.offset as number | undefined) ?? 0;
        this.onRead(path, offset);
        const file = this.files.get(path);
        if (file === undefined) return { refused: "not_found" };
        const all = Buffer.from(file as string);
        const most = b.encoding === "base64" ? Math.floor((this.mostRead * 3) / 4) : this.mostRead;
        const length = (b.length as number | undefined) ?? most;
        const part = "offset" in b || "length" in b;
        if (Math.min(length, all.length) > most || (!part && all.length > most)) return { refused: `too_large: ${all.length} bytes, at most ${most} in one read: read it in parts with offset and length` };
        const cut = part ? all.subarray(offset, offset + length) : all;
        const at = part ? { size: all.length, next: offset + cut.length } : {};
        return { ok: { ...(b.encoding === "base64" ? { data: cut.toString("base64") } : { text: cut.toString() }), ...at, version: version(all) } };
      }
      case "stat":
        return this.files.has(path) ? { ok: { kind: "file", size: Buffer.from(this.files.get(path) as string).length } } : under.length ? { ok: { kind: "dir" } } : { refused: "not_found" };
      case "write":
        if (b.exclusive && this.files.has(path)) return { refused: "exists" };
        this.files.set(path, b.encoding === "base64" ? Buffer.from(String(b.data), "base64") : String(b.text));
        return { ok: {} };
      case "delete":
        return { ok: { deleted: this.files.delete(path) } };
      default:
        return { refused: "bad_request" };
    }
  }

  /** entelia_workspace/parts.py */
  private parts(b: Record<string, unknown>, path: string): Outcome {
    const size = b.size as number;
    const id = JSON.stringify([path, b.upload, size, b.sha256]);
    if (size > this.maxFile) return { refused: `too_large: ${size} bytes, at most ${this.maxFile} in one file` };
    const have = this.uploads.get(id) ?? Buffer.alloc(0);
    const ended = this.ended.get(id);
    switch (b.action) {
      case "write_cancel":
        this.uploads.delete(id);
        return { ok: {} };
      case "write_status":
        return { ok: { next: ended ? size : have.length, ended: Boolean(ended), part_bytes: this.partBytes, max_bytes: this.maxFile } };
      case "write_part": {
        if (ended) return { refused: "ended" };
        if (b.offset !== have.length) return { refused: `wrong_order: the next part starts at ${have.length}` };
        const data = Buffer.from(String(b.data), "base64");
        if (data.length > this.partBytes) return { refused: `too_large: ${data.length} bytes, at most ${this.partBytes} in one part` };
        this.uploads.set(id, Buffer.concat([have, data]));
        return { ok: { next: have.length + data.length, size } };
      }
      default: {
        if (ended) return ended;
        if (have.length !== size) return { refused: `missing_part: the next part starts at ${have.length}` };
        this.uploads.delete(id);
        if (createHash("sha256").update(have).digest("hex") !== b.sha256) return { refused: "wrong_sha256: the parts are not the file announced" };
        const out: Outcome = b.exclusive && this.files.has(path) ? { refused: "exists" } : { ok: { size } };
        if ("ok" in out) this.files.set(path, have);
        this.ended.set(id, out);
        return out;
      }
    }
  }
}
