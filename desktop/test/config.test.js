// @ts-check
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import yaml from "js-yaml";
import { loadConfig, loadToken, saveConfig } from "../src/config.js";
import { Supervisor } from "../src/supervisor.js";
import { splitWords, joinWords } from "../src/shell-words.js";
import { tempHome } from "./helpers.js";

test("first run writes defaults with no workers", () => {
  const home = tempHome();
  const config = loadConfig(join(home, "runtime.yaml"));
  assert.deepEqual(config.engine, { data_dir: "data", port: 8780, host: "127.0.0.1" });
  assert.deepEqual(config.workers, []);
  assert.ok(readFileSync(join(home, "runtime.yaml"), "utf8").includes("port: 8780"));
});

test("the Python Runtime Manager's runtime.yaml loads and saves back", () => {
  const home = tempHome();
  const file = join(home, "runtime.yaml");
  writeFileSync(
    file,
    [
      "engine: {binary: ./entelia-engine, data_dir: data, port: 8765}",
      "api: {port: 8766}",
      "workers:",
      "  - name: demo",
      "    command: [python, -m, entelia, worker, --agents, 'tests.sdk.demo:Add,Total', --worker-id, demo]",
      "  - name: shell",
      "    command: node worker.js --flag 'a b'",
      "    replicas: 2",
      "",
    ].join("\n"),
  );
  const config = loadConfig(file);
  assert.equal(config.engine.port, 8765);
  assert.equal(config.workers.length, 2);
  saveConfig(config);
  const again = /** @type {any} */ (yaml.load(readFileSync(file, "utf8")));
  assert.equal(again.engine.binary, "./entelia-engine");
  assert.equal(again.workers[1].replicas, 2);
  const supervisor = new Supervisor({ config: loadConfig(file), home, token: "t", reaper: false });
  assert.deepEqual(
    supervisor.rows().map((r) => r.name),
    ["engine", "demo", "shell-1", "shell-2"],
  );
  assert.equal(supervisor.get("shell-1")?.row().command, "node worker.js --flag 'a b'");
  // `python` becomes a real interpreter to run, but the row shows the configured command.
  assert.match(supervisor.get("demo")?.row().command ?? "", /^python -m entelia worker/);
  assert.notEqual(supervisor.get("demo")?.spec.command[0], "python");
});

test("addWorker persists the worker in runtime.yaml", async () => {
  const home = tempHome();
  const config = loadConfig(join(home, "runtime.yaml"));
  config.engine = { url: "http://127.0.0.1:9" };
  const supervisor = new Supervisor({ config, home, token: "t", reaper: false });
  supervisor.addWorker({ name: "extra", command: [process.execPath, "-e", "setInterval(() => {}, 1000)"] });
  const saved = /** @type {any} */ (yaml.load(readFileSync(join(home, "runtime.yaml"), "utf8")));
  assert.equal(saved.workers[0].name, "extra");
  assert.throws(() => supervisor.addWorker({ name: "extra", command: ["x"] }), /exists/);
  assert.equal(await supervisor.removeWorker("extra"), true);
  assert.deepEqual(/** @type {any} */ (yaml.load(readFileSync(join(home, "runtime.yaml"), "utf8"))).workers, []);
  await supervisor.stopAll();
});

test("the token is created once, 64 hex, readable by the user only", { skip: process.platform === "win32" }, () => {
  const home = tempHome();
  const token = loadToken(home);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(loadToken(home), token);
  assert.equal(statSync(join(home, "token")).mode & 0o777, 0o600);
});

test("shell words split and join like sh", () => {
  assert.deepEqual(splitWords(`node w.js --name 'a b' "c \\"d\\"" e\\ f`), ["node", "w.js", "--name", "a b", 'c "d"', "e f"]);
  assert.equal(joinWords(["node", "a b", "it's"]), `node 'a b' 'it'"'"'s'`);
  assert.throws(() => splitWords("node 'open"), /unclosed/);
});
