// What goes wrong in a real system. Last, as it ends with a restore.
import { begin, box, control, enter, expect, idle, log, say, test } from "./lib";

test("a lost connection is said, and the work is found again", async ({ page }) => {
  await enter(page);
  await begin(page, "before it is cut");
  await expect(log(page).getByText(/echo: before it is cut/)).toBeVisible();
  await idle(page);
  await control("hold", { what: "model", on: true });
  await say(page, "answered while away");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  await control("connection", { up: false });
  await expect(page.getByText(/No connection to the server/)).toBeVisible({ timeout: 20_000 });
  await control("hold", { what: "model", on: false });
  await control("connection", { up: true });
  await expect(page.getByText(/No connection to the server/)).toHaveCount(0, { timeout: 20_000 });
  await expect(log(page).getByText(/echo: answered while away/)).toHaveCount(1, { timeout: 30_000 });
});

test("a message sent into a lost connection waits for the person", async ({ page }) => {
  await enter(page);
  await begin(page, "first");
  await idle(page);
  await control("connection", { up: false });
  await say(page, "into the void");
  await expect(log(page).getByText(/No confirmation yet/)).toBeVisible();
  await control("connection", { up: true });
  await expect(log(page).getByText("It did not arrive.")).toBeVisible({ timeout: 45_000 });
  await log(page).getByRole("button", { name: "Send again" }).click();
  await expect(log(page).getByText("echo: into the void (turn 2)")).toBeVisible();
});

test("an engine restart is waited out", async ({ page }) => {
  await enter(page);
  await begin(page, "before the restart");
  await idle(page);
  await control("engine", { up: false });
  await expect(page.getByText(/The system is restarting|No connection/)).toBeVisible({ timeout: 30_000 });
  await control("engine", { up: true });
  await expect(page.getByText(/The system is restarting|No connection/)).toHaveCount(0, { timeout: 40_000 });
  await say(page, "after the restart");
  await expect(log(page).getByText("echo: after the restart (turn 2)")).toBeVisible({ timeout: 40_000 });
});

test("a command whose Worker died may or may not have happened", async ({ page }) => {
  test.setTimeout(120_000);
  await enter(page);
  await control("hold", { what: "sandbox", on: true });
  await begin(page, "sh echo deployed");
  await expect(log(page).getByRole("button", { name: /Running echo deployed/ })).toBeVisible();
  await page.waitForTimeout(2_000);
  await control("kill", { pool: "sandbox" });
  await control("hold", { what: "sandbox", on: false });
  await control("start", { pool: "sandbox" });
  await expect(log(page).getByRole("button", { name: /Run echo deployed/ })).toContainText("may or may not have happened", { timeout: 80_000 });
});

test("after a restore an unfinished message is unknown, and the person decides", async ({ page }) => {
  await enter(page);
  await begin(page, "before the snapshot");
  await idle(page);
  await page.waitForTimeout(3_000);
  const { journal_length } = await control<{ journal_length: number }>("journal");
  await control("hold", { what: "model", on: true });
  await say(page, "pay the invoice");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  await control("restore", { prefix: journal_length });
  await control("hold", { what: "model", on: false });
  await expect(log(page).getByText(/Unknown: the system was restored/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/The system was restored to an earlier state/)).toBeVisible();
  await expect(log(page).getByText(/echo: pay the invoice/)).toHaveCount(0);
  await log(page).getByRole("button", { name: "Send again anyway" }).click();
  await expect(log(page).getByText(/echo: pay the invoice/)).toBeVisible({ timeout: 40_000 });
  await expect(box(page)).toBeVisible();
});
