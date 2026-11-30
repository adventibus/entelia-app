// The engine's event stream: one connection for the whole app. Server-sent events read with fetch (so the
// saved token travels in the Authorization header), resumed with Last-Event-ID after a drop; where a stream
// cannot be read (a proxy that buffers it), long-poll JSON (`?since=&wait=`). Events go to `onEvent` in
// seq order; the caller decides what they make stale.
import { ApiError, api, authHeaders, url } from "../api/client";
import type { EngineEvent, Page } from "../api/types";
import { SseParser } from "../lib/sse";
import { useData, type StreamState } from "./data";

const WAIT_S = 25;
const BACKOFF_MS = [500, 1000, 2000, 5000, 10_000];

export interface StreamHandlers {
  onEvents: (events: EngineEvent[]) => void;
  /** The stream (re)connected after a gap it could not cover: reload what is shown. */
  onReset: () => void;
}

function setState(stream: StreamState) {
  if (useData.getState().stream !== stream) useData.setState({ stream });
}

/** Pages an engine without `since=latest` walks before giving up and following from where it got. */
const HEAD_PAGES = 40;

/**
 * The newest event's seq: `?since=latest` answers `{items: [], next: <head>}` at once. An engine that refuses
 * it (400) or ignores it (answers events from 0) is paged instead, at most HEAD_PAGES pages.
 */
export async function headSeq(signal: AbortSignal): Promise<number> {
  try {
    const page = await api.get<Page<EngineEvent>>("api/events?since=latest", signal);
    if (!page.items.length && typeof page.next === "number") return page.next;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 400) throw error;
  }
  let since = 0;
  for (let i = 0; i < HEAD_PAGES; i++) {
    const page = await api.get<Page<EngineEvent>>(`api/events?since=${since}`, signal);
    const last = page.items[page.items.length - 1];
    if (!last) break;
    since = last.seq;
  }
  return since;
}

/** Waits `ms`, or less when `signal` aborts; leaves no listener behind either way. */
export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

type SseEnd = "ended" | "not-a-stream" | "stalled";

/**
 * Reads one SSE response until it ends. The engine writes a keep-alive every ~15 s, so a stream that brings
 * no bytes for `stallMs` sits behind a proxy that buffers it: that is answered "stalled".
 */
async function readSse(since: number, outer: AbortSignal, stallMs: number, deliver: (e: EngineEvent[]) => void): Promise<SseEnd> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  outer.addEventListener("abort", abort, { once: true });
  let stalled = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, stallMs);
  };
  try {
    arm();
    const res = await fetch(url(`api/events?since=${since}`), {
      headers: { ...authHeaders(), accept: "text/event-stream", "last-event-id": String(since) },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    if (!res.body || !String(res.headers.get("content-type")).startsWith("text/event-stream")) {
      await res.body?.cancel();
      return "not-a-stream";
    }
    setState("live");
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    const parser = new SseParser();
    for (;;) {
      arm();
      const { value, done } = await reader.read();
      if (done) return "ended";
      const events: EngineEvent[] = [];
      for (const m of parser.push(value)) {
        try {
          events.push(JSON.parse(m.data) as EngineEvent);
        } catch {
          // A message that is not an event (a comment, a keep-alive) changes nothing.
        }
      }
      if (events.length) deliver(events);
    }
  } catch (error) {
    if (stalled && !outer.aborted) return "stalled";
    throw error;
  } finally {
    clearTimeout(watchdog);
    outer.removeEventListener("abort", abort);
  }
}

async function longPoll(since: number, signal: AbortSignal, waitS: number): Promise<EngineEvent[]> {
  setState("polling");
  const page = await api.get<Page<EngineEvent>>(`api/events?since=${since}&wait=${waitS}`, signal);
  return page.items;
}

export interface StreamOptions {
  /** No bytes on the event stream for this long: switch to long polling (the engine keeps alive every ~15 s). */
  stallMs?: number;
  backoffMs?: number[];
  waitS?: number;
}

/** Follows the stream until `stop()`. Setting `lastSeq` to null (the engine restarted) starts over from its head. */
export function startStream(handlers: StreamHandlers, options: StreamOptions = {}): () => void {
  const { stallMs = 45_000, backoffMs = BACKOFF_MS, waitS = WAIT_S } = options;
  const controller = new AbortController();
  let connection = new AbortController();
  const stopAll = () => connection.abort();
  controller.signal.addEventListener("abort", stopAll, { once: true });
  let sse = typeof ReadableStream !== "undefined" && typeof TextDecoderStream !== "undefined";
  const unsubscribe = useData.subscribe((s, prev) => {
    if (s.lastSeq === null && prev.lastSeq !== null) connection.abort();
  });

  const deliver = (events: EngineEvent[]) => {
    const last = useData.getState().lastSeq;
    if (last === null) return;
    const fresh = events.filter((e) => e.seq > last).sort((a, b) => a.seq - b.seq);
    if (!fresh.length) return;
    useData.setState({ lastSeq: fresh[fresh.length - 1]!.seq });
    handlers.onEvents(fresh);
  };

  void (async () => {
    let failures = 0;
    while (!controller.signal.aborted) {
      if (connection.signal.aborted) connection = new AbortController();
      const signal = connection.signal;
      try {
        setState("connecting");
        let since = useData.getState().lastSeq;
        if (since === null) {
          since = await headSeq(signal);
          useData.setState({ lastSeq: since });
          handlers.onReset();
        }
        if (sse) {
          const end = await readSse(since, signal, stallMs, deliver);
          // The stream ended (the engine or a proxy closed it): resume after a breath, from the last event.
          if (end === "ended") await sleep(backoffMs[0]!, signal);
          else sse = false;
        } else {
          deliver(await longPoll(since, signal, waitS));
        }
        failures = 0;
      } catch {
        if (controller.signal.aborted) break;
        // A restart of the engine (lastSeq reset) is not a failure: start over at once.
        if (signal.aborted) continue;
        setState("off");
        await sleep(backoffMs[Math.min(failures, backoffMs.length - 1)]!, controller.signal);
        failures += 1;
      }
    }
    setState("off");
  })();
  return () => {
    unsubscribe();
    controller.abort();
  };
}
