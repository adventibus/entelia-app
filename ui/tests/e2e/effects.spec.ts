// Actions whose outcome is lost, and the record of them: an installation of its own, as its parts are killed.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { begin, box, expect, freeLanes, idle, log, pane, say, settled, test } from "./lib";
import { Model } from "./model";
import { cache, echo, fresh, Local, parts, python } from "./system";

let model: Model;
let local: Local;
test.beforeAll(async () => {
  model = await Model.start();
  local = await new Local(fresh("effects")).start();
  await local.state("settings");
  await local.set({ model: { driver: "openai-compatible", model: "scripted", endpoint: model.url }, sandbox: "bwrap", mcp_servers: { echo: { command: [python, echo], env: { CALLS: join(local.home, "calls") } } } });
});
test.afterAll(async () => {
  await local.stop();
  model.stop();
});
test.beforeEach(async ({ page }) => {
  await freeLanes(local);
  await page.goto(`${local.url}/#token=${local.token}`);
  await settled(page);
});

const card = (page: Page) => page.getByRole("region", { name: "This may or may not have happened" });
const shot = async (page: Page, name: string) => {
  if (!process.env.UI_SHOTS) return;
  const dir = join(cache, "shots");
  mkdirSync(dir, { recursive: true });
  for (const colorScheme of ["light", "dark"] as const)
    for (const [size, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(dir, `${name}-${size}-${colorScheme}.png`) });
    }
  await page.setViewportSize({ width: 1280, height: 800 });
};
const calls = () => readFileSync(join(local.home, "calls"), "utf8").trim().split("\n").filter((x) => x === "vanish").length;

/** A command under way when the tools' part is killed: its answer is lost. */
async function killed(page: Page, text: string): Promise<void> {
  await begin(page, text);
  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(log(page).getByText(/Running/).first()).toBeVisible();
  await page.waitForTimeout(2_500);
  process.kill(parts(local.pid).tools!, "SIGKILL");
  await expect(card(page)).toBeVisible({ timeout: 60_000 });
  await idle(page);
}

test("a command killed while it ran: did not happen, once the person has looked", async ({ page }) => {
  test.setTimeout(120_000);
  await killed(page, "run echo begun > report.txt; sleep 600");
  await expect(card(page)).toContainText("sleep 600");
  await expect(card(page)).toContainText("not repeated automatically");
  await shot(page, "26-effect");
  // refused without a word on what was looked at; it stays open
  await card(page).getByRole("button", { name: "It did not happen" }).click();
  await expect(card(page).getByRole("alert")).toContainText("write below what you looked at", { timeout: 30_000 });
  await shot(page, "27-effect-refused");
  await card(page).getByRole("textbox").fill("report.txt is not in my files");
  await card(page).getByRole("button", { name: "It did not happen" }).click();
  await expect(log(page).getByText(/You said of the uncertain action: it did not happen/)).toBeVisible({ timeout: 30_000 });
  await expect(log(page).getByText("Looked at: report.txt is not in my files")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await shot(page, "28-effect-settled");
  // the conversation goes on, and nothing was done again by itself
  await say(page, "and now");
  await expect(log(page).getByText(/echo: and now/)).toBeVisible();
  await expect(log(page).getByRole("button", { name: /sleep 600/ })).toHaveCount(1);
});

test("a command killed while it ran: it happened", async ({ page }) => {
  test.setTimeout(120_000);
  await killed(page, "run echo sent > sent.txt; sleep 601");
  await pane(page, "Needs you");
  await expect(card(page)).toContainText("sleep 601");
  await card(page).getByRole("button", { name: "It happened" }).click();
  await expect(card(page)).toHaveCount(0, { timeout: 30_000 });
  await page.reload();
  await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /sleep 601/ }).click();
  await expect(log(page).getByText(/You said of the uncertain action: it happened/)).toBeVisible();
});

test("a refused choice stays open with the reason, and another is taken", async ({ page }) => {
  await begin(page, "vanish");
  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(card(page)).toContainText("use vanish (echo)", { timeout: 40_000 });
  await card(page).getByRole("textbox").fill("nothing there");
  await card(page).getByRole("button", { name: "It did not happen" }).click();
  await expect(card(page).getByRole("alert")).toContainText("it could still happen", { timeout: 30_000 });
  await expect(card(page).getByRole("textbox")).toHaveValue("nothing there");
  await card(page).getByRole("button", { name: "It happened" }).click();
  await expect(card(page)).toHaveCount(0, { timeout: 30_000 });
  expect(calls()).toBe(1);
});

test("an action of a conversation that has ended has no buttons", async ({ page }) => {
  await begin(page, "vanish");
  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(card(page)).toBeVisible({ timeout: 40_000 });
  await idle(page);
  await page.getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: /End/ }).click();
  await page.getByRole("group").getByRole("button", { name: /End/ }).click();
  await expect(card(page)).toContainText("cannot be settled here any more", { timeout: 30_000 });
  await expect(card(page).getByRole("button")).toHaveCount(0);
});

test("the record of actions is lost: said, conversations readable, and back without a reload", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(join(local.home, "workspace/users/me"), { recursive: true });
  writeFileSync(join(local.home, "workspace/users/me/there.txt"), "read without the record");
  await begin(page, "kept in view");
  await expect(log(page).getByText(/echo: kept in view/)).toBeVisible();
  await idle(page);
  const dir = join(local.home, "effects");
  const away = fresh("effects-away");
  const files = readdirSync(dir);
  for (const f of files) renameSync(join(dir, f), join(away, f));
  process.kill(parts(local.pid).tools!, "SIGKILL");
  const trouble = page.getByRole("alert").filter({ hasText: "The tools cannot be used" });
  await expect(trouble).toBeVisible({ timeout: 40_000 });
  await expect(log(page).getByText(/echo: kept in view/)).toBeVisible();
  await shot(page, "29-record-lost");
  await page.reload();
  await expect(trouble).toBeVisible({ timeout: 30_000 });
  await expect(log(page).getByText(/echo: kept in view/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /sleep 600/ })).toBeVisible({ timeout: 30_000 });
  await pane(page, "Files");
  await page.getByRole("link", { name: "there.txt" }).click();
  await expect(page.getByText("read without the record")).toBeVisible();
  // a write waits for the record
  await pane(page, "Files");
  await page.getByLabel("Files to upload").setInputFiles({ name: "waits.txt", mimeType: "text/plain", buffer: Buffer.from("it waited") });
  await expect(page.getByRole("list", { name: "Uploads" })).toContainText("Uploading");
  await page.waitForTimeout(3_000);
  expect(existsSync(join(local.home, "workspace/users/me/waits.txt"))).toBe(false);
  await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: "kept in view" }).click();
  await say(page, "run echo waited");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  for (const f of files) renameSync(join(away, f), join(dir, f));
  process.kill(parts(local.pid).tools!, "SIGKILL");
  await expect(trouble).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => existsSync(join(local.home, "workspace/users/me/waits.txt")), { timeout: 40_000 }).toBe(true);
  await page.getByRole("button", { name: "Allow once" }).click({ timeout: 60_000 });
  await expect(log(page).getByRole("button", { name: /echo waited/ })).toBeVisible();
  await idle(page);
  await expect(box(page)).toBeVisible();
});
