// Who serves a definition and who imports it, from the registry and the live worker sessions.
import type { DefinitionRow, WorkerSession } from "../api/types";

export const defKey = (d: Pick<DefinitionRow, "name" | "version">) => `${d.name}@${d.version}`;

/** Effects the engine itself serves (no worker session lists them). */
export const BUILTIN_EFFECTS = new Set(["human:ask"]);

/** Worker sessions that serve this version, by the engine's `served_by` session ids. */
export function servers(def: Pick<DefinitionRow, "served_by">, workers: WorkerSession[]): WorkerSession[] {
  const ids = new Set(def.served_by);
  return workers.filter((w) => ids.has(w.session));
}

/** Agents that import this definition by name (any range). */
export function importers(def: Pick<DefinitionRow, "name">, kind: "agent" | "effect", agents: DefinitionRow[]): DefinitionRow[] {
  return agents.filter((a) => Object.values(a.imports ?? {}).some((i) => (kind === "effect" ? "effect" in i && i.effect === def.name : "agent" in i && i.agent === def.name)));
}
