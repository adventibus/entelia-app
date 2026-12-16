import { begin, control, enter, expect, idle, log, test } from "./lib";

test("asks before a write, and does as it is told", async ({ page }) => {
  await enter(page);
  const path = `/users/alice/approved-${Date.now()}.txt`;
  await begin(page, `write ${path}`);
  await expect(log(page).getByText("Write this file?")).toBeVisible();
  await expect(log(page).getByRole("button", { name: /Writing/ })).toContainText("waits for you");
  expect(await control("reads", { path })).toEqual({ text: null });
  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(log(page).getByText("Written.")).toBeVisible();
  expect(await control("reads", { path })).toEqual({ text: "written by the agent\n" });

  const no = `/users/alice/refused-${Date.now()}.txt`;
  await begin(page, `write ${no}`);
  await page.getByRole("button", { name: "Don't allow" }).click();
  await expect(log(page).getByRole("button", { name: /Write / })).toContainText("not allowed by you");
  expect(await control("reads", { path: no })).toEqual({ text: null });
});

test("answers a question from Needs you", async ({ page }) => {
  await enter(page);
  await begin(page, "ask Which colour do you want?");
  await expect(page).toHaveTitle("(1) Entelia");
  await page.getByRole("link", { name: /Needs you/ }).click();
  await page.getByRole("textbox", { name: "Your answer" }).fill("the green one");
  await page.getByRole("button", { name: "Answer" }).click();
  await expect(page.getByText("You answered: “the green one”")).toBeVisible();
  await expect(page).toHaveTitle("Entelia");
  await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /ask Which colour/ }).first().click();
  await expect(log(page).getByText("You said: the green one")).toBeVisible();
});

test("sends a plan back with what to change", async ({ page }) => {
  await enter(page);
  await begin(page, "plan /users/alice/p.txt");
  await expect(log(page).getByText("Approve this plan?")).toBeVisible();
  await expect(log(page).getByText("save the result in /users/alice/p.txt")).toBeVisible();
  await page.getByLabel("Or say what to change").fill("another place");
  await page.getByRole("button", { name: "Ask for changes" }).click();
  await expect(log(page).getByText(/^The plan:.*another place/)).toBeVisible();
});

test("a question is withdrawn when its work is stopped", async ({ page }) => {
  await enter(page);
  await begin(page, "ask Is this still needed?");
  await expect(log(page).getByRole("button", { name: "Answer" })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(log(page).getByText("Stopped.", { exact: true })).toBeVisible();
  await idle(page);
});

test("opens an authorization outside, and the tool works after it", async ({ page, context }) => {
  await enter(page);
  await begin(page, "mcp over there");
  const link = log(page).getByRole("link", { name: /^Open / });
  await expect(link).toBeVisible();
  const [outside] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await outside.waitForLoadState();
  await outside.close();
  await page.getByRole("button", { name: "I gave access" }).click();
  await expect(log(page).getByRole("button", { name: /Used/ })).toBeVisible();
  await idle(page);
  await expect(log(page).getByText(/over there/).last()).toBeVisible();
});

test("a second tab asks before it takes the place for answers", async ({ page, context }) => {
  await enter(page);
  await begin(page, "ask First?");
  await page.getByRole("textbox", { name: "Your answer" }).fill("one");
  await page.getByRole("button", { name: "Answer" }).click();
  await expect(log(page).getByText("You said: one")).toBeVisible();
  const second = await context.newPage();
  await enter(second);
  await begin(second, "ask Second?");
  await second.getByRole("textbox", { name: "Your answer" }).fill("two");
  await second.getByRole("button", { name: "Answer" }).click();
  await second.getByRole("button", { name: "Use it here" }).click();
  await expect(log(second).getByText("You said: two")).toBeVisible();
});
