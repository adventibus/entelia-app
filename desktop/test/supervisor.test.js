// @ts-check
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { backoff, Supervisor } from "../src/supervisor.js";
import { RingBuffer } from "../src/ring-buffer.js";
import { commandLineOf, sweepOrphans } from "../src/orphans.js";
import { FIXTURES, alive, readPid, tempHome, waitFor, workerOnlyConfig } from "./helpers.js";

const posix = process.platform !== "win32";

test("stopAll stops a worker and the grandchild it started", { skip: !posix }, async () => {
  const home = tempHome();
  const pidFile = join(home, "grandchild.pid");
  const config = workerOnlyConfig(home, [{ name: "sleeper", command: [process.execPath, join(FIXTURES, "sleeper.js")], env: { GRANDCHILD_PID_FILE: pidFile } }]);
  const supervisor = new Supervisor({ config, home, token: "t", reaper: false });
  await supervisor.start();
  const worker = supervisor.get("sleeper");
  const grandchild = await readPid(pidFile);
  assert.ok(worker?.pid && alive(worker.pid));
  assert.ok(alive(grandchild));
  assert.equal(supervisor.rows()[0]?.status, "running");
  await supervisor.stopAll();
  assert.ok(await waitFor(() => !alive(grandchild)), "the grandchild is gone");
  assert.equal(alive(/** @type {number} */ (worker?.pid)), false);
  assert.equal(supervisor.rows()[0]?.status, "stopped");
});

test("a process that exits is restarted with backoff, its output kept", async () => {
  const home = tempHome();
  const config = workerOnlyConfig(home, [{ name: "crasher", command: [process.execPath, join(FIXTURES, "crasher.js")] }]);
  const supervisor = new Supervisor({ config, home, token: "t", reaper: false });
  await supervisor.start();
  const p = supervisor.get("crasher");
  assert.ok(await waitFor(() => (p?.restarts ?? 0) >= 2, 6000), `restarted twice (restarts=${p?.restarts})`);
  assert.ok(await waitFor(() => p?.row().exit_code === 3), "the last exit code is shown");
  assert.ok(p?.logs(50).some((l) => l.includes("crashing")));
  assert.ok(readFileSync(join(home, "logs", "crasher.log"), "utf8").includes("crashing"));
  await supervisor.stopAll();
  assert.deepEqual([0, 1, 2, 6, 10].map(backoff), [0.5, 1, 2, 30, 30]);
});

test("the ring buffer keeps the last lines only", () => {
  const ring = new RingBuffer(3);
  for (const n of [1, 2, 3, 4, 5]) ring.push(String(n));
  assert.deepEqual(ring.last(10), ["3", "4", "5"]);
  assert.deepEqual(ring.last(2), ["4", "5"]);
});

test("a missing engine binary leaves an Exited engine row that says why", async () => {
  const home = tempHome();
  const saved = process.env.ENTELIA_ENGINE_BIN;
  const path = process.env.PATH;
  process.env.ENTELIA_ENGINE_BIN = join(home, "nowhere");
  process.env.PATH = "";
  try {
    const config = { ...workerOnlyConfig(home, []), engine: { binary: "./missing-engine", data_dir: "data", port: 1, host: "127.0.0.1" } };
    const supervisor = new Supervisor({ config, home, token: "t", reaper: false });
    await supervisor.start();
    const engine = supervisor.get("engine");
    assert.equal(engine?.row().status, "exited");
    assert.match(engine?.logs(5).join("") ?? "", /No entelia-engine binary/);
    await supervisor.stopAll();
  } finally {
    if (saved === undefined) delete process.env.ENTELIA_ENGINE_BIN;
    else process.env.ENTELIA_ENGINE_BIN = saved;
    process.env.PATH = path;
  }
});

test("orphans recorded by a crashed launch are swept; a reused pid is not touched", { skip: !posix }, async () => {
  const home = tempHome();
  const orphan = spawn(process.execPath, [join(FIXTURES, "sleeper.js")], { detached: true, stdio: "ignore" });
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  await waitFor(() => commandLineOf(/** @type {number} */ (orphan.pid)) !== null);
  const file = join(home, "group.json");
  writeFileSync(
    file,
    JSON.stringify([
      { pid: orphan.pid, cmdline: commandLineOf(/** @type {number} */ (orphan.pid)) },
      { pid: stranger.pid, cmdline: "something else entirely" },
    ]),
  );
  const killed = sweepOrphans(file);
  assert.deepEqual(killed, [orphan.pid]);
  assert.ok(await waitFor(() => !alive(/** @type {number} */ (orphan.pid))));
  assert.ok(alive(/** @type {number} */ (stranger.pid)));
  process.kill(-(/** @type {number} */ (stranger.pid)), "SIGKILL");
});

test("when the app is killed outright, the reaper stops its groups", { skip: !posix }, async () => {
  const home = tempHome();
  const harness = spawn(process.execPath, [join(FIXTURES, "harness.js"), home], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => harness.stdout?.on("data", (d) => String(d).includes("ready") && resolve(undefined)));
  const groups = JSON.parse(readFileSync(join(home, "group.json"), "utf8"));
  assert.equal(groups.length, 1);
  const worker = groups[0].pid;
  assert.ok(alive(worker));
  harness.kill("SIGKILL");
  assert.ok(await waitFor(() => !alive(worker), 5000), "the worker died with the app");
});
