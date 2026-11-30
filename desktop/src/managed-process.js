// @ts-check
// One supervised process, in a process group of its own (POSIX) so stopping it also stops whatever it
// started. Output goes to a ring buffer for the UI and to a log file rotated at 5 MB.
import { spawn, execFile } from "node:child_process";
import { createWriteStream, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { RingBuffer } from "./ring-buffer.js";
import { joinWords } from "./shell-words.js";

const LOG_LINES = 2000;
const ROTATE_BYTES = 5 * 1024 * 1024;
const STOP_GRACE_MS = 10_000;
const isWindows = process.platform === "win32";

/** Signal a whole process group; a group that is already gone is not an error. */
export function killGroup(/** @type {number} */ pid, /** @type {NodeJS.Signals} */ signal) {
  if (isWindows) {
    execFile("taskkill", ["/PID", String(pid), "/T", ...(signal === "SIGKILL" ? ["/F"] : [])], () => {});
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH: nothing left in the group.
  }
}

/**
 * @typedef {object} ProcessSpec
 * @property {string} name
 * @property {"engine" | "worker"} kind
 * @property {string[]} command resolved: absolute interpreter and binary paths
 * @property {string[]} shown the command as the configuration gave it
 * @property {Record<string, string>} env
 * @property {string} cwd
 * @property {string} logDir
 * @property {string} [missing] why the command cannot start (e.g. no engine binary)
 */

export class ManagedProcess extends EventEmitter {
  /** @param {ProcessSpec} spec */
  constructor(spec) {
    super();
    this.spec = spec;
    this.name = spec.name;
    this.kind = spec.kind;
    this.lines = new RingBuffer(LOG_LINES);
    /** @type {import("node:child_process").ChildProcess | null} */
    this.child = null;
    /** @type {number | null} */
    this.pid = null;
    this.wanted = false;
    this.running = false;
    this.restarts = 0;
    /** @type {number | null} */
    this.started = null;
    /** @type {number | null} */
    this.exitCode = null;
    this.nextStart = 0;
    this.logFile = join(spec.logDir, `${spec.name}.log`);
    /** @type {import("node:fs").WriteStream | null} */
    this.log = null;
    this.partial = "";
  }

  get status() {
    if (this.running) return "running";
    if (this.child === null && this.exitCode === null && !this.spec.missing) return "stopped";
    return this.wanted ? "exited" : "stopped";
  }

  row() {
    return {
      name: this.name,
      kind: this.kind,
      status: this.status,
      pid: this.running ? this.pid : null,
      restarts: this.restarts,
      started: this.started,
      exit_code: this.exitCode,
      command: joinWords(this.spec.shown),
    };
  }

  /** @param {number} n */
  logs(n = 200) {
    return this.lines.last(Math.max(1, Math.min(LOG_LINES, n)));
  }

  /** @param {string} text */
  write(text) {
    this.openLog();
    this.log?.write(text);
    const parts = (this.partial + text).split("\n");
    this.partial = parts.pop() ?? "";
    for (const line of parts) this.lines.push(`${line}\n`);
  }

  openLog() {
    if (this.log) return;
    mkdirSync(this.spec.logDir, { recursive: true });
    try {
      if (statSync(this.logFile).size > ROTATE_BYTES) renameSync(this.logFile, `${this.logFile}.1`);
    } catch {
      // No log yet.
    }
    this.log = createWriteStream(this.logFile, { flags: "a" });
  }

  start() {
    if (this.running) return;
    this.wanted = true;
    this.exitCode = null;
    if (this.spec.missing) {
      this.write(`${this.spec.missing}\n`);
      this.emit("change");
      return;
    }
    const [file, ...args] = this.spec.command;
    const child = spawn(/** @type {string} */ (file), args, {
      cwd: this.spec.cwd,
      env: { ...process.env, ...this.spec.env },
      detached: !isWindows,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    this.pid = child.pid ?? null;
    this.running = Boolean(child.pid);
    this.started = Date.now() / 1000;
    child.stdout?.setEncoding("utf8").on("data", (t) => this.write(t));
    child.stderr?.setEncoding("utf8").on("data", (t) => this.write(t));
    child.on("error", (error) => {
      this.write(`${this.name} could not start: ${error.message}\n`);
      this.running = false;
      this.exitCode = null;
      this.emit("change");
    });
    child.on("exit", (code, signal) => {
      this.running = false;
      this.exitCode = code ?? (signal ? 128 : null);
      // Whatever the leader left behind in its group goes with it, or it would outlive the app.
      if (this.pid) killGroup(this.pid, "SIGKILL");
      if (this.wanted) this.write(`${this.name} exited (${signal ?? `code ${code}`})\n`);
      this.emit("exit", this);
      this.emit("change");
    });
    this.emit("started", this);
    this.emit("change");
  }

  /** Stop the group: SIGTERM, then SIGKILL after 10 s. Resolves once the leader has exited. */
  stop(graceMs = STOP_GRACE_MS) {
    this.wanted = false;
    const child = this.child;
    if (!child || !this.running || !this.pid) {
      this.emit("change");
      return Promise.resolve();
    }
    const pid = this.pid;
    return new Promise((resolve) => {
      const kill = setTimeout(() => killGroup(pid, "SIGKILL"), graceMs);
      child.once("exit", () => {
        clearTimeout(kill);
        resolve(undefined);
      });
      killGroup(pid, "SIGTERM");
    });
  }

  close() {
    this.log?.end();
    this.log = null;
  }
}
