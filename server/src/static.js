// @ts-check
// Static files of the UI bundle. Hashed assets are immutable; index.html is never cached, so a new bundle
// is picked up on the next load. Any other GET that is not a file answers index.html (the UI routes by hash,
// but a reload of a deep link must still land in the app). Paths that try to leave the bundle are refused.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const TYPES = /** @type {Record<string, string>} */ ({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
});

const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * The file under `dist` a URL path names, or null when the path is not a safe relative path.
 * @param {string} dist
 * @param {string} pathname raw (still percent-encoded) URL path
 */
export function resolveInDist(dist, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const parts = decoded.split("/");
  if (parts.some((p) => p === ".." || p === ".")) return null;
  const root = resolve(dist);
  const file = resolve(join(root, decoded));
  if (file !== root && !file.startsWith(root + sep)) return null;
  return file;
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {string} dist
 * @param {string} pathname
 */
export async function serveStatic(req, res, dist, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain" }).end("method not allowed\n");
    return;
  }
  const file = resolveInDist(dist, pathname);
  if (!file) {
    res.writeHead(400, { "content-type": "text/plain" }).end("bad path\n");
    return;
  }
  const found = await stat(file).catch(() => null);
  if (found?.isFile()) return send(req, res, file, found.size, pathname.startsWith("/assets/") ? IMMUTABLE : "no-cache");
  if (pathname.startsWith("/assets/")) {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found\n");
    return;
  }
  const index = join(dist, "index.html");
  const page = await stat(index).catch(() => null);
  if (!page) {
    res.writeHead(503, { "content-type": "text/plain" }).end("the UI bundle is missing; build it with `npm run build -w ui`\n");
    return;
  }
  return send(req, res, index, page.size, "no-cache");
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {string} file
 * @param {number} size
 * @param {string} cache
 */
function send(req, res, file, size, cache) {
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": size,
    "cache-control": cache,
  });
  if (req.method === "HEAD") return void res.end();
  createReadStream(file).pipe(res);
}
