// @ts-check
// The app server: the UI bundle plus a reverse proxy of /api to the engine. Both packagings run this code.
// The server pod uses it as is. The desktop app adds `runtime` (its process-group supervisor, answering
// /api/runtime/*), a launch secret that only its own window carries as a cookie, and the engine token; then
// the capabilities the UI reads say that process management exists.
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { proxy } from "./proxy.js";
import { serveStatic } from "./static.js";

const SECURITY_HEADERS = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

export const LAUNCH_COOKIE = "entelia_launch";

/**
 * @typedef {object} RuntimeHandler
 * @property {(req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<void>} handle
 */

/**
 * @typedef {object} AppServerOptions
 * @property {string} dist folder holding index.html and assets/
 * @property {string} engineUrl base URL of the engine
 * @property {RuntimeHandler} [runtime] desktop only: answers /api/runtime/*
 * @property {string | (() => string | undefined)} [injectToken] desktop only: engine token for the app's window
 * @property {string} [launchSecret] desktop only: the cookie value that marks the app's own window
 */

/** @param {string | undefined} header */
export function parseCookies(header) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

/**
 * Capabilities as the engine reports them, with process management switched on (desktop only).
 * @param {Buffer} body
 * @param {number} status
 */
export function patchCapabilities(body, status) {
  if (status !== 200) return body;
  try {
    const caps = JSON.parse(body.toString("utf8"));
    caps.capabilities = { ...(caps.capabilities ?? {}), process_management: true, runtime_config: true };
    caps.runtime = "app";
    return Buffer.from(JSON.stringify(caps));
  } catch {
    return body;
  }
}

/** @param {AppServerOptions} options */
export function createAppServer({ dist, engineUrl, runtime, injectToken, launchSecret }) {
  const engine = new URL(engineUrl);
  const desktop = Boolean(runtime);

  const server = http.createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    handle(req, res).catch((error) => {
      if (res.headersSent) return void res.destroy();
      res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: String(error?.message ?? error) }));
    });
  });

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://app.invalid");
    if (desktop && !hostIsLocal(req)) {
      // A page on another site that resolves its own name to 127.0.0.1 (DNS rebinding) must not reach
      // the supervisor or borrow the engine token.
      res.writeHead(421, { "content-type": "text/plain" }).end("misdirected request\n");
      return;
    }
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end('{"ok":true}');
      return;
    }
    if (launchSecret && url.pathname.startsWith("/launch/")) return launch(res, url.pathname.slice("/launch/".length));
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return api(req, res, url);
    // The raw path, not the parsed one: URL parsing resolves `%2e%2e` segments, hiding a traversal attempt.
    return serveStatic(req, res, dist, (req.url ?? "/").split("?")[0] ?? "/");
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {URL} url
   */
  async function api(req, res, url) {
    const fromApp = Boolean(launchSecret) && parseCookies(req.headers.cookie)[LAUNCH_COOKIE] === launchSecret;
    if (runtime && url.pathname.startsWith("/api/runtime")) {
      if (!fromApp) {
        res.writeHead(401, { "content-type": "application/json" }).end('{"error":"the process group answers the app window only"}');
        return;
      }
      return runtime.handle(req, res, url);
    }
    /** @type {Record<string, string>} */
    const extraHeaders = {};
    const token = typeof injectToken === "function" ? injectToken() : injectToken;
    if (token && fromApp && !req.headers.authorization) extraHeaders.authorization = `Bearer ${token}`;
    const rewrite = desktop && req.method === "GET" && url.pathname === "/api/capabilities" ? patchCapabilities : undefined;
    proxy(req, res, { engine, extraHeaders, ...(rewrite ? { rewrite } : {}) });
  }

  /**
   * The app's window opens /launch/<secret> once: it gets the launch cookie and lands on the app. Any other
   * page on this machine can reach the port but cannot know the secret.
   * @param {http.ServerResponse} res
   * @param {string} given
   */
  function launch(res, given) {
    const a = Buffer.from(given);
    const b = Buffer.from(launchSecret ?? "");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      res.writeHead(403, { "content-type": "text/plain" }).end("forbidden\n");
      return;
    }
    res.writeHead(302, { location: "/", "set-cookie": `${LAUNCH_COOKIE}=${launchSecret}; Path=/; HttpOnly; SameSite=Strict`, "cache-control": "no-store" }).end();
  }

  /** @param {http.IncomingMessage} req */
  function hostIsLocal(req) {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const host = String(req.headers.host ?? "").toLowerCase();
    return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  }

  return server;
}
