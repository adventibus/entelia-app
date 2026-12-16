import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGateway } from "../test/gateway";
import type { Auth } from "./auth";
import { Http, Unreachable } from "./http";
import { ControlElsewhere, Refused, SessionClient, type Options, type Saved } from "./session-client";

const auth: Auth = { kind: "token", bearer: async () => "tok", renew: async () => false, signOut: () => {} };
let gw: FakeGateway;

function client(o: Partial<Options> = {}): SessionClient {
  gw.session();
  const http = new Http(auth, gw.fetch as typeof fetch);
  return new SessionClient((m, p, b, s) => http.call(m, `/v1/sessions/session0${p}`, b, s), { principal: "alice", pollMs: 1, missingMs: 30, laneTimeoutMs: 200, releaseMs: 1e9, roomMs: 1, roomSettleMs: 20, ...o });
}
const read = (path = "/users/alice/a") => ({ op: "file", action: "read", path });
const last = () => gw.posts().at(-1)!;

beforeEach(() => {
  gw = new FakeGateway();
});

describe("lanes", () => {
  it("reserves a work lane on the first request and numbers the next ones in it", async () => {
    const c = client();
    expect(await c.request({ op: "open" })).toMatchObject({ kind: "done", conversation: "alloc.1.0.5" });
    await c.request({ op: "open" });
    expect(gw.posts("open").map((b) => b.seq)).toEqual([0, 1]);
    expect(new Set(gw.posts("open").map((b) => b.lane)).size).toBe(1);
    expect(gw.posts("open").every((b) => b.generation === 1)).toBe(true);
  });

  it("puts control requests, files and conversations each in a lane of their own", async () => {
    const c = client();
    await c.request({ op: "open" });
    await c.request(read());
    await c.request({ op: "end" });
    const lanes = Object.values(gw.session().lanes);
    expect(lanes.map((l) => l.kind)).toEqual(["work", "work", "control"]);
  });

  it("shares one reserve among requests made at once", async () => {
    const c = client();
    await Promise.all([1, 2, 3, 4].map(() => c.request(read())));
    expect(Object.keys(gw.session().lanes)).toHaveLength(1);
    expect(gw.posts("file").map((b) => b.seq).sort()).toEqual([0, 1, 2, 3]);
  });

  it("puts a message into the lane for files when there is room for no other", async () => {
    gw.maxWorkLanes = 1;
    const c = client();
    expect(await c.request(read())).toMatchObject({ kind: "done" });
    const conversation = ((await c.request({ op: "open" })) as { result: { ok: { conversation: string } } }).result.ok.conversation;
    expect(conversation).toBeTruthy();
    expect(Object.keys(gw.session().lanes)).toHaveLength(1);
  });

  it("goes on in a new lane when one is full", async () => {
    gw.laneSize = 2;
    const c = client();
    for (let i = 0; i < 5; i++) expect((await c.request(read())).kind).toBe("done");
    expect(gw.posts("file").map((b) => b.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(Object.keys(gw.session().lanes)).toHaveLength(3);
    await c.release(); // a lane released to its end is dropped
    expect(Object.keys(gw.session().lanes)).toHaveLength(1);
  });

  it("starts the reserve again with a new id when another took the number", async () => {
    let first = true;
    gw.intercept = (m, p) => {
      if (m === "PUT" && p.includes("/lanes/") && first) {
        first = false;
        gw.session().nextSeq = 1024;
      }
      return undefined;
    };
    await client().request(read());
    const puts = gw.log.filter((l) => l.method === "PUT");
    expect(puts.map((l) => l.body.at)).toEqual([0, 1024, 1024]);
    expect(puts[0]!.path).not.toBe(puts[1]!.path);
    expect(puts[1]!.path).toBe(puts[2]!.path); // repeated as it was until granted
  });

  it("says so when the person's lanes are all taken", async () => {
    gw.maxWorkLanes = 0;
    await expect(client().request(read())).rejects.toMatchObject({ status: 429, answer: { error: "lanes" } });
  });

  it("leaves another device's control lane alone until the person takes it", async () => {
    const other = client();
    await other.request({ op: "stop", conversation: "x" });
    const c = client();
    const e = await c.request({ op: "stop", conversation: "x" }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ControlElsewhere);
    expect(gw.posts("stop")).toHaveLength(1);
    await c.takeControl((e as ControlElsewhere).lane);
    expect((await c.request({ op: "stop", conversation: "x" })).kind).toBe("done");
    expect(Object.values(gw.session().lanes)).toHaveLength(1); // the other's was released and went
  });
});

describe("outcomes", () => {
  it("never sends an unanswered request again by itself", async () => {
    const c = client();
    await c.request(read());
    gw.intercept = (m, p) => (m === "POST" && p.endsWith("/requests") ? "drop" : undefined);
    expect(await c.post("m", { op: "open" })).toEqual({ kind: "unconfirmed" });
    gw.intercept = () => undefined;
    expect(await c.settled("m")).toEqual({ kind: "missing" });
    expect(gw.posts("open")).toHaveLength(0);
  });

  it("finds the answer of a request whose confirmation was lost", async () => {
    const c = client();
    gw.intercept = (m, p, b) => (m === "POST" && p.endsWith("/requests") && b.op === "open" ? "drop-after" : undefined);
    expect(await c.post("m", { op: "open" })).toEqual({ kind: "unconfirmed" });
    expect(await c.settled("m")).toMatchObject({ kind: "done" });
    expect(gw.posts("open")).toHaveLength(1);
  });

  it("repeats, when asked, the same request under the same number and generation", async () => {
    const c = client();
    gw.intercept = (m, p, b) => (b.op === "open" ? "drop-after" : undefined);
    await c.post("m", { op: "open" });
    gw.intercept = () => undefined;
    expect(await c.retry("m")).toEqual({ kind: "sent" });
    const [a, b] = gw.posts("open");
    expect(b).toEqual(a);
    expect(Object.keys(gw.session().requests)).toHaveLength(1);
  });

  it("takes a server error as unconfirmed, and a refusal as not sent", async () => {
    const c = client();
    await c.request(read());
    gw.intercept = (_m, _p, b) => (b.op === "open" ? Response.json({ error: "submit_failed" }, { status: 502 }) : undefined);
    expect(await c.post("a", { op: "open" })).toEqual({ kind: "unconfirmed" });
    gw.intercept = (_m, _p, b) => (b.op === "open" ? Response.json({ error: "quota" }, { status: 429 }) : undefined);
    expect(await c.post("b", { op: "open" })).toEqual({ kind: "refused", status: 429, error: "quota" });
    expect([...c.sent.values()].filter((s) => !s.consumed).map((s) => s.label)).toEqual(["a", "b"]); // b keeps its number for another sending
    c.consumed("b"); // given up: it is released past
    gw.intercept = (_m, _p, b) => (b.op === "open" ? Response.json({ error: "too_large", max_bytes: 255 }, { status: 413 }) : undefined);
    expect(await c.post("c", { op: "open" })).toEqual({ kind: "refused", status: 413, error: "too_large", max: 255 });
    gw.intercept = (_m, _p, b) => (b.op === "open" ? Response.json({ error: "too_large", max_body_bytes: 99 }, { status: 413 }) : undefined);
    expect(await c.post("d", { op: "open" })).toMatchObject({ error: "too_large", max: 99 });
  });

  it("waits a lost connection out while it follows a request", async () => {
    gw.agent = () => null;
    const c = client();
    const open = await c.request({ op: "open" });
    const conversation = open.kind === "done" ? open.conversation! : "";
    await c.post("m", { op: "message", conversation, text: "hi" });
    let drops = 3;
    gw.intercept = (m) => {
      if (m !== "GET" || drops-- <= 0) return undefined;
      if (drops === 0) gw.finish("session0", "message", { ok: { text: "done" } });
      return "drop";
    };
    expect(await c.settled("m")).toEqual({ kind: "done", result: { ok: { text: "done" } }, conversation });
  });

  it("gives the observation of an answer that came too late", async () => {
    gw.session().prompts.push({ prompt: "alloc.9.1", question: "?", status: "resolved", answer: "yes", by: "bob" });
    const c = client();
    await c.post("r", { op: "respond", prompt: "alloc.9.1", answer: "no" });
    expect(gw.log.at(-1)!.path).toBe("/v1/sessions/session0/prompts/alloc.9.1");
    expect(await c.settled("r")).toEqual({ kind: "observed", observation: { status: "already_resolved", resolution: { answer: "yes", by: "bob" } } });
    c.consumed("r");
    await c.release();
    expect(gw.session().requests).toEqual({});
  });
});

describe("no room", () => {
  const write = (n: number) => ({ op: "file", action: "write", path: "/users/alice/a", text: "x".repeat(n) });
  const seqs = () => gw.posts("file").map((b) => b.seq);

  it.each([["at once", false], ["after it was taken in", true]])("releases what was read and sends the same request again (told %s)", async (_n, late) => {
    const c = client();
    gw.room = 2_500;
    gw.lateQuota = late;
    expect((await c.request(write(1_500))).kind).toBe("done"); // read, and not released yet
    expect((await c.request(write(1_500))).kind).toBe("done");
    expect(seqs()).toEqual([0, 1, 1]);
    expect(Object.keys(gw.session().requests)).toEqual(["1"]);
  });

  it.each([["at once", false], ["after it was taken in", true]])("says so when there is none, and keeps the number for the person's next try (told %s)", async (_n, late) => {
    const c = client();
    gw.room = 1_000;
    gw.lateQuota = late;
    const body = write(1_500);
    const posted = await c.post("m", body);
    const out = posted.kind === "sent" ? await c.settled("m") : posted;
    expect(out).toEqual({ kind: "refused", status: 429, error: "quota" });
    expect(gw.session().requests).toEqual({});
    gw.room = Infinity;
    expect(await c.retry("m")).toEqual({ kind: "sent" });
    expect(await c.settled("m")).toMatchObject({ kind: "done" });
    expect(new Set(seqs())).toEqual(new Set([0]));
    expect(Object.keys(gw.session().requests)).toHaveLength(1);
  });

  it("sends nothing again by itself after a reload", async () => {
    let saved: Saved | null = null;
    const c = client({ save: (s) => (saved = JSON.parse(JSON.stringify(s)) as Saved) });
    Object.assign(gw, { room: 10, lateQuota: true });
    await c.post("m", write(50));
    await c.settled("m");
    const again = client();
    await again.adopt(saved!);
    gw.room = Infinity;
    const before = seqs().length;
    expect(await again.settled("m")).toMatchObject({ kind: "refused", error: "quota" });
    expect(seqs()).toHaveLength(before);
    expect((await again.retry("m")).kind).toBe("sent");
  });

  it("asks again for a read whose answer had no room, as a new request", async () => {
    const c = client();
    gw.files.set("/users/alice/a", "y".repeat(1_500));
    gw.room = 2_500;
    expect(await c.request(read())).toMatchObject({ kind: "done", result: { ok: {} } });
    expect(await c.request(read())).toMatchObject({ kind: "done", result: { ok: {} } });
    expect(seqs()).toEqual([0, 1, 2]);
    gw.room = 1_000;
    expect(await c.request(read())).toEqual({ kind: "refused", status: 429, error: "quota" });
  });

  it("is never reached by a long conversation that is read", async () => {
    gw.room = 20_000;
    const c = client({ releaseMs: 1 });
    const { conversation } = (await c.request({ op: "open" })) as { conversation: string };
    gw.agent = () => ({ ok: { text: "z".repeat(5_000) } });
    for (let i = 0; i < 40; i++) {
      expect((await c.request({ op: "message", conversation, text: `m${i}` })).kind).toBe("done");
      await new Promise((r) => setTimeout(r, 5)); // the person reads
    }
    expect(gw.posts("message").map((b) => b.seq)).toHaveLength(new Set(gw.posts("message").map((b) => b.seq)).size); // none was sent twice
  });

  it("cannot say what became of it when a restore came between", async () => {
    const c = client();
    Object.assign(gw, { room: 10, lateQuota: true });
    await c.post("m", write(50));
    gw.generation++;
    expect(await c.settled("m")).toEqual({ kind: "unknown" });
  });
});

describe("a restore", () => {
  it("makes an unread request's outcome unknown, and refuses its retry", async () => {
    gw.agent = () => null;
    const c = client();
    const open = await c.request({ op: "open" });
    await c.post("m", { op: "message", conversation: (open as { conversation: string }).conversation, text: "hi" });
    gw.restore();
    expect(await c.settled("m")).toEqual({ kind: "unknown" });
    const before = Object.keys(gw.session().requests).length;
    expect(await c.retry("m")).toEqual({ kind: "refused", status: 409, error: "generation_changed" });
    expect(Object.keys(gw.session().requests)).toHaveLength(before);
    expect(c.sent.get("m")!.consumed).toBe(false); // still the person's to decide
  });

  it("does not submit what was decided before it", async () => {
    const c = client();
    await c.request(read());
    gw.intercept = (m, _p, b) => {
      if (m === "POST" && b.op === "open") gw.generation++;
      return undefined;
    };
    expect(await c.post("m", { op: "open" })).toMatchObject({ kind: "refused", error: "generation_changed" });
  });

  it("puts new work into a new lane when the restore took the lane", async () => {
    const c = client();
    await c.request({ op: "open" });
    gw.restore();
    gw.session().lanes = {};
    expect((await c.request({ op: "open" })).kind).toBe("done");
    expect(gw.posts("open").map((b) => b.generation)).toEqual([1, 2, 2]);
    expect(gw.posts("open")[2]!.lane).not.toBe(gw.posts("open")[1]!.lane);
  });
});

describe("release", () => {
  it("releases up to the first unread request, lane by lane", async () => {
    gw.agent = () => null;
    const c = client();
    const open = await c.request({ op: "open" });
    await c.post("m", { op: "message", conversation: (open as { conversation: string }).conversation, text: "hi" });
    await c.request(read());
    await c.request(read());
    await c.release();
    expect(gw.posts("release").map((b) => b.below)).toEqual([1, 1024 + 2]);
    expect(Object.values(gw.session().requests).map((r) => r.op)).toEqual(["message"]);
    await c.release();
    expect(gw.posts("release")).toHaveLength(2); // nothing new to release
  });

  it("releases by itself after what was read", async () => {
    const c = client({ releaseMs: 5 });
    await c.request(read());
    await vi.waitFor(() => expect(gw.session().requests).toEqual({}));
    expect(last()).toMatchObject({ op: "release", below: 1 });
  });

  it("waits until the session has dropped what was read", async () => {
    const c = client();
    await c.request(read());
    await c.released("files");
    expect(gw.session().requests).toEqual({});
  });

  it("releases every lane of the session after its end", async () => {
    const other = client();
    await other.request(read());
    const c = client();
    await c.request({ op: "end" });
    await c.releaseAll();
    expect(gw.session().requests).toEqual({});
  });
});

describe("a reload", () => {
  it("takes its lanes and unread requests up again, and never reuses a number", async () => {
    gw.agent = () => null;
    let saved: Saved | null = null;
    const c = client({ save: (s) => (saved = JSON.parse(JSON.stringify(s)) as Saved) });
    const open = await c.request({ op: "open" });
    gw.intercept = (_m, _p, b) => (b.op === "message" ? "drop" : undefined);
    await c.post("m", { op: "message", conversation: (open as { conversation: string }).conversation, text: "hi" });
    gw.intercept = () => undefined;
    const again = client();
    expect((await again.adopt(saved!)).map((s) => s.label)).toEqual(["m"]);
    await again.request({ op: "open" });
    expect(last()).toMatchObject({ op: "open", seq: 2 }); // 1 was the lost message's
    expect(Object.keys(gw.session().lanes)).toHaveLength(1);
  });
});

it("tells a missing session from a server that does not answer", async () => {
  const c = client();
  gw.sessions.clear();
  await expect(c.view()).rejects.toBeInstanceOf(Refused);
  gw.intercept = () => "drop";
  await expect(c.view()).rejects.toBeInstanceOf(Unreachable);
});
