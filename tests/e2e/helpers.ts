// Shared pieces of the end-to-end tests: an app server in front of a live engine, console-error capture.
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
// @ts-expect-error -- plain JS module checked by the server's own tsconfig
import { createAppServer } from "../../server/src/server.js";

export const DIST = fileURLToPath(new URL("../../ui/dist", import.meta.url));

export async function startAppServer(engineUrl: string): Promise<{ url: string; close: () => Promise<void> }> {
  if (!existsSync(`${DIST}/index.html`)) throw new Error("build the UI first: npm run build -w ui");
  const server: Server = createAppServer({ dist: DIST, engineUrl });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Collects console errors and page errors; assert none at the end of a test. */
export function watchErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return () => expect(errors, errors.join("\n")).toEqual([]);
}

export async function noHorizontalScroll(page: Page): Promise<void> {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(scroll).toBeLessThanOrEqual(inner + 1);
}

export const MOD = process.platform === "darwin" ? "Meta" : "Control";
