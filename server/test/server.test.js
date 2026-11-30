// @ts-check
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { createAppServer, LAUNCH_COOKIE } from "../src/server.js";

/** @typedef {{ method: string, url: string, headers: http.IncomingHttpHeaders, body: string }} Seen */

/** @param {http.Server} server */
function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(/** @type {import("node:net").AddressInfo} */ (server.address()).port)));
}

/** A stand-in engine that records what it receives. */
function fakeEngine() {
  /** @type {Seen[]} */
  const seen = [];
  /** @type {(() => void) | null} */
  let releaseStream = null;
  let streamClosed = false;
  const server = http.createServer((req, res) => {
    if (req.url === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: first\n\n");
      releaseStream = () => res.end("data: last\n\n");
      req.on("close", () => (streamClosed = true));
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      if (req.url === "/api/capabilities") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ engine: "entelia-engine", capabilities: { process_management: false, tokens: true } }));
        return;
      }
      res.writeHead(201, { "content-type": "application/json", connection: "keep-alive, x-secret", "x-secret": "hop", "keep-alive": "timeout=99" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return {
    server,
    seen,
    get streamClosed() {
      return streamClosed;
    },
    release: () => releaseStream?.(),
  };
}

const dist = await mkdtemp(join(tmpdir(), "entelia-app-dist-"));
await mkdir(join(dist, "assets"));
await writeFile(join(dist, "index.html"), "<!doctype html><title>entelia</title>");
await writeFile(join(dist, "assets", "app-abc123.js"), "console.log(1)");

/** @param {number} port @param {string} path @param {RequestInit & {host?: string}} [init] */
async function call(port, path, init = {}) {
  return fetch(`http://127.0.0.1:${port}${path}`, init);
}

/** @param {number} port @param {string} path @param {Record<string, string>} [headers] */
function rawStatus(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path, headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject);
  });
}

describe("static files", () => {
  const engine = fakeEngine();
  const app = createAppServer({ dist, engineUrl: "http://127.0.0.1:9" });
  let port = 0;
  before(async () => {
    await listen(engine.server);
    port = await listen(app);
  });
  after(() => {
    app.close();
    engine.server.close();
  });

  test("hashed assets are immutable, index.html is not cached", async () => {
    const asset = await call(port, "/assets/app-abc123.js");
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.match(asset.headers.get("content-type") ?? "", /javascript/);
    const index = await call(port, "/");
    assert.equal(index.headers.get("cache-control"), "no-cache");
    assert.match(index.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
    assert.equal(index.headers.get("x-content-type-options"), "nosniff");
  });

  test("unknown pages fall back to index.html, unknown assets are 404", async () => {
    const page = await call(port, "/runs/survey-1");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>entelia/);
    assert.equal((await call(port, "/assets/missing.js")).status, 404);
  });

  test("paths that leave the bundle are refused", async () => {
    // Raw requests: fetch would normalise the dot segments before sending them.
    for (const path of ["/../../etc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/assets/%2e%2e%2f%2e%2e%2fpackage.json", "/a%00b", "/x%5c..%5cy"]) {
      assert.equal(await rawStatus(port, path), 400, path);
    }
  });

  test("healthz answers without the engine", async () => {
    const res = await call(port, "/healthz");
    assert.deepEqual(await res.json(), { ok: true });
  });

  test("the engine being down is a 502 with a sentence", async () => {
    const res = await call(port, "/api/health");
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /not reachable/);
  });
});

