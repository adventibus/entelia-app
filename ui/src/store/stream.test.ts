// The stream starts at the engine's newest event (`since=latest`), reads server-sent events, resumes after a
// drop with Last-Event-ID, backs off when the engine is away, and falls back to long polling where a proxy
// does not pass the stream through.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EngineEvent } from "../api/types";
import { useData } from "./data";
import { headSeq, sleep, startStream } from "./stream";

const ev = (seq: number) => ({ seq, kind: "step.pending", run: "r", at: 0, time: "", detail: {} }) as EngineEvent;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const page = (seqs: number[]) => json({ items: seqs.map(ev), next: seqs.at(-1) ?? 0 });
const sse = (events: EngineEvent[]) =>
  new Response(events.map((e) => `id: ${e.seq}\nevent: ${e.kind}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
const isSse = (init?: RequestInit) => new Headers(init?.headers).get("accept") === "text/event-stream";
/** A request that never answers, but fails when aborted, like fetch. */
const never = (init?: RequestInit) =>
  new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

beforeEach(() => useData.setState({ lastSeq: null, stream: "off" }));
afterEach(() => vi.unstubAllGlobals());

test("the head comes from since=latest in one request", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => (calls.push(url), json({ items: [], next: 4210 })));
  expect(await headSeq(new AbortController().signal)).toBe(4210);
  expect(calls).toEqual(["api/events?since=latest"]);
});

test("an engine that refuses since=latest is paged, a bounded number of pages", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    if (url.endsWith("latest")) return json({ error: { code: "bad_request", message: "since" } }, 400);
    return url.endsWith("since=0") ? page([1, 2]) : url.endsWith("since=2") ? page([3]) : page([]);
  });
  expect(await headSeq(new AbortController().signal)).toBe(3);
  expect(calls).toEqual(["api/events?since=latest", "api/events?since=0", "api/events?since=2", "api/events?since=3"]);
  // One that ignores it (answers from the beginning) is paged too.
  calls.length = 0;
  let n = 0;
  vi.stubGlobal("fetch", async (url: string) => (calls.push(url), page([++n])));
  expect(await headSeq(new AbortController().signal)).toBe(41);
  expect(calls.length).toBe(41);
});

test("events after the head arrive in order; the next connection resumes after the last one", async () => {
  const headers: (string | null)[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (!isSse(init)) return json({ items: [], next: 2 });
    headers.push(new Headers(init?.headers).get("last-event-id"));
    return headers.length === 1 ? sse([ev(3), ev(4), ev(2)]) : never(init);
  });
  const got: number[] = [];
  let resets = 0;
  const stop = startStream({ onEvents: (e) => got.push(...e.map((x) => x.seq)), onReset: () => (resets += 1) }, { backoffMs: [5] });
  await vi.waitFor(() => expect(headers.length).toBe(2));
  stop();
  expect([resets, got, headers, useData.getState().lastSeq]).toEqual([1, [3, 4], ["2", "4"], 4]);
});

test("an engine that is away is retried with backoff from the same event", async () => {
  const headers: (string | null)[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (!isSse(init)) return json({ items: [], next: 7 });
    headers.push(new Headers(init?.headers).get("last-event-id"));
    if (headers.length <= 2) throw new TypeError("connection refused");
    return never(init);
  });
  const stop = startStream({ onEvents: () => {}, onReset: () => {} }, { backoffMs: [5, 10] });
  await vi.waitFor(() => expect(headers.length).toBe(3));
  stop();
  expect(headers).toEqual(["7", "7", "7"]);
});

test("a response that is not an event stream falls back to long polling", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (url.endsWith("latest")) return json({ items: [], next: 1 });
    if (isSse(init)) return json({ items: [], next: 1 });
    return url.includes("since=1&") ? page([2]) : never(init);
  });
  const got: number[] = [];
  const stop = startStream({ onEvents: (e) => got.push(...e.map((x) => x.seq)), onReset: () => {} }, { waitS: 1 });
  await vi.waitFor(() => expect(got).toEqual([2]));
  await vi.waitFor(() => expect(urls).toContain("api/events?since=2&wait=1"));
  expect(useData.getState().stream).toBe("polling");
  stop();
});

test("a stream that brings no bytes (a buffering proxy) is given up for long polling", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (url.endsWith("latest")) return json({ items: [], next: 5 });
    if (isSse(init)) {
      // Headers arrive, then nothing: the body never yields; aborting the request errors it, as fetch does.
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return never(init);
  });
  const stop = startStream({ onEvents: () => {}, onReset: () => {} }, { stallMs: 30, waitS: 1 });
  await vi.waitFor(() => expect(urls).toContain("api/events?since=5&wait=1"));
  stop();
});

test("a restarted engine (lastSeq reset) is followed from its new head", async () => {
  let heads = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("latest")) return json({ items: [], next: ++heads === 1 ? 100 : 3 });
    return never(init);
  });
  let resets = 0;
  const stop = startStream({ onEvents: () => {}, onReset: () => (resets += 1) });
  await vi.waitFor(() => expect(useData.getState().lastSeq).toBe(100));
  useData.setState({ lastSeq: null });
  await vi.waitFor(() => expect(useData.getState().lastSeq).toBe(3));
  stop();
  expect(resets).toBe(2);
});

test("sleep leaves no abort listener behind", async () => {
  const controller = new AbortController();
  const add = vi.spyOn(controller.signal, "addEventListener");
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  await sleep(1, controller.signal);
  await sleep(1, controller.signal);
  expect(add).toHaveBeenCalledTimes(2);
  expect(remove).toHaveBeenCalledTimes(2);
});
