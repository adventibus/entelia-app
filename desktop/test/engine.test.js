// @ts-check
// With a real engine (ENTELIA_ENGINE_BIN): the desktop app starts it, and capabilities report process
// management to the window that carries the launch cookie.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { startApp } from "../src/app.js";
import { alive, tempHome } from "./helpers.js";

async function freePort() {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", () => r(undefined)));
  const port = /** @type {import("node:net").AddressInfo} */ (s.address()).port;
  await new Promise((r) => s.close(() => r(undefined)));
  return port;
}

test("the engine starts in the group and capabilities say process management", { skip: !process.env.ENTELIA_ENGINE_BIN && "set ENTELIA_ENGINE_BIN" }, async () => {
  const home = tempHome();
  const configPath = join(home, "runtime.yaml");
  writeFileSync(configPath, `engine: {data_dir: data, port: ${await freePort()}}\nworkers: []\n`);
  const app = await startApp({ home, configPath });
  try {
    await app.started;
    const launch = await fetch(app.launchUrl, { redirect: "manual" });
    const cookie = (launch.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const caps = await (await fetch(`${app.url}api/capabilities`, { headers: { cookie } })).json();
    assert.equal(caps.capabilities.process_management, true);
    assert.equal(caps.runtime, "app");
    // The engine has a token now; without the app's cookie the request carries none and is refused.
    assert.equal((await fetch(`${app.url}api/runs`)).status, 401);
    assert.equal((await fetch(`${app.url}api/runs`, { headers: { cookie } })).status, 200);
    const engine = app.supervisor.get("engine");
    assert.equal(engine?.row().status, "running");
    const pid = /** @type {number} */ (engine?.pid);
    await app.stop();
    assert.equal(alive(pid), false);
  } finally {
    await app.stop();
  }
});
