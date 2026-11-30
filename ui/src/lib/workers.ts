// The Workers table: Runtime Manager processes and live worker sessions merged by name, so a supervised
// worker is one row whether or not it is connected right now.
import type { Process, WorkerSession } from "../api/types";
import { processStatus, type Status } from "./status";

export interface WorkerRow {
  name: string;
  kind: "engine" | "worker";
  language: string;
  process: Process | null;
  sessions: WorkerSession[];
}

export function mergeWorkers(processes: Process[], sessions: WorkerSession[]): WorkerRow[] {
  const rows = new Map<string, WorkerRow>();
  for (const p of processes) {
    rows.set(p.name, { name: p.name, kind: p.kind === "engine" ? "engine" : "worker", language: p.kind === "engine" ? "Rust" : "", process: p, sessions: [] });
  }
  for (const s of sessions) {
    const name = s.worker || s.session;
    const row = rows.get(name) ?? { name, kind: "worker" as const, language: "", process: null, sessions: [] };
    row.sessions.push(s);
    rows.set(name, row);
  }
  for (const row of rows.values()) {
    if (!row.language && row.sessions[0]) row.language = languageWord(row.sessions[0].language);
  }
  return [...rows.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "engine" ? -1 : 1));
}

export function languageWord(language: string): string {
  const words: Record<string, string> = { python: "Python", typescript: "TypeScript", rust: "Rust", javascript: "JavaScript", go: "Go" };
  return words[language] ?? language;
}

/** A supervised worker reads as its process; an unsupervised one is listed only while connected. */
export function workerStatus(row: WorkerRow): Status {
  if (row.process) return processStatus(row.process);
  return { word: "Connected", tone: "success" };
}
