// A stand-in for the app: a supervisor with one sleeper worker. The reaper test SIGKILLs this process.
import { join } from "node:path";
import { Supervisor } from "../../src/supervisor.js";

const home = /** @type {string} */ (process.argv[2]);
const config = {
  path: join(home, "runtime.yaml"),
  base: home,
  engine: { url: "http://127.0.0.1:9" },
  python: null,
  logs: "logs",
  workers: [{ name: "sleeper", command: [process.execPath, new URL("./sleeper.js", import.meta.url).pathname] }],
};
const supervisor = new Supervisor({ config, home, token: "t" });
await supervisor.start();
console.log("ready");
setInterval(() => {}, 1000);
