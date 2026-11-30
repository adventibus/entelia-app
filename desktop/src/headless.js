// @ts-check
// The desktop app's process group and server without a window: `node src/headless.js [--config FILE]
// [--home DIR] [--port N]`. Prints the launch URL; Ctrl-C stops the whole group.
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { startApp } from "./app.js";

const { values } = parseArgs({ options: { config: { type: "string" }, home: { type: "string" }, port: { type: "string" } } });
const home = values.home ?? process.env.ENTELIA_APP_HOME ?? join(homedir(), ".entelia-app");
const app = await startApp({ home, ...(values.config ? { configPath: values.config } : {}), port: Number(values.port ?? 0) });
console.log(`entelia app: ${app.launchUrl}`);
await app.started;
console.log("process group started");

let stopping = false;
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    await app.stop();
    process.exit(0);
  });
}
process.on("exit", () => app.supervisor.killAllNow());
