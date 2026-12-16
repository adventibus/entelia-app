// Starts the real system behind the built bundle (host/run.sh), and stops it after the tests. With
// UI_HOST_KEEP a host that already runs is used as it is and left running.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const cache = process.env.UI_CACHE ?? join(homedir(), ".cache/entelia-ui");
const ready = join(cache, "host.json");
const stop = join(cache, "host.stop");

export default async function setup(): Promise<() => Promise<void>> {
  if (!existsSync(fileURLToPath(new URL("../../dist/index.html", import.meta.url)))) throw new Error("Build the bundle first: npm run build");
  if (process.env.UI_HOST_KEEP && existsSync(ready)) {
    process.env.UI_HOST = readFileSync(ready, "utf8");
    return async () => {};
  }
  mkdirSync(cache, { recursive: true });
  const log = openSync(join(cache, "host.log"), "w");
  const host = spawn(fileURLToPath(new URL("./host/run.sh", import.meta.url)), [], { stdio: ["ignore", log, log], env: { ...process.env, UI_CACHE: cache, UI_HOST_READY: ready, UI_HOST_STOP: stop, UI_HOST_PARENT: String(process.pid) } });
  let ended = false;
  host.on("exit", () => (ended = true));
  await sleep(1_000); // run.sh removes what an earlier host left
  for (let i = 0; !existsSync(ready); i++) {
    if (ended || i > 600) throw new Error(`The host did not start. See ${join(cache, "host.log")}`);
    await sleep(200);
  }
  await sleep(100);
  process.env.UI_HOST = readFileSync(ready, "utf8");
  return async () => {
    writeFileSync(stop, "");
    for (let i = 0; !ended && i < 200; i++) await sleep(200);
  };
}
