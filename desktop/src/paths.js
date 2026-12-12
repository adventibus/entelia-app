// @ts-check
// Where the app's parts are: in a packaged app, under its resources (the bundled Python with the
// SEL packages and entelia_local, the Engine binary, the standard definition); in development,
// given by the environment (docs/plans/desktop-production.md §2, P5).
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const exe = process.platform === "win32" ? ".exe" : "";

/**
 * @param {{ packaged: boolean, resourcesPath?: string, env?: NodeJS.ProcessEnv }} o
 * @returns {{ python: string, server: string, definition: string, pythonPath?: string, ui: string }}
 */
export function locate({ packaged, resourcesPath = "", env = process.env }) {
  if (packaged) {
    const r = join(resourcesPath, "runtime");
    return {
      python: process.platform === "win32" ? join(r, "python", "python.exe") : join(r, "python", "bin", "python3"),
      server: join(r, "engine", `entelia-server${exe}`),
      definition: join(r, "definitions", "standard-agent-system.yaml"),
      ui: join(resourcesPath, "ui", "index.html"),
    };
  }
  const need = (/** @type {string} */ name) => {
    const v = env[name];
    if (!v) throw new Error(`development run: set ${name} (see desktop/README.md)`);
    return v;
  };
  return {
    python: need("ENTELIA_PYTHON"),
    server: need("ENTELIA_SERVER_BIN"),
    definition: need("ENTELIA_DEFINITION"),
    pythonPath: resolve(here, "..", "..", "common", "runtime", "src"),
    ui: resolve(here, "..", "..", "ui", "index.html"),
  };
}
