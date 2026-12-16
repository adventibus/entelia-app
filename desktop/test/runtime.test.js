// @ts-check
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { locate } from "../src/paths.js";
import { backoff, Runtime } from "../src/runtime.js";

const parts = { python: "", server: "s", definition: "d", ui: "u", isolated: true };
/** @param {string} script @returns {any} */
const child = (script) => (/** @type {any} */ _p, /** @type {any} */ _a, /** @type {any} */ o) => spawn(process.execPath, ["-e", script], o);
const next = (/** @type {Runtime} */ r, /** @type {string} */ state) => new Promise((done) => {
  const on = (/** @type {any} */ s) => { if (s.state === state) { r.off("status", on); done(s); } };
  r.on("status", on);
});

test("the address is taken, and a stop ends the child", async () => {
  const r = new Runtime({ home: "h", parts, spawnImpl: child("console.log('noise'); console.log('{\"url\":\"http://x/#token=t\"}'); setInterval(()=>{},1e3)") });
  const up = next(r, "up");
  r.start();
  assert.equal((await up).url, "http://x/#token=t");
  await r.stop();
  assert.equal(r.status.state, "stopped");
});

test("an exit is said and the runtime started again", async () => {
  const r = new Runtime({ home: "h", parts, wait: () => 0.01, spawnImpl: child("console.log('{\"error\":\"no disk\"}'); process.exitCode = 1") });
  const failed = next(r, "failed");
  r.start();
  assert.equal((await failed).error, "no disk");
  await next(r, "starting");
  await r.stop();
});

test("a folder in use is not tried again", async () => {
  const r = new Runtime({ home: "h", parts, wait: () => 0, spawnImpl: child("console.log('{\"error\":\"in use\",\"kind\":\"busy\"}')") });
  const failed = next(r, "failed");
  r.start();
  await failed;
  await new Promise((d) => setTimeout(d, 100));
  assert.equal(r.status.state, "failed");
});

test("a program that cannot be started is a failure, not a crash", async () => {
  const r = new Runtime({ home: "h", parts: { ...parts, python: "/no/such/python" }, wait: () => 60 });
  const failed = next(r, "failed");
  r.start();
  assert.match((await failed).error, /ENOENT/);
  await r.stop();
});

test("the wait grows to a bound; the packaged parts are the app's own", () => {
  assert.deepEqual([0, 1, 5, 99].map(backoff), [0.5, 1, 16, 30]);
  assert.equal(locate({ packaged: true, resourcesPath: "/r", platform: "linux" }).python, "/r/runtime/python/bin/python3");
  assert.throws(() => locate({ packaged: false, env: {} }), /ENTELIA_PYTHON/);
});
