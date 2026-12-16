// What goes wrong in a real system. It has an installation of its own, as it ends with a restore.
import { begin, box, expect, idle, log, say, settled, test } from "./lib";
import { Model } from "./model";
import { admin, fresh, Local, parts } from "./system";

let model: Model;
let local: Local;
test.beforeAll(async () => {
  model = await Model.start();
  local = await new Local(fresh("trouble")).start();
  await local.state("settings");
  await local.set({ model: { driver: "openai-compatible", model: "scripted", endpoint: model.url }, sandbox: "bwrap" });
});
test.afterAll(async () => {
  await local.stop();
  model.stop();
});
test.beforeEach(async ({ page }) => {
  await page.goto(`${local.url}/#token=${local.token}`);
  await settled(page);
});
const hold = (on: boolean) => fetch(new URL(on ? "/hold" : "/go", model.url), { method: "POST" });
const lost = /No connection to the server|The system is restarting/;

test("a lost connection is said, and the work is found again", async ({ page, context }) => {
  await begin(page, "before it is cut");
  await expect(log(page).getByText(/echo: before it is cut/)).toBeVisible();
  await idle(page);
  await hold(true);
  await say(page, "answered while away");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  await context.setOffline(true);
  await expect(page.getByText(lost)).toBeVisible({ timeout: 20_000 });
  await hold(false);
  await page.waitForTimeout(1_500);
  await context.setOffline(false);
  await expect(page.getByText(lost)).toHaveCount(0, { timeout: 20_000 });
  await expect(log(page).getByText(/echo: answered while away/)).toHaveCount(1, { timeout: 30_000 });
});

test("a message whose confirmation did not come waits for the person, and is sent once", async ({ page }) => {
  await begin(page, "first");
  await idle(page);
  await page.route("**/requests", (r) => (r.request().postData()?.includes('"message"') ? r.abort() : r.fallback()));
  await say(page, "into the void");
  await expect(log(page).getByText(/No confirmation yet/)).toBeVisible();
  await expect(log(page).getByText("It did not arrive.")).toBeVisible({ timeout: 45_000 });
  await page.unroute("**/requests");
  await log(page).getByRole("button", { name: "Send again" }).click();
  await expect(log(page).getByText("echo: into the void (turn 2)")).toBeVisible();

  // the request arrives and only its answer is lost: it is found, not sent again
  await page.route("**/requests", async (r) => {
    if (!r.request().postData()?.includes('"message"')) return r.fallback();
    await r.fetch();
    await r.abort();
  });
  await say(page, "taken all the same");
  await expect(log(page).getByText("echo: taken all the same (turn 3)")).toHaveCount(1);
});

test("killed parts come back, and the work goes on", async ({ page }) => {
  await begin(page, "before the kill");
  await idle(page);
  await hold(true);
  await say(page, "during the kill");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  const was = parts(local.pid);
  expect(Object.keys(was).sort()).toEqual(["agents", "control", "engine", "tools"]);
  for (const pid of Object.values(was)) process.kill(pid, "SIGKILL");
  await hold(false);
  await expect(log(page).getByText("echo: during the kill (turn 2)")).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByText(lost)).toHaveCount(0, { timeout: 40_000 });
  await say(page, "after the kill");
  await expect(log(page).getByText("echo: after the kill (turn 3)")).toBeVisible({ timeout: 40_000 });
});

test("after a restore an unfinished message is unknown, and the person decides", async ({ page }) => {
  await begin(page, "before the snapshot");
  await idle(page);
  await page.waitForTimeout(3_000);
  const auth = { headers: { Authorization: `Bearer ${local.token}` } };
  const { sessions } = (await (await fetch(`${local.url}/v1/sessions`, auth)).json()) as { sessions: { session: string }[] };
  const { journal_length } = (await (await fetch(`${local.url}/v1/sessions/${sessions[0]!.session}/lanes`, auth)).json()) as { journal_length: number };
  await hold(true);
  await say(page, "pay the invoice");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  await admin(local.home, "POST", "restore", { prefix: journal_length });
  await hold(false);
  await expect(log(page).getByText(/Unknown: the system was restored/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/The system was restored to an earlier state/)).toBeVisible();
  await page.waitForTimeout(3_000);
  await expect(log(page).getByText(/echo: pay the invoice/)).toHaveCount(0);
  await log(page).getByRole("button", { name: "Send again anyway" }).click();
  await expect(log(page).getByText(/echo: pay the invoice/)).toBeVisible({ timeout: 40_000 });
  await expect(box(page)).toBeVisible();
});
