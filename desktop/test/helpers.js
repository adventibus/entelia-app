// @ts-check
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));

export function tempHome() {
  return mkdtempSync(join(tmpdir(), "entelia-app-test-"));
}

/** @param {number} pid */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** @param {() => boolean} check @param {number} ms */
export async function waitFor(check, ms = 5000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return check();
}

/** @param {string} file */
export async function readPid(file) {
  await waitFor(() => existsSync(file) && readFileSync(file, "utf8").length > 0);
  return Number(readFileSync(file, "utf8"));
}

/**
 * A runtime config with no engine (an unreachable URL) and the given workers.
 * @param {string} home
 * @param {import("../src/config.js").WorkerSpec[]} workers
 * @returns {import("../src/config.js").RuntimeConfig}
 */
export function workerOnlyConfig(home, workers) {
  return { path: join(home, "runtime.yaml"), base: home, engine: { url: "http://127.0.0.1:9" }, python: null, logs: "logs", workers };
}
