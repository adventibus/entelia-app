// Large files up and down, and what cuts them off: an installation of its own, as its parts are killed.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, freeLanes, pane, settled, test } from "./lib";
import { Model } from "./model";
import { cache, fresh, Local, parts } from "./system";

let model: Model;
let local: Local;
let mine: string;
let here: string;
test.beforeAll(async () => {
  model = await Model.start();
  local = await new Local(fresh("uploads")).start();
  here = fresh("uploads-from");
  mine = join(local.home, "workspace/users/me");
  await local.state("settings");
  await local.set({ model: { driver: "openai-compatible", model: "scripted", endpoint: model.url } });
});
test.afterAll(async () => {
  await local.stop();
  model.stop();
});
test.beforeEach(async ({ page }) => {
  await freeLanes(local);
  await page.goto(`${local.url}/#token=${local.token}`);
  await settled(page);
  await pane(page, "Files");
  await expect(page.getByText(/Up to 256.0 MiB each/)).toBeVisible();
});

function make(name: string, mib: number): string {
  const path = join(here, name);
  writeFileSync(path, randomBytes(mib << 20));
  return path;
}
async function sha(path: string): Promise<string> {
  const h = createHash("sha256");
  for await (const b of createReadStream(path)) h.update(b as Buffer);
  return h.digest("hex");
}
const choose = (page: Page, path: string) => page.getByLabel("Files to upload").setInputFiles(path);
const uploads = (page: Page) => page.getByRole("list", { name: "Uploads" });
const sent = (page: Page, least: number) =>
  expect.poll(async () => Number(/Uploading \((\d+)%\)/.exec((await uploads(page).textContent()) ?? "")?.[1] ?? 0), { timeout: 60_000, intervals: [100] }).toBeGreaterThanOrEqual(least);
/** The parts that the storage holds. */
function staged(): string[] {
  const root = join(local.home, "workspace/.entelia/uploads");
  return existsSync(root) ? readdirSync(root, { recursive: true }).map(String).filter((f) => /\d{15}-\d{7}$/.test(f)) : [];
}

test("30 MiB go up and come down the same", async ({ page }) => {
  test.setTimeout(240_000);
  const file = make("large.bin", 30);
  const bodies: number[] = [];
  page.on("request", (r) => void bodies.push(r.postDataBuffer()?.length ?? 0));
  let t = Date.now();
  await choose(page, file);
  await sent(page, 20);
  if (process.env.UI_SHOTS) {
    mkdirSync(join(cache, "shots"), { recursive: true });
    await page.screenshot({ path: join(cache, "shots/30-upload-desktop-light.png") });
  }
  await expect(uploads(page)).toContainText("Uploaded", { timeout: 150_000 });
  console.log(`up: ${Date.now() - t} ms`);
  expect(await sha(join(mine, "large.bin"))).toBe(await sha(file));
  expect(Math.max(...bodies)).toBeLessThanOrEqual(1 << 20);
  expect(staged()).toEqual([]);
  await page.getByRole("link", { name: "large.bin", exact: true }).click();
  t = Date.now();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 150_000 }), page.getByRole("button", { name: "Download it" }).click()]);
  console.log(`down: ${Date.now() - t} ms`);
  expect(await sha((await download.path())!)).toBe(await sha(file));
});

test("an upload cut by a killed part of the system completes by itself", async ({ page }) => {
  test.setTimeout(180_000);
  const file = make("cut.bin", 12);
  await choose(page, file);
  await sent(page, 25);
  process.kill(parts(local.pid).tools!, "SIGKILL");
  await expect(uploads(page)).toContainText("Uploaded", { timeout: 120_000 });
  expect(await sha(join(mine, "cut.bin"))).toBe(await sha(file));
});

test("an upload goes on through a restart of the whole system's parts", async ({ page }) => {
  test.setTimeout(180_000);
  const file = make("restart.bin", 12);
  await choose(page, file);
  await sent(page, 25);
  for (const pid of Object.values(parts(local.pid))) process.kill(pid, "SIGKILL");
  await expect(uploads(page)).toContainText("Uploaded", { timeout: 150_000 });
  expect(await sha(join(mine, "restart.bin"))).toBe(await sha(file));
});

test("an upload cut by a reload goes on when the same file is chosen", async ({ page }) => {
  test.setTimeout(180_000);
  const file = make("reload.bin", 12);
  await choose(page, file);
  await sent(page, 30);
  await page.reload();
  await expect(uploads(page)).toContainText(/Not finished \(\d+%\)\. Choose the same file again/, { timeout: 40_000 });
  const had = staged().length;
  expect(had).toBeGreaterThan(3);
  let again = 0;
  page.on("request", (r) => void (r.postData()?.includes('"write_part"') && again++));
  await choose(page, file);
  await expect(uploads(page)).toContainText("Uploaded", { timeout: 120_000 });
  expect(again).toBeLessThanOrEqual(Math.ceil((12 << 20) / (720 << 10)) - had + 1);
  expect(await sha(join(mine, "reload.bin"))).toBe(await sha(file));
});

test("a cancelled upload leaves nothing", async ({ page }) => {
  await choose(page, make("cancel.bin", 12));
  await sent(page, 20);
  expect(staged().length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Cancel cancel.bin" }).click();
  await expect(uploads(page)).toHaveCount(0);
  await expect.poll(staged).toEqual([]);
  expect(existsSync(join(mine, "cancel.bin"))).toBe(false);
});

test("a file over the limit is not sent", async ({ page }) => {
  const file = join(here, "over.bin");
  writeFileSync(file, "");
  truncateSync(file, 300 << 20);
  let asked = 0;
  page.on("request", (r) => void (r.postData()?.includes("over.bin") && r.postData()?.includes('"write') && asked++));
  await choose(page, file);
  await expect(uploads(page)).toContainText("Not sent: it is 300.0 MiB, and this server takes files of up to 256.0 MiB.");
  expect(asked).toBe(0);
});
