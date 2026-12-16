// @ts-check
// The local system (common/runtime, `entelia_runtime local`) as the app's one child. The runtime
// supervises the Engine and the Workers; this supervises the runtime: started again, later each time,
// when it exits, and stopped when the app quits. It also stops by itself once the app is gone.
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createInterface } from "node:readline";

/** Seconds to wait before start number `n` after a failure. @param {number} n */
export const backoff = (n) => Math.min(30, 0.5 * 2 ** Math.min(n, 6));

/** @typedef {{ state: "stopped" | "starting" | "up" | "failed", url?: string, error?: string }} Status */

export class Runtime extends EventEmitter {
  /** @param {{ home: string, parts: import("./paths.js").Parts, spawnImpl?: typeof spawn, wait?: (n: number) => number }} o */
  constructor(o) {
    super();
    this.o = o;
    /** @type {Status} */
    this.status = { state: "stopped" };
    /** @type {import("node:child_process").ChildProcess | null} */
    this.child = null;
    this.failures = 0;
    this.stopping = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this.timer = undefined;
  }

  /** @param {Status} s */
  set(s) {
    this.status = s;
    this.emit("status", s);
  }

  start() {
    if (this.child) return;
    this.stopping = false;
    const { python, server, definition, ui, isolated } = this.o.parts;
    const env = { ...process.env };
    // the bundled Python reads only its own packages: nothing of the person's Python
    if (isolated) for (const k of Object.keys(env)) if (k.startsWith("PYTHON")) delete env[k];
    const args = [...(isolated ? ["-I"] : []), "-m", "entelia_runtime", "local", "--home", this.o.home,
      "--server", server, "--definition", definition, "--ui", ui, "--parent-pid", String(process.pid)];
    this.set({ state: "starting" });
    const child = (this.o.spawnImpl ?? spawn)(python, args, { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.child = child;
    let error = "";
    let final = false;
    let upAt = 0;
    createInterface({ input: /** @type {import("node:stream").Readable} */ (child.stdout) }).on("line", (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.url) {
        upAt = Date.now();
        this.set({ state: "up", url: m.url });
      } else if (m.error) {
        error = m.error;
        final = m.kind === "busy"; // another process has the folder: starting again would fail the same way
      } else if (m.log) this.emit("log", m.log);
    });
    child.stderr?.on("data", (d) => { if (!error) this.lastStderr = String(d).slice(-2000); });
    child.on("error", (e) => { error = e.message; ended(null); });
    child.on("exit", (code) => ended(code));
    const ended = (/** @type {number | null} */ code) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopping) return this.set({ state: "stopped" });
      if (upAt && Date.now() - upAt > 60_000) this.failures = 0;
      this.set({ state: "failed", error: error || this.lastStderr || `the local system stopped (${code})` });
      if (!final) this.timer = setTimeout(() => this.start(), (this.o.wait ?? backoff)(this.failures++) * 1000);
    };
  }

  /** Stops the runtime; it stops everything it started. @param {number} [graceMs] */
  async stop(graceMs = 40_000) {
    this.stopping = true;
    clearTimeout(this.timer);
    const child = this.child;
    if (!child) return this.set({ state: "stopped" });
    const exited = new Promise((r) => child.once("exit", r));
    child.kill("SIGTERM");
    const t = setTimeout(() => child.kill("SIGKILL"), graceMs);
    await exited;
    clearTimeout(t);
  }
}
