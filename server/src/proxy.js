// @ts-check
// Reverse proxy of /api to the engine. Bodies stream both ways without buffering, so server-sent events
// reach the browser as the engine writes them. Authorization passes through untouched; hop-by-hop headers
// are dropped (RFC 9110 §7.6.1), and so are the browser's cookies (they belong to this server).
import http from "node:http";
import https from "node:https";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/** @param {import("node:http").IncomingHttpHeaders} headers */
export function withoutHopByHop(headers) {
  const named = String(headers.connection ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  /** @type {import("node:http").OutgoingHttpHeaders} */
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(key) || named.includes(key)) continue;
    out[key] = value;
  }
  return out;
}

/**
 * @typedef {object} ProxyOptions
 * @property {URL} engine
 * @property {Record<string, string>} [extraHeaders] added to the upstream request
 * @property {(body: Buffer, status: number) => Buffer} [rewrite] buffers the response and rewrites it
 */

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {ProxyOptions} options
 */
export function proxy(req, res, { engine, extraHeaders = {}, rewrite }) {
  const headers = withoutHopByHop(req.headers);
  // The app's own cookies (the desktop launch secret) are for this server, never for the engine.
  delete headers.cookie;
  const client = req.socket.remoteAddress ?? "";
  headers["x-forwarded-for"] = req.headers["x-forwarded-for"] ? `${req.headers["x-forwarded-for"]}, ${client}` : client;
  headers["x-forwarded-proto"] = "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
  if (req.headers.host) headers["x-forwarded-host"] = req.headers.host;
  headers.host = engine.host;
  Object.assign(headers, extraHeaders);
  if (rewrite) delete headers["accept-encoding"];

  const base = engine.pathname.replace(/\/$/, "");
  const transport = engine.protocol === "https:" ? https : http;
  const upstream = transport.request(
    {
      protocol: engine.protocol,
      hostname: engine.hostname,
      port: engine.port,
      method: req.method,
      path: base + (req.url ?? "/"),
      headers,
    },
    (up) => {
      const status = up.statusCode ?? 502;
      const outHeaders = withoutHopByHop(up.headers);
      if (rewrite) {
        /** @type {Buffer[]} */
        const chunks = [];
        up.on("data", (c) => chunks.push(c));
        up.on("end", () => {
          const body = rewrite(Buffer.concat(chunks), status);
          outHeaders["content-length"] = body.length;
          res.writeHead(status, outHeaders).end(body);
        });
        return;
      }
      if (String(up.headers["content-type"] ?? "").startsWith("text/event-stream")) {
        // An event stream stays open for as long as the browser listens: no idle timeouts, no Nagle delay.
        res.socket?.setTimeout(0).setNoDelay(true);
        up.socket.setTimeout(0).setNoDelay(true);
      }
      res.writeHead(status, outHeaders);
      res.flushHeaders();
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (res.headersSent) return void res.destroy();
    const message = JSON.stringify({ error: `the engine at ${engine.origin} is not reachable` });
    res.writeHead(502, { "content-type": "application/json" }).end(message);
  });
  // The browser went away (closed tab, aborted fetch): stop the upstream request, or an event stream
  // would stay open on the engine forever.
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.pipe(upstream);
}
