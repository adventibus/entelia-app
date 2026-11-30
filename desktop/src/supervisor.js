// @ts-check
// The process group: the engine and the configured workers as children of the app, each in its own process
// group. Started engine first (workers wait for its health check), restarted with backoff when they exit,
// stopped workers first and engine last. A reaper process and group.json make sure nothing survives the app.
import { join, resolve } from "node:path";
import { saveConfig } from "./config.js";
import { findEngine, withPython } from "./engine-binary.js";
import { ManagedProcess } from "./managed-process.js";
import { sweepOrphans, writeGroupFile, commandLineOf } from "./orphans.js";
import { ReaperClient } from "./reaper-client.js";
import { splitWords } from "./shell-words.js";

const HEALTH_WAIT_MS = 30_000;
const SUPERVISE_MS = 250;
/** A process that ran this long before exiting restarts at once, its backoff forgotten. */
const STABLE_S = 60;

/** Seconds to wait before restart number `restarts`. @param {number} restarts */
export function backoff(restarts) {
  return Math.min(30, 0.5 * 2 ** Math.min(restarts, 6));
}

/**
 * @typedef {object} SupervisorOptions
 * @property {import("./config.js").RuntimeConfig} config
 * @property {string} home the app's folder: logs, group.json
 * @property {string} token the engine's admin token, given to every process
 * @property {string} [resourcesPath] the packaged app's resources (bundled engine)
 * @property {boolean} [reaper] start the reaper (default true)
 */

export class Supervisor {
  /** @param {SupervisorOptions} options */
  constructor({ config, home, token, resourcesPath, reaper = true }) {
    this.config = config;
    this.home = home;
    this.token = token;
    this.resourcesPath = resourcesPath;
    this.logDir = resolve(home, config.logs);
    this.groupFile = join(home, "group.json");
    /** @type {Map<string, ManagedProcess>} */
    this.processes = new Map();
    this.reaper = reaper ? new ReaperClient() : null;
    /** @type {ReturnType<typeof setInterval> | null} */
    this.timer = null;
    this.stopping = false;
    const e = config.engine;
    this.engineUrl = e.url ?? `http://${e.host ?? "127.0.0.1"}:${e.port}`;
    if (!e.url) this.add(this.engineProcess());
    for (const spec of config.workers) for (const p of this.workerProcesses(spec)) this.add(p);
  }

  engineProcess() {
    const e = this.config.engine;
    const found = findEngine({ base: this.config.base, ...(e.binary ? { binary: e.binary } : {}), ...(this.resourcesPath ? { resourcesPath: this.resourcesPath } : {}) });
    const args = ["serve", "--port", String(e.port)];
    if (e.config) args.push("--config", e.config);
    else args.push("--data-dir", e.data_dir ?? "data");
    return new ManagedProcess({
      name: "engine",
      kind: "engine",
      command: "path" in found ? [found.path, ...args] : [],
      shown: [e.binary ?? "entelia-engine", ...args],
      env: { ENTELIA_TOKEN: this.token },
      cwd: this.config.base,
      logDir: this.logDir,
      ...("missing" in found ? { missing: found.missing } : {}),
    });
  }

  /** @param {import("./config.js").WorkerSpec} spec */
  workerProcesses(spec) {
    const shown = typeof spec.command === "string" ? splitWords(spec.command) : [...spec.command];
    const command = withPython(shown, this.config.python);
    const replicas = Math.max(1, Number(spec.replicas ?? 1));
    const env = { ENTELIA_URL: this.engineUrl, ENTELIA_TOKEN: this.token, ...Object.fromEntries(Object.entries(spec.env ?? {}).map(([k, v]) => [k, String(v)])) };
    return Array.from({ length: replicas }, (_, i) =>
      new ManagedProcess({
        name: replicas === 1 ? spec.name : `${spec.name}-${i + 1}`,
        kind: "worker",
        command,
        shown,
        env,
        cwd: this.config.base,
        logDir: this.logDir,
      }),
    );
  }

  /** @param {ManagedProcess} p */
  add(p) {
    this.processes.set(p.name, p);
    p.on("started", () => {
      if (p.pid) this.reaper?.add(p.pid);
      this.recordGroups();
    });
    p.on("exit", () => {
      if (p.pid) this.reaper?.del(p.pid);
      this.recordGroups();
    });
  }