describe("proxy", () => {
  const engine = fakeEngine();
  /** @type {http.Server} */
  let app;
  let port = 0;
  before(async () => {
    const enginePort = await listen(engine.server);
    app = createAppServer({ dist, engineUrl: `http://127.0.0.1:${enginePort}` });
    port = await listen(app);
  });
  after(() => {
    app.close();
    engine.server.close();
  });

  test("method, body, query and Authorization pass through", async () => {
    const res = await call(port, "/api/runs?x=1", {
      method: "POST",
      body: JSON.stringify({ agent: "quickstart:total" }),
      headers: { authorization: "Bearer abc", "content-type": "application/json" },
    });
    assert.equal(res.status, 201);
    const seen = engine.seen.at(-1);
    assert.equal(seen?.method, "POST");
    assert.equal(seen?.url, "/api/runs?x=1");
    assert.equal(seen?.body, '{"agent":"quickstart:total"}');
    assert.equal(seen?.headers.authorization, "Bearer abc");
    assert.equal(seen?.headers["x-forwarded-proto"], "http");
    assert.equal(seen?.headers["x-forwarded-host"], `127.0.0.1:${port}`);
  });

  test("hop-by-hop headers are dropped, including ones named by Connection", async () => {
    const res = await call(port, "/api/workers");
    assert.equal(res.headers.get("x-secret"), null);
    assert.notEqual(res.headers.get("keep-alive"), "timeout=99");
  });

  test("the browser's cookies never reach the engine", async () => {
    await call(port, "/api/runs", { headers: { cookie: `${LAUNCH_COOKIE}=secret; other=1` } });
    assert.equal(engine.seen.at(-1)?.headers.cookie, undefined);
  });

  test("the pod never patches capabilities or adds a token", async () => {
    const caps = await (await call(port, "/api/capabilities", { headers: { cookie: `${LAUNCH_COOKIE}=x` } })).json();
    assert.equal(caps.capabilities.process_management, false);
    assert.equal(engine.seen.at(-1)?.headers.authorization, undefined);
  });

  test("/api/runtime is proxied to the engine when there is no supervisor", async () => {
    await call(port, "/api/runtime/processes");
    assert.equal(engine.seen.at(-1)?.url, "/api/runtime/processes");
  });

  test("an event stream's first event arrives before the upstream ends, and a client abort closes upstream", async () => {
    const controller = new AbortController();
    const res = await call(port, "/api/events", { signal: controller.signal });
    const reader = /** @type {ReadableStream<Uint8Array>} */ (res.body).getReader();
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /data: first/);
    controller.abort();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(engine.streamClosed, true);
  });
});

describe("desktop hooks", () => {
  const engine = fakeEngine();
  /** @type {http.Server} */
  let app;
  let port = 0;
  const secret = "s3cret";
  const runtime = {
    /** @type {import("../src/server.js").RuntimeHandler["handle"]} */
    async handle(_req, res, url) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ runtime: url.pathname }));
    },
  };
  before(async () => {
    const enginePort = await listen(engine.server);
    app = createAppServer({ dist, engineUrl: `http://127.0.0.1:${enginePort}`, runtime, injectToken: "tok", launchSecret: secret });
    port = await listen(app);
  });
  after(() => {
    app.close();
    engine.server.close();
  });
  const cookie = { cookie: `${LAUNCH_COOKIE}=${secret}` };

  test("capabilities report process management", async () => {
    const caps = await (await call(port, "/api/capabilities", { headers: cookie })).json();
    assert.equal(caps.capabilities.process_management, true);
    assert.equal(caps.capabilities.runtime_config, true);
    assert.equal(caps.capabilities.tokens, true);
    assert.equal(caps.runtime, "app");
  });

  test("runtime routes need the launch cookie", async () => {
    assert.equal((await call(port, "/api/runtime/processes")).status, 401);
    assert.equal((await call(port, "/api/runtime/processes", { headers: { cookie: `${LAUNCH_COOKIE}=wrong` } })).status, 401);
    const ok = await call(port, "/api/runtime/processes", { headers: cookie });
    assert.deepEqual(await ok.json(), { runtime: "/api/runtime/processes" });
  });

  test("the token is injected only for the app window and never over a given one", async () => {
    await call(port, "/api/runs");
    assert.equal(engine.seen.at(-1)?.headers.authorization, undefined);
    await call(port, "/api/runs", { headers: cookie });
    assert.equal(engine.seen.at(-1)?.headers.authorization, "Bearer tok");
    await call(port, "/api/runs", { headers: { ...cookie, authorization: "Bearer mine" } });
    assert.equal(engine.seen.at(-1)?.headers.authorization, "Bearer mine");
  });

  test("/launch/<secret> sets the launch cookie; a wrong secret does not", async () => {
    const ok = await call(port, `/launch/${secret}`, { redirect: "manual" });
    assert.equal(ok.status, 302);
    assert.match(ok.headers.get("set-cookie") ?? "", new RegExp(`${LAUNCH_COOKIE}=${secret}; Path=/; HttpOnly; SameSite=Strict`));
    const bad = await call(port, "/launch/nope", { redirect: "manual" });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers.get("set-cookie"), null);
  });

  test("a foreign Host is refused (DNS rebinding)", async () => {
    assert.equal(await rawStatus(port, "/api/health", { host: `evil.example:${port}` }), 421);
    assert.equal(await rawStatus(port, "/healthz", { host: `localhost:${port}` }), 200);
  });
});
