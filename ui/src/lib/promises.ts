// A run's promises grouped the way agents file them: by owner, then by label (in the order the labels
// first appear), each group with its open count.
import type { PromiseRecord } from "../api/types";

export interface PromiseGroup {
  key: string;
  owner: string;
  label: string;
  promises: PromiseRecord[];
  open: number;
}

export function groupPromises(promises: PromiseRecord[]): PromiseGroup[] {
  const groups = new Map<string, PromiseGroup>();
  for (const p of promises) {
    const key = `${p.owner}\u0000${p.label}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, owner: p.owner, label: p.label, promises: [], open: 0 };
      groups.set(key, g);
    }
    g.promises.push(p);
    if (p.status === "pending") g.open += 1;
  }
  const out = [...groups.values()];
  for (const g of out) g.promises.sort((a, b) => a.created.step - b.created.step || a.created.n - b.created.n);
  return out.sort((a, b) => a.owner.localeCompare(b.owner) || (a.promises[0]?.created.step ?? 0) - (b.promises[0]?.created.step ?? 0));
}

/** What a promise stands for, in a few words: the effect, the child agent, or the timer. */
export function promiseWhat(p: PromiseRecord): string {
  if (p.kind === "effect") return p.effect ?? p.import ?? "effect";
  if (p.kind === "child") return `${p.import ?? "child"} → ${p.child ?? p.id}`;
  return typeof p.args === "number" ? `Timer, ${p.args} s` : "Timer";
}

/** Where it came from: the state and step whose transition created it. */
export function promiseOrigin(p: PromiseRecord): string {
  return `${p.created.state}, step ${p.created.step}`;
}
