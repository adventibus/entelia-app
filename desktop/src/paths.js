// @ts-check
// Where the app's pieces are, in a checkout and in a packaged app.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/** The UI bundle: resources/ui when packaged, ../../ui/dist in a checkout. @param {string} [resourcesPath] */
export function uiDist(resourcesPath) {
  const packaged = resourcesPath ? join(resourcesPath, "ui") : null;
  if (packaged && existsSync(join(packaged, "index.html"))) return packaged;
  return fileURLToPath(new URL("../../ui/dist", import.meta.url));
}

/** The shared server module: bundled beside src/ when packaged, ../../server/src in a checkout. */
export async function loadServer() {
  const packaged = new URL("../server/server.js", import.meta.url);
  const checkout = new URL("../../server/src/server.js", import.meta.url);
  /** @type {typeof import("../../server/src/server.js")} */
  const mod = await import(existsSync(fileURLToPath(packaged)) ? packaged.href : checkout.href);
  return mod;
}
