import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, begin, box, enter, expect, host, idle, log, say, test } from "./lib";

test("signs in from the link, talks, and finds the conversation again after a reload", async ({ page }) => {
  await enter(page);
  expect(page.url()).not.toContain("token");
  await begin(page, "hello there");
  await expect(log(page).getByText("echo: hello there (turn 1)")).toBeVisible();
  await say(page, "and again");
  await expect(log(page).getByText("echo: and again (turn 2)")).toBeVisible();
  await idle(page);
  await page.reload();
  await expect(log(page).getByText("echo: and again (turn 2)")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: "hello there" }).first()).toBeVisible();
  await say(page, "third");
  await expect(log(page).getByText("echo: third (turn 3)")).toBeVisible();
});

test("streams an answer, marked as not saved until it is", async ({ page }) => {
  await enter(page);
  await begin(page, "slow answer");
  await expect(page.getByText("Being written, not saved yet")).toBeVisible();
  const first = (await page.locator(".unsaved .md").innerText()).length;
  await expect.poll(async () => (await page.locator(".unsaved .md").innerText({ timeout: 500 }).catch(() => "x".repeat(9999))).length).toBeGreaterThan(first);
  await idle(page);
  await expect(page.getByText("Being written, not saved yet")).toHaveCount(0);
  await expect(log(page).getByText(/^The answer comes word by word/)).toHaveCount(1);
});

test("brings a very long answer whole", async ({ page }) => {
  await enter(page);
  await begin(page, "long");
  await idle(page);
  await expect(log(page).getByText("This is its end.")).toBeVisible();
  await expect(log(page).getByText(/This answer was cut/)).toHaveCount(0);
});

test("renders Markdown without what it must not do", async ({ page }) => {
  await enter(page);
  await begin(page, "markdown");
  await expect(log(page).getByRole("heading", { name: "What I found" })).toBeVisible();
  await expect(log(page).getByRole("cell", { name: "superseded" })).toBeVisible();
  await expect(log(page).locator("img")).toHaveCount(0);
  await expect(log(page).locator("a[href^=javascript]")).toHaveCount(0);
  await expect(log(page).getByRole("link", { name: "the guide" })).toHaveAttribute("target", "_blank");
});

test("shows what tools did, compactly, and more when asked", async ({ page }) => {
  await enter(page);
  await begin(page, "run echo out; echo err >&2; exit 3");
  await page.getByRole("button", { name: "Allow once" }).click();
  const row = log(page).getByRole("button", { name: /Ran echo out/ });
  await expect(row).toContainText("exit 3");
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.click();
  await expect(log(page).locator("pre", { hasText: "out" })).toBeVisible();
  await expect(log(page).locator("pre", { hasText: "err" })).toBeVisible();
});

test("shows a subagent's task and answer", async ({ page }) => {
  mkdirSync(join(host().home, "workspace/users/me/.entelia"), { recursive: true });
  writeFileSync(join(host().home, "workspace/users/me/.entelia/for-the-subagent.txt"), "only the subagent read this");
  await enter(page);
  await begin(page, "delegate /users/me/.entelia/for-the-subagent.txt");
  const row = log(page).getByRole("button", { name: /Subagent/ });
  await expect(row).toBeVisible();
  await expect(log(page).getByText(/^result:.*only the subagent read this/)).toBeVisible();
  await row.click();
  await expect(log(page).getByText(/read only/)).toBeVisible();
});

test("takes a follow-up during work, and stops", async ({ page }) => {
  await enter(page);
  await begin(page, "slow one");
  await say(page, "a follow-up");
  await expect(log(page).getByText("Waiting for the agent")).toBeVisible();
  await expect(log(page).getByText("echo: a follow-up (turn 2)")).toBeVisible({ timeout: 20_000 });
  await idle(page);
  await say(page, "slow two");
  await expect(page.getByText("Being written, not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(log(page).getByText("Stopped.", { exact: true })).toBeVisible();
  await idle(page);
  await say(page, "still here");
  await expect(log(page).getByText(/echo: still here/)).toBeVisible();
});

test("ends a conversation after asking in the page", async ({ page }) => {
  await enter(page);
  await begin(page, "to be ended");
  await expect(log(page).getByText(/echo: to be ended/)).toBeVisible();
  await idle(page);
  await page.getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: "End this conversation" }).click();
  await page.getByRole("button", { name: "End conversation" }).click();
  await expect(page.getByText(/This conversation has ended/)).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await expect(log(page).getByText(/echo: to be ended/)).toBeVisible();
});

test("looks for new tools and skills", async ({ page }) => {
  await enter(page);
  await begin(page, "hi");
  await idle(page);
  await page.getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: /Look for new tools/ }).click();
  await expect(page.getByText(/The agent now has \d+ tools and \d+ skill/)).toBeVisible();
});

test("works with the keyboard alone", async ({ page }) => {
  await enter(page);
  await page.getByRole("button", { name: "New", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("line one");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("line two");
  await page.keyboard.press("Enter");
  await expect(log(page).getByText(/echo: line one\s+line two/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send" })).not.toBeFocused(); // nothing to send
});

test("a session open in too many places: this tab goes on, a new one says so and lets the person close some", async ({ page, browser }) => {
  await enter(page);
  const id = (await api("GET", "/v1/sessions")).sessions.find((s: { ready: boolean }) => s.ready).session;
  let full = false;
  for (let i = 0; !full && i < 400; i++) {
    const v = await api("GET", `/v1/sessions/${id}/lanes`);
    const r = await api("PUT", `/v1/sessions/${id}/lanes/${randomBytes(16).toString("hex")}`, { kind: "work", at: v.next_seq, generation: v.generation });
    full = r.error === "lanes";
    await page.waitForTimeout(100); // a reserve is in the record a moment later
  }
  expect(full).toBe(true);
  await begin(page, "still room here"); // in the place this tab has for files
  await expect(log(page).getByText(/echo: still room here/)).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await other.goto(`${host().url}/#token=${host().token}`);
  await expect(other.getByRole("alert").first()).toContainText("as many tabs and devices as it takes");
  await other.getByRole("button", { name: "Open Settings" }).click();
  await other.getByRole("list", { name: "Other devices and tabs" }).getByRole("button", { name: "Close" }).first().click();
  await expect(other.getByText(/as many tabs and devices/)).toHaveCount(0, { timeout: 30_000 });
  await other.getByRole("button", { name: "New", exact: true }).click();
  await begin(other, "one more");
  await expect(log(other).getByText(/echo: one more/)).toBeVisible();
  await other.context().close();
});
