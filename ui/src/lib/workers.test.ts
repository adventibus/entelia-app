import { expect, test } from "vitest";
import { mergeWorkers } from "./workers";
import type { Process, WorkerSession } from "../api/types";

const proc = (name: string, kind: "engine" | "worker" = "worker") => ({ name, kind, status: "running" }) as Process;
const session = (worker: string, id: string, language = "python") => ({ worker, session: id, language }) as WorkerSession;

test("processes and sessions merge by name; the engine comes first", () => {
  const rows = mergeWorkers([proc("python-survey"), proc("engine", "engine")], [session("python-survey", "s1"), session("ext", "s2", "rust"), session("ext", "s3", "rust")]);
  expect(rows.map((r) => r.name)).toEqual(["engine", "ext", "python-survey"]);
  expect(rows[1]?.sessions).toHaveLength(2);
  expect(rows[1]?.process).toBeNull();
  expect(rows[1]?.language).toBe("Rust");
  expect(rows[2]?.sessions).toHaveLength(1);
});
