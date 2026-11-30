// Every change the person makes goes through here: call the engine, say what happened in the toolbar,
// refresh. Failures say why in red; the caller learns whether it worked (undefined: it did not). Each request
// that changes a run carries the caller's `operation` id (lib/operation.ts: one per intent, kept for retries),
// and a run is started under an id the caller chose, so a retry after a lost answer is never a second change.
import { api, enc } from "../api/client";
import type { Process, Token } from "../api/types";
import { refreshNow } from "./sync";
import { ui } from "./ui";

async function act<T>(work: () => Promise<T>, done: string): Promise<T | undefined> {
  try {
    const result = await work();
    ui.say(done);
    void refreshNow();
    return result;
  } catch (error) {
    ui.say(error instanceof Error ? error.message : String(error), "bad");
    return undefined;
  }
}

export type Signal = "STOP" | "CONT" | "TERM" | "KILL" | "USR";
export type Outcome = "ok" | "fail";

const SIGNAL_DONE: Record<Signal, string> = { STOP: "Paused", CONT: "Continued", TERM: "Terminated", KILL: "Killed", USR: "Message sent" };

export const actions = {
  /** Start `agent` as run `run` (idempotent by run id: a retry is the same run). */
  startRun: (agent: string, input: unknown, run: string, version?: string) =>
    act(() => api.post<{ run: string; new: boolean }>("api/runs", { agent, input, run, ...(version ? { version } : {}) }), "Run started"),
  answer: (run: string, invocation: string, answer: unknown, operation: string) =>
    act(() => api.post(`api/runs/${enc(run)}/answer`, { invocation, answer, operation }), "Answered"),
  decide: (run: string, invocation: string, outcome: Outcome, value: unknown, operation: string) =>
    act(
      () => api.post(`api/runs/${enc(run)}/decide`, { invocation, outcome, ...(value !== undefined ? { value } : {}), operation }),
      outcome === "ok" ? "Recorded as done" : "Recorded as failed",
    ),
  /** A signal to one agent (its subtree for TERM and KILL), or to the root when `agent` is the run. */
  signal: (run: string, agent: string | null, signal: Signal, message: unknown, operation: string) =>
    act(
      () =>
        api.post(`api/runs/${enc(run)}/signals`, {
          ...(agent && agent !== run ? { agent } : {}),
          signal,
          ...(message !== undefined ? { message } : {}),
          operation,
        }),
      SIGNAL_DONE[signal],
    ),
  addToken: (name: string, scopes: string[], worker: boolean) =>
    act(() => api.post<Token & { token: string }>("api/auth/tokens", { name, scopes, worker }), "Token created"),
  revokeToken: (name: string) => act(() => api.del(`api/auth/tokens/${enc(name)}`), "Token revoked"),
  process: (name: string, verb: "start" | "stop" | "restart") =>
    act(() => api.post<Process>(`api/runtime/processes/${enc(name)}/${verb}`), { start: "Started", stop: "Stopped", restart: "Restarted" }[verb]),
  addWorker: (spec: Record<string, unknown>) => act(() => api.post<Process[]>("api/runtime/processes", spec), "Worker added"),
  removeWorker: (name: string) => act(() => api.del(`api/runtime/processes/${enc(name)}`), "Worker removed"),
  saveRuntimeConfig: (config: Record<string, unknown>) =>
    act(() => api.put<{ restart_required: boolean }>("api/runtime/config", config), "Saved; restart the app to apply"),
};
