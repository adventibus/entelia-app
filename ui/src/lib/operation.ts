// Operation ids: one per intent, not per request. The engine answers a repeated operation with its first
// answer, so a retry after a lost response is the same change, never a second one. An intent keeps its id
// until a request with it succeeds; only then does the next intent get a new one.
import { useCallback, useRef, useState } from "react";

function random(n: number): string {
  const bytes = new Uint8Array(n);
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) crypto.getRandomValues(bytes);
  else for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => (b % 36).toString(36)).join("");
}

export function newOperation(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `op-${random(24)}`;
}

/** A run id for a run the person did not name: starting is idempotent by run id, so a retry is the same run. */
export function newRunId(agent: string): string {
  const base = (agent.split(":").pop() ?? "run").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40) || "run";
  return `${base}-${random(8)}`;
}

export interface Operation {
  /** The id this intent sends, the same on every retry. */
  op: string;
  busy: boolean;
  /** Runs the request with this intent's id; a second call while one is in flight does nothing. */
  run: <T>(work: (op: string) => Promise<T | undefined>) => Promise<T | undefined>;
}

export function useOperation(): Operation {
  const [op, setOp] = useState(newOperation);
  const [busy, setBusy] = useState(false);
  const flying = useRef(false);
  const current = useRef(op);
  current.current = op;
  const run = useCallback(async <T,>(work: (op: string) => Promise<T | undefined>) => {
    if (flying.current) return undefined;
    flying.current = true;
    setBusy(true);
    try {
      const result = await work(current.current);
      // Done: the next intent is a new change. Failed or unanswered: a retry repeats this one.
      if (result !== undefined) setOp(newOperation());
      return result;
    } finally {
      flying.current = false;
      setBusy(false);
    }
  }, []);
  return { op, busy, run };
}
