// @ts-check
// The process group's configuration: runtime.yaml in the app's home folder, the same shape the Python
// Runtime Manager reads (engine: {binary, data_dir, port} or {url}; workers: [{name, command, replicas,
// env}]); `api:` is ignored here. A token file beside it holds the engine's admin token.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import yaml from "js-yaml";

export const DEFAULT_PORT = 8780;

/**
 * @typedef {{ name: string, command: string[] | string, replicas?: number, env?: Record<string, string> }} WorkerSpec
 * @typedef {{ binary?: string, data_dir?: string, port?: number, host?: string, url?: string, config?: string }} EngineSpec
 * @typedef {{ path: string, base: string, engine: EngineSpec, python: string | null, workers: WorkerSpec[], logs: string }} RuntimeConfig
 */

/** @param {string} home */
export function defaultConfigPath(home) {
  return join(home, "runtime.yaml");
}

/** Read runtime.yaml, writing the defaults on first run. @param {string} path @returns {RuntimeConfig} */
export function loadConfig(path) {
  const file = resolve(path);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, yaml.dump({ engine: { data_dir: "data", port: DEFAULT_PORT }, workers: [] }));
  }
  const raw = /** @type {Record<string, any>} */ (yaml.load(readFileSync(file, "utf8")) ?? {});
  const engine = /** @type {EngineSpec} */ ({ ...(raw.engine ?? {}) });
  if (!engine.url) {
    engine.data_dir ??= "data";
    engine.port = Number(engine.port ?? DEFAULT_PORT);
    engine.host ??= "127.0.0.1";
  }
  return {
    path: file,
    base: dirname(file),
    engine,
    python: typeof raw.python === "string" && raw.python ? raw.python : null,
    workers: Array.isArray(raw.workers) ? raw.workers : [],
    logs: typeof raw.logs === "string" ? raw.logs : "logs",
  };
}

/** Write the configuration back. Comments in the file are not kept. @param {RuntimeConfig} config */
export function saveConfig(config) {
  /** @type {Record<string, unknown>} */
  const out = { engine: config.engine };
  if (config.python) out.python = config.python;
  if (config.logs !== "logs") out.logs = config.logs;
  out.workers = config.workers;
  writeFileSync(config.path, yaml.dump(out, { lineWidth: 120 }));
}

/** A path from the config, relative to the config's folder. @param {RuntimeConfig} config @param {string} p */
export function fromConfig(config, p) {
  return resolve(config.base, p);
}

/** The engine's admin token: 64 hex characters, created once, readable by this user only. @param {string} home */
export function loadToken(home) {
  const file = join(home, "token");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  mkdirSync(home, { recursive: true });
  const token = randomBytes(32).toString("hex");
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return token;
}
