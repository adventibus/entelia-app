// Keeps the data current: each route's keys load when the route opens, events from the stream mark keys
// stale and only those the route shows are fetched again (coalesced, at most a few times a second). Health
// is the only timer, plus the few lists no event announces (worker sessions, processes, logs).
import { api } from "../api/client";
import type { EngineEvent, Health } from "../api/types";
import { parseRoute } from "../lib/route";
import { runDefinitions, staleKeys, timedKeys, wantedKeys } from "../lib/keys";
import { compatible, useData } from "./data";
import { loaderFor, mergeSteps, setError } from "./load";
import { startStream } from "./stream";

const HEALTH_MS = 5000;
const TIMED_MS = 5000;
const COALESCE_MS = 250;
const TIMEOUT_MS = 15_000;

function wanted(): string[] {
  const s = useData.getState();
  const route = parseRoute(location.hash);
  const caps = s.caps?.capabilities;
  // An engine without API v1 gets its capabilities read (for the message) and nothing else.
  if (!compatible(s.caps)) return ["caps"];
  const run = route.pane === "runs" && route.id ? s.runDetail[route.id]?.run : undefined;
  return wantedKeys(route, {
    managed: Boolean(caps?.process_management),
    workspaces: Boolean(caps?.workspace_management),
    tokens: Boolean(caps?.tokens),
    runtimeConfig: Boolean(caps?.process_management && caps.runtime_config),
    runDefinitions: runDefinitions(run),
    runWorkspace: run?.workspace ?? null,
  });
}

const inFlight = new Map<string, Promise<void>>();
const again = new Set<string>();

/** Load these keys now; a key already loading loads once more after it. */
async function load(keys: string[]): Promise<void> {
  await Promise.allSettled(
    [...new Set(keys)].map((key) => {
      const running = inFlight.get(key);
      if (running) {
        again.add(key);
        return running;
      }
      const loader = loaderFor(key);
      if (!loader) return Promise.resolve();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      const p = loader(controller.signal)
        .catch((error) => setError(key, controller.signal.aborted ? "The engine did not answer in time." : error))
        .finally(() => {
          clearTimeout(timeout);
          inFlight.delete(key);
          if (again.delete(key)) void load([key]);
        });
      inFlight.set(key, p);
      return p;
    }),
  );
}

let stale = new Set<string>();
let steps = new Map<string, EngineEvent[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  flushTimer = null;
  const keys = stale;
  const more = steps;
  stale = new Set();
  steps = new Map();
  if (more.size) {
    useData.setState((s) => {
      const runDetail = { ...s.runDetail };
      for (const [run, events] of more) {
        const prev = runDetail[run] ?? { run: null, promises: [], steps: [], invocations: [] };
        runDetail[run] = { ...prev, steps: mergeSteps(prev.steps, events) };
      }
      return { runDetail };
    });
  }
  const want = new Set(wanted());
  void load([...keys].filter((k) => want.has(k)));
}

/** Events from the stream: the open run's timeline takes them directly; the rest marks keys stale. */
export function applyEvents(events: EngineEvent[]) {
  const loaded = useData.getState().runDetail;
  // The open run takes its events even before its first load has made its bundle (flush makes it).
  const route = parseRoute(location.hash);
  const open = route.pane === "runs" ? route.id : undefined;
  for (const e of events) {
    for (const k of staleKeys(e)) stale.add(k);
    if (e.run && (loaded[e.run] || e.run === open)) steps.set(e.run, [...(steps.get(e.run) ?? []), e]);
  }
  flushTimer ??= setTimeout(flush, COALESCE_MS);
}

/** Load everything the current route shows (after an action, on a route change, from Refresh). */
export async function refreshNow(): Promise<void> {
  // Capabilities first: an engine without API v1 is asked for nothing else.
  if (!useData.getState().caps) await load(["caps"]);
  await load(wanted());
  // A run's definitions are known only once the run has loaded.
  const after = wanted().filter((k) => k.startsWith("def:") && !useData.getState().definitions[k.slice(4)]);
  if (after.length) await load(after);
}

async function checkHealth(): Promise<boolean> {
  try {
    const health = await api.get<Health>("api/health", AbortSignal.timeout(TIMEOUT_MS));
    const before = useData.getState();
    const was = before.connected;
    if (engineRestarted(before.health, health)) {
      // Another engine process (maybe another store): its event numbers are not ours. Follow it from its
      // head and reload what is shown.
      useData.setState({ health, connected: true, lastOk: Date.now(), lastSeq: null, caps: null });
      setError("health", null);
      return true;
    }
    useData.setState({ health, connected: true, lastOk: Date.now() });
    setError("health", null);
    return !was;
  } catch (error) {
    useData.setState({ connected: false });
    setError("health", error);
    return false;
  }
}

/** The engine answering now is not the one before: its uptime went back, or its name or version changed. */
export function engineRestarted(prev: Health | null, next: Health): boolean {
  if (!prev) return false;
  if (prev.engine !== next.engine || prev.version !== next.version) return true;
  return typeof prev.uptime === "number" && typeof next.uptime === "number" && next.uptime < prev.uptime;
}

let stopStream: (() => void) | null = null;

function ensureStream() {
  if (stopStream || !compatible(useData.getState().caps)) return;
  stopStream = startStream({ onEvents: applyEvents, onReset: () => void refreshNow() });
}

/** Starts health checks, the event stream and the route's loads; resolves after the first load. */
export function startSync(): { ready: Promise<void>; stop: () => void } {
  const onRoute = () => void refreshNow();
  window.addEventListener("hashchange", onRoute);
  const health = setInterval(() => {
    void checkHealth().then((reconnected) => {
      if (reconnected) void refreshNow();
      if (useData.getState().connected) ensureStream();
    });
  }, HEALTH_MS);
  const timed = setInterval(() => {
    if (!document.hidden && useData.getState().connected) void load(timedKeys(wanted()));
  }, TIMED_MS);
  const ready = (async () => {
    await checkHealth();
    await refreshNow();
    if (useData.getState().connected) ensureStream();
  })();
  return {
    ready,
    stop: () => {
      window.removeEventListener("hashchange", onRoute);
      clearInterval(health);
      clearInterval(timed);
      stopStream?.();
      stopStream = null;
    },
  };
}
