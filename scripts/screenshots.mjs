// Screenshots of every page, light and dark, at four widths, against an engine (ENTELIA_URL, default
// http://127.0.0.1:8765). Read-only: it opens sheets and alerts but never submits one.
// Output: shots/<page>-<scheme>-<width>.png and shots/report.json (horizontal overflow, console errors).
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createAppServer } from "../server/src/server.js";

const ENGINE = process.env.ENTELIA_URL || "http://127.0.0.1:8765";
const OUT = fileURLToPath(new URL("../shots/", import.meta.url));
const DIST = fileURLToPath(new URL("../ui/dist", import.meta.url));
const WIDTHS = [1440, 1024, 760, 420];
const SCHEMES = ["light", "dark"];
const MOD = process.platform === "darwin" ? "Meta" : "Control";

const list = (path) =>
  fetch(`${ENGINE}${path}`)
    .then((r) => r.json())
    .then((page) => page.items ?? [])
    .catch(() => []);
const tasks = await list("/api/tasks");
const unknown = await list("/api/invocations?status=unknown");
const runs = await list("/api/runs");
const firstRun = tasks[0]?.run ?? runs[0]?.id ?? "job-1";
const run = encodeURIComponent(firstRun);

/** @type {{ name: string, hash: string, then?: (page: import("@playwright/test").Page) => Promise<void> }[]} */
const PAGES = [
  { name: "runs", hash: "#/runs" },
  { name: "run-graph", hash: `#/runs/${run}` },
  { name: "run-timeline", hash: `#/runs/${run}?view=timeline` },
  { name: "run-promises", hash: `#/runs/${run}?view=promises` },
  { name: "run-calls", hash: `#/runs/${run}?view=calls` },
  ...(tasks[0] ? [{ name: "needs-task", hash: `#/needs/${encodeURIComponent(tasks[0].id)}` }] : []),
  ...(unknown[0] ? [{ name: "needs-unknown", hash: `#/needs/${encodeURIComponent(unknown[0].id)}` }] : []),
  { name: "agents", hash: "#/agents" },
  { name: "effects", hash: "#/effects" },
  { name: "workers", hash: "#/workers" },
  { name: "settings", hash: "#/settings" },
  { name: "new-run-sheet", hash: "#/runs", then: (page) => page.keyboard.press(`${MOD}+KeyN`) },
  {
    name: "terminate-alert",
    hash: `#/runs/${run}`,
    then: (page) => page.getByRole("button", { name: "Terminate…" }).click(),
  },
  { name: "command-menu", hash: "#/runs", then: (page) => page.keyboard.press(`${MOD}+KeyK`) },
];

await mkdir(OUT, { recursive: true });
const server = createAppServer({ dist: DIST, engineUrl: ENGINE });
await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
const address = server.address();
const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/`;
const browser = await chromium.launch({ channel: "chrome" });
const report = [];
try {
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: "reduce" });
      for (const spec of PAGES) {
        const page = await context.newPage();
        const errors = [];
        page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(base + spec.hash);
        await page.waitForSelector("body[data-ready]");
        await page.waitForTimeout(400);
        if (spec.then) {
          await spec.then(page);
          await page.waitForTimeout(400);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        const file = `${spec.name}-${scheme}-${width}.png`;
        await page.screenshot({ path: OUT + file });
        report.push({ file, overflow: Math.max(0, overflow), errors });
        await page.close();
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
await writeFile(OUT + "report.json", JSON.stringify(report, null, 2) + "\n");
const bad = report.filter((r) => r.overflow > 1 || r.errors.length);
console.log(`${report.length} screenshots in shots/; ${bad.length} with overflow or console errors`);
for (const r of bad) console.log(`  ${r.file}: overflow ${r.overflow}px; ${r.errors.join(" | ")}`);
process.exitCode = bad.length ? 1 : 0;
