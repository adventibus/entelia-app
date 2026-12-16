// @ts-check
// Where the app's parts are: under its resources in a packaged app (desktop/packaging/bundle.py put
// them there), or given by the environment in development (desktop/README.md).
import { join } from "node:path";

/**
 * @typedef {{ python: string, server: string, definition: string, ui: string, isolated: boolean }} Parts
 * @param {{ packaged: boolean, resourcesPath?: string, env?: NodeJS.ProcessEnv, platform?: string }} o
 * @returns {Parts}
 */
export function locate({ packaged, resourcesPath = "", env = process.env, platform = process.platform }) {
  if (packaged) {
    const r = join(resourcesPath, "runtime");
    const win = platform === "win32";
    return {
      python: win ? join(r, "python", "python.exe") : join(r, "python", "bin", "python3"),
      server: join(r, "bin", win ? "entelia-server.exe" : "entelia-server"),
      definition: join(r, "definitions", "standard-agent-system.yaml"),
      ui: join(r, "ui"),
      isolated: true,
    };
  }
  const need = (/** @type {string} */ name) => {
    const v = env[name];
    if (!v) throw new Error(`development run: set ${name} (desktop/README.md)`);
    return v;
  };
  return { python: need("ENTELIA_PYTHON"), server: need("ENTELIA_SERVER_BIN"), definition: need("ENTELIA_DEFINITION"),
    ui: need("ENTELIA_UI"), isolated: false };
}