  recordGroups() {
    const groups = [];
    for (const p of this.processes.values()) {
      if (!p.running || !p.pid) continue;
      groups.push({ pid: p.pid, cmdline: commandLineOf(p.pid) ?? "" });
    }
    try {
      writeGroupFile(this.groupFile, groups);
    } catch {
      // The home folder is gone; the reaper still covers a crash.
    }
  }

  /** Start everything: sweep what a crashed launch left, the engine, its health, then the workers. */
  async start() {
    sweepOrphans(this.groupFile);
    const engine = this.processes.get("engine");
    if (engine) {
      engine.start();
      await this.waitHealthy(engine);
    }
    for (const p of this.processes.values()) if (p.kind === "worker") p.start();
    this.timer = setInterval(() => this.supervise(), SUPERVISE_MS);
  }

  /** @param {ManagedProcess} engine */
  async waitHealthy(engine) {
    const deadline = Date.now() + HEALTH_WAIT_MS;
    while (Date.now() < deadline && engine.running) {
      try {
        const res = await fetch(`${this.engineUrl}/api/health`, { signal: AbortSignal.timeout(1000) });
        if (res.status < 500) return true;
      } catch {
        // Not listening yet.
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  supervise() {
    if (this.stopping) return;
    const now = Date.now() / 1000;
    for (const p of this.processes.values()) {
      if (!p.wanted || p.running || p.spec.missing || p.exitCode === null) continue;
      if (p.nextStart === 0) {
        const ranLong = p.started !== null && now - p.started > STABLE_S;
        p.nextStart = now + (ranLong ? 0.5 : backoff(p.restarts));
        continue;
      }
      if (now >= p.nextStart) {
        p.restarts += 1;
        p.nextStart = 0;
        p.start();
      }
    }
  }

  rows() {
    return [...this.processes.values()].map((p) => p.row());
  }

  /** @param {string} name */
  get(name) {
    return this.processes.get(name);
  }

  /** @param {string} name @param {"start" | "stop" | "restart"} verb */
  async act(name, verb) {
    const p = this.processes.get(name);
    if (!p) return null;
    if (verb !== "start") await p.stop();
    if (verb !== "stop") {
      p.nextStart = 0;
      p.start();
    }
    return p.row();
  }

  /** Add a worker to the group and to runtime.yaml. @param {import("./config.js").WorkerSpec} spec */
  addWorker(spec) {
    if (this.config.workers.some((w) => w.name === spec.name) || this.processes.has(spec.name)) throw new Error(`a worker named ${spec.name} exists`);
    const created = this.workerProcesses(spec);
    this.config.workers.push(spec);
    saveConfig(this.config);
    for (const p of created) {
      this.add(p);
      p.start();
    }
    return created.map((p) => p.row());
  }

  /** Stop a worker and remove it from runtime.yaml. @param {string} name */
  async removeWorker(name) {
    const spec = this.config.workers.find((w) => w.name === name);
    if (!spec) return false;
    for (const [key, p] of [...this.processes]) {
      if (p.kind === "worker" && (key === name || key.startsWith(`${name}-`))) {
        await p.stop();
        p.close();
        this.processes.delete(key);
      }
    }
    this.config.workers = this.config.workers.filter((w) => w !== spec);
    saveConfig(this.config);
    return true;
  }

  /** Stop the whole group: workers first, the engine last. */
  async stopAll() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    const all = [...this.processes.values()];
    await Promise.all(all.filter((p) => p.kind === "worker").map((p) => p.stop()));
    await Promise.all(all.filter((p) => p.kind === "engine").map((p) => p.stop()));
    for (const p of all) p.close();
    this.recordGroups();
    this.reaper?.close();
  }

  /** Last resort on process exit (synchronous): SIGKILL every group still running. */
  killAllNow() {
    for (const p of this.processes.values()) {
      if (p.running && p.pid) {
        try {
          process.kill(process.platform === "win32" ? p.pid : -p.pid, "SIGKILL");
        } catch {
          // Gone.
        }
      }
    }
  }
}
