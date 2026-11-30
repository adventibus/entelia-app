// The desktop app's process group without a window (desktop/src/headless.js): a real engine and a Python
// worker from the entelia checkout. Needs ENTELIA_ENGINE_BIN, ENTELIA_PYTHON (with entelia installed) and
// ENTELIA_REPO (the entelia checkout, for examples/python/quickstart.py); skipped otherwise.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { MOD, noHorizontalScroll, watchErrors } from "./helpers";

const { ENTELIA_ENGINE_BIN: engineBin, ENTELIA_PYTHON: python, ENTELIA_REPO: repo } = process.env;
test.skip(!engineBin || !python || !repo, "set ENTELIA_ENGINE_BIN, ENTELIA_PYTHON and ENTELIA_REPO");

const HEADLESS = fileURLToPath(new URL("../../desktop/src/headless.js", import.meta.url));
let home = "";
let app: ChildProcess;
let launchUrl = "";

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

test.beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "entelia-app-e2e-"));
  const config = {
    engine: { binary: engineBin, data_dir: "data", port: await freePort() },
    workers: [
      {
        name: "demo",
        command: [python, "-m", "entelia", "worker", "--path", join(repo ?? "", "examples", "python"), "--agents", "quickstart", "--effects", "quickstart", "--worker-id", "demo"],
      },
    ],
  };
  writeFileSync(join(home, "runtime.yaml"), JSON.stringify(config));
  app = spawn(process.execPath, [HEADLESS, "--home", home, "--config", join(home, "runtime.yaml")], { stdio: ["ignore", "pipe", "inherit"] });
  launchUrl = await new Promise<string>((resolve, reject) => {
    let out = "";
    app.stdout?.on("data", (d: Buffer) => {
      out += String(d);
      const m = /entelia app: (\S+)/.exec(out);
      if (m?.[1]) resolve(m[1]);
    });
    app.once("exit", (code) => reject(new Error(`headless exited with ${code}`)));
  });
});

test.afterAll(async () => {
  if (!app || app.exitCode !== null) return;
  const exited = new Promise((r) => app.once("exit", r));
  app.kill("SIGTERM");
  await exited;
});

test("start a run, watch it live, answer its task, read the result, manage workers", async ({ page }) => {
  const done = watchErrors(page);
  await page.goto(launchUrl);
  await expect(page.locator("body[data-ready=connected]")).toBeAttached({ timeout: 30_000 });
  const base = launchUrl.replace(/launch\/.*$/, "");
  await expect.poll(async () => JSON.stringify(await (await page.request.get(`${base}api/agents`)).json()), { timeout: 60_000 }).toContain("quickstart:total");

  await page.keyboard.press(`${MOD}+KeyN`);
  const sheet = page.getByRole("dialog", { name: "New Run" });
  await sheet.getByRole("combobox", { name: "Agent" }).click();
  await page.getByRole("option", { name: "quickstart:total" }).click();
  await sheet.getByLabel("Name:").fill("console-1");
  await sheet.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/#\/runs\/console-1$/);

  // The graph follows the run through the event stream: the root waits in multiply on its task.
  await expect(page.locator(".state-now.state-waiting")).toHaveText("multiply", { timeout: 30_000 });
  await expect(page.locator(".state-pending")).toHaveText("multiply");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByText("Multiply by?")).toBeVisible({ timeout: 30_000 });
  await inspector.getByRole("textbox", { name: "Answer" }).fill("10");
  await inspector.getByRole("button", { name: "Answer" }).click();
  await expect(page.locator(".toolbar", { has: page.getByRole("heading", { name: "console-1" }) })).toContainText("Finished", { timeout: 30_000 });
  const run = await (await page.request.get(`${base}api/runs/console-1`)).json();
  expect(run.result).toEqual({ total: 100 });

  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Calls" }).click();
  const calls = page.getByRole("grid", { name: "Calls" });
  await expect(calls.getByText("math:add").first()).toBeVisible();
  await expect(calls.getByText("Done").first()).toBeVisible();
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Promises" }).click();
  await expect(page.getByRole("grid", { name: "Promises" }).getByText("console-1/2.1", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Workers" }).click();
  await page.getByRole("grid", { name: "Workers" }).getByText("demo", { exact: true }).click();
  const before = (await (await page.request.get(`${base}api/runtime/processes/demo`)).json()).started;
  await expect(inspector.getByLabel("Logs")).not.toHaveText("No output yet.", { timeout: 30_000 });
  await inspector.getByRole("button", { name: "Restart" }).click();
  await expect.poll(async () => (await (await page.request.get(`${base}api/runtime/processes/demo`)).json()).started).not.toBe(before);

  await page.getByRole("button", { name: "Add Worker…" }).click();
  const add = page.getByRole("dialog", { name: "Add Worker" });
  await add.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: "Any Program" }).click();
  await add.getByLabel("Name:").fill("demo-2");
  await add.getByLabel("Command:").fill(`${process.execPath} -e "setInterval(() => {}, 1000)"`);
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("grid", { name: "Workers" }).getByRole("row", { name: /demo-2/ })).toContainText("Running");
  expect(readFileSync(join(home, "runtime.yaml"), "utf8")).toContain("demo-2");

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("region", { name: "Process Group" })).toBeVisible();

  await page.setViewportSize({ width: 420, height: 800 });
  await page.goto(`${base}#/runs`);
  await expect(page.getByText("console-1")).toBeVisible();
  await noHorizontalScroll(page);
  done();
});
