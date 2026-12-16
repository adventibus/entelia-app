// @ts-check
// The local runtime (common/runtime, `python -m entelia_local`) as the app's one child: started in its
// own process group, restarted with backoff when it exits, stopped (the whole group) when the app
// quits. The runtime also stops itself when the app's process is gone (--parent-pid).
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";

/** Seconds to wait before restart number `n`. @param {number} n */
export function backoff(n) {
  return Math.min(30, 0.5 * 2 ** Math.min(n, 6));
}

/**
 * @typedef {{ state: "stopped" | "starting" | "ready" | "error" | "settings", gateway?: string, error?: string }} Status
 */

export class LocalRuntime extends EventEmitter {
  /**
   * @param {{ home: string, python: string, server: string, definition: string, pythonPath?: string,
   *           spawnImpl?: typeof spawn }} o
   */
  constructor(o) {
    super();
    this.o = o;
    /** @type {Status} */
    this.status = { state: "stopped" };
    /** @type {import("node:child_process").ChildProcess | null} */
    this.child = null;
    this.restarts = 0;
    this.stopping = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.timer = null;
  }

  /** @param {Status} s */
  set(s) {
    this.status = s;
    this.emit("status", s);
  }

  start() {
    if (this.child) return;
    this.stopping = false;
    const { home, python, server, definition, pythonPath } = this.o;
    const env = { ...process.env };
    if (pythonPath) env.PYTHONPATH = [pythonPath, env.PYTHONPATH].filter(Boolean).join(process.platform === "win32" ? ";" : ":");
    const args = ["-m", "entelia_local", "--home", home, "--server", server, "--definition", definition,
      "--parent-pid", String(process.pid)];
    this.set({ state: "starting" });
    const started = Date.now();
    const child = (this.o.spawnImpl ?? spawn)(python, args, {
      env, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    });
    this.child = child;
    let lastError = "";
    let settingsError = false;
    createInterface({ input: /** @type {import("node:stream").Readable} */ (child.stdout) }).on("line", (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.ready === true) {
        this.restarts = 0;
        this.set({ state: "ready", gateway: m.gateway });
      } else if (m.ready === false) {
        lastError = m.error;
        settingsError = m.kind === "settings";
        this.set({ state: settingsError ? "settings" : "error", error: m.error });
      } else if (m.log) {
        this.emit("log", m.log);
      }
    });
    child.stderr?.on("data", (d) => { lastError = String(d).slice(-2000); });
    child.on("exit", (code) => {
      this.child = null;
      if (this.stopping) { this.set({ state: "stopped" }); return; }
      if (settingsError) return; // waits for new settings; restarting would fail the same way
      if (Date.now() - started > 60_000) this.restarts = 0;
      const wait = backoff(this.restarts++);
      this.set({ state: "error", error: `the local system stopped (${code}); restarting in ${wait}s. ${lastError}` });
      this.timer = setTimeout(() => this.start(), wait * 1000);
    });
  }

  /** Stops the runtime and everything it started. @param {number} [graceMs] */
  async stop(graceMs = 25_000) {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    const child = this.child;
    if (!child || child.exitCode !== null) { this.set({ state: "stopped" }); return; }
    const exited = new Promise((r) => child.once("exit", r));
    signal(child, "SIGTERM");
    const t = setTimeout(() => signal(child, "SIGKILL"), graceMs);
    await exited;
    clearTimeout(t);
  }

  async restart() {
    await this.stop();
    this.start();
  }
}

/** @param {import("node:child_process").ChildProcess} child @param {NodeJS.Signals} sig */
function signal(child, sig) {
  try {
    if (process.platform !== "win32" && child.pid) process.kill(-child.pid, sig); // the whole group
    else child.kill(sig);
  } catch { /* already gone */ }
}
