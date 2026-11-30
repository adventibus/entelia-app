// @ts-check
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createAppServer, LAUNCH_COOKIE } from "../../server/src/server.js";
import { createRuntimeHandler, workerCommand } from "../src/runtime-api.js";
import { loadConfig } from "../src/config.js";
import { Supervisor } from "../src/supervisor.js";
import { tempHome, waitFor } from "./helpers.js";

const home = tempHome();
const config = loadConfig(join(home, "runtime.yaml"));
config.engine = { url: "http://127.0.0.1:9" };
const supervisor = new Supervisor({ config, home, token: "t", reaper: false });
const server = createAppServer({ dist: home, engineUrl: "http://127.0.0.1:9", runtime: createRuntimeHandler(supervisor), launchSecret: "s" });
let base = "";
const headers = { cookie: `${LAUNCH_COOKIE}=s`, "content-type": "application/json" };

before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const a = /** @type {import("node:net").AddressInfo} */ (server.address());
  base = `http://127.0.0.1:${a.port}/api/runtime`;
  await supervisor.start();
});
after(async () => {
  await supervisor.stopAll();
  server.close();
});

test("worker commands from the Add Worker sheet", () => {
  assert.deepEqual(workerCommand({ kind: "python", name: "w", agents: "a.b:C, d", effects: "" }), ["python", "-m", "entelia", "worker", "--agents", "a.b:C,d", "--worker-id", "w"]);
  assert.deepEqual(workerCommand({ kind: "builtin", name: "b", modules: ["llm", "mcp"] }), [
    "python", "-m", "entelia", "worker", "--effects", "entelia.effects.llm", "--effects", "entelia.effects.mcp", "--worker-id", "b",
  ]);
  assert.deepEqual(workerCommand({ kind: "command", name: "c", command: "node w.js 'x y'" }), ["node", "w.js", "x y"]);
  assert.throws(() => workerCommand({ kind: "builtin", name: "b", modules: ["rm"] }));
});

test("add a worker, read its logs, restart it, remove it", async () => {
  const command = `${process.execPath} -e "console.log('hello from w'); setInterval(() => {}, 1000)"`;
  const added = await fetch(`${base}/processes`, { method: "POST", headers, body: JSON.stringify({ kind: "command", name: "w", command }) });
  assert.equal(added.status, 201);
  const [row] = await added.json();
  assert.equal(row.status, "running");
  assert.ok(await waitFor(() => (supervisor.get("w")?.logs(5) ?? []).length > 0));
  const logs = await (await fetch(`${base}/processes/w/logs?lines=5`, { headers })).json();
  assert.deepEqual(logs, { name: "w", lines: ["hello from w\n"] });
  const restarted = await (await fetch(`${base}/processes/w/restart`, { method: "POST", headers })).json();
  assert.notEqual(restarted.started, row.started);
  const list = await (await fetch(`${base}/processes`, { headers })).json();
  assert.deepEqual(list.map((/** @type {any} */ p) => p.name), ["w"]);
  assert.equal((await fetch(`${base}/processes/w`, { method: "DELETE", headers })).status, 200);
  assert.deepEqual(await (await fetch(`${base}/processes`, { headers })).json(), []);
});

test("bad requests say why", async () => {
  const bad = await fetch(`${base}/processes`, { method: "POST", headers, body: JSON.stringify({ kind: "command", name: "Bad Name", command: "x" }) });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /lowercase/);
  assert.equal((await fetch(`${base}/processes/nope/logs`, { headers })).status, 404);
});

test("the group's settings read and save; a restart applies them", async () => {
  const config = await (await fetch(`${base}/config`, { headers })).json();
  assert.equal(config.engine.url, "http://127.0.0.1:9");
  const saved = await fetch(`${base}/config`, { method: "PUT", headers, body: JSON.stringify({ engine: { data_dir: "d2", port: 9000 }, python: "/usr/bin/python3" }) });
  assert.deepEqual(await saved.json(), { restart_required: true });
  assert.equal(supervisor.config.engine.port, 9000);
  assert.equal((await fetch(`${base}/config`, { method: "PUT", headers, body: JSON.stringify({ engine: { port: 0 } }) })).status, 400);
});
