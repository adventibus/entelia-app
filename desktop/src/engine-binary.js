// @ts-check
// Where the engine binary and Python come from. The engine: runtime.yaml's engine.binary, then
// $ENTELIA_ENGINE_BIN, then the copy bundled with the app, then `entelia-engine` on PATH, then
// ~/.entelia/bin. A leading `python`/`python3` in a worker command becomes the configured interpreter.
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

const isWindows = process.platform === "win32";
/** @param {string} name */
const exe = (name) => (isWindows ? `${name}.exe` : name);

/** @param {string} file */
function executable(file) {
  try {
    accessSync(file, isWindows ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} name */
export function onPath(name) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, exe(name));
    if (executable(file)) return file;
  }
  return null;
}

/**
 * @param {{ binary?: string, base: string, resourcesPath?: string }} where
 * @returns {{ path: string } | { missing: string }}
 */
export function findEngine({ binary, base, resourcesPath }) {
  const candidates = [
    binary ? (isAbsolute(binary) ? binary : join(base, binary)) : null,
    process.env.ENTELIA_ENGINE_BIN || null,
    resourcesPath ? join(resourcesPath, "bin", exe("entelia-engine")) : null,
    onPath("entelia-engine"),
    join(homedir(), ".entelia", "bin", exe("entelia-engine")),
  ];
  for (const c of candidates) if (c && executable(c)) return { path: c };
  return {
    missing:
      "No entelia-engine binary was found. Set engine.binary in runtime.yaml or ENTELIA_ENGINE_BIN, or install the engine on PATH.",
  };
}

/** The interpreter for `python` in a worker command. @param {string | null} configured */
export function findPython(configured) {
  if (configured) return configured;
  return onPath(isWindows ? "python" : "python3") ?? onPath("python") ?? (isWindows ? "python" : "python3");
}

/** @param {string[]} command @param {string | null} python */
export function withPython(command, python) {
  const [first, ...rest] = command;
  return first === "python" || first === "python3" ? [findPython(python), ...rest] : command;
}
