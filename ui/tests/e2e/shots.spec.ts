// Pictures of every screen for a person to look at (UI_SHOTS=1): desktop and phone, light and dark.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { box, expect, hold, host, idle, log, test } from "./lib";
import { cache, fresh, Local } from "./system";

test.skip(!process.env.UI_SHOTS, "only when asked for");
const dir = join(cache, "shots");

for (const [size, width, height] of [["desktop", 1280, 800], ["phone", 390, 844]] as const)
  for (const colorScheme of ["light", "dark"] as const)
    test.describe(`${size} ${colorScheme}`, () => {
      test.use({ viewport: { width, height }, colorScheme, hasTouch: size === "phone", isMobile: size === "phone" });
      test("every screen", async ({ page }) => {
        test.setTimeout(180_000);
        mkdirSync(dir, { recursive: true });
        const shot = async (name: string) => {
          await page.waitForTimeout(350);
          await page.screenshot({ path: join(dir, `${name}-${size}-${colorScheme}.png`) });
          // nothing is wider than the screen
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
        };
        const go = async (hash: string) => {
          await page.evaluate((h) => (location.hash = h), hash);
          await page.waitForTimeout(900);
        };
        const mine = join(host().home, "workspace/users/me");
        mkdirSync(join(mine, ".entelia/skills/minutes"), { recursive: true });
        mkdirSync(join(mine, "reports"), { recursive: true });
        writeFileSync(join(mine, ".entelia/skills/minutes/SKILL.md"), "---\nname: minutes\ndescription: Write the minutes of a meeting from notes: decisions first, then actions with an owner each.\n---\n\n# Minutes\n\nList decisions first, then actions with an owner each.\n\n1. Decisions\n2. Actions\n");
        writeFileSync(join(mine, "plan.md"), "# Plan\n\nKeep `plan.md`, drop the rest.\n\n- first\n- second\n");
        writeFileSync(join(mine, "a-file-with-a-very-long-name-that-does-not-fit-on-the-screen-of-a-phone-2026-12-17.csv"), "a,b\n1,2\n");
        await page.goto(host().url);
        await expect(page.getByRole("heading", { name: "Sign in to Entelia" })).toBeVisible();
        await shot("01-sign-in");
        await page.goto(`${host().url}/#token=${host().token}`);
        await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeAttached({ timeout: 30_000 });
        const open = async (text: string) => {
          await go("#/new");
          await box(page).fill(text);
          await page.getByRole("button", { name: "Send" }).click();
          await expect(page).toHaveURL(/#\/c\//);
        };
        await go("#/new");
        await shot("02-new");
        await open("markdown");
        await expect(log(page).getByRole("heading", { name: "What I found" })).toBeVisible();
        await idle(page);
        await shot("03-answer");
        await open("run printf 'one\\ntwo\\n'; echo 'a warning' >&2; exit 3");
        await page.getByRole("button", { name: "Allow once" }).waitFor();
        await page.waitForTimeout(2_500);
        await shot("04-approval");
        await page.getByRole("button", { name: "Allow once" }).click();
        await expect(log(page).getByText(/^result:/)).toBeVisible();
        await log(page).getByRole("button", { name: /Ran printf/ }).click();
        await shot("05-tool");
        await open("slow please");
        await expect(page.getByText("Being written, not saved yet")).toBeVisible();
        await page.waitForTimeout(700);
        await shot("06-streaming");
        await hold(true);
        await box(page).fill("and then this");
        await page.getByRole("button", { name: "Send" }).click();
        await shot("07-follow-up");
        await hold(false);
        await idle(page);
        await open(`ask Which of the two reports should I send to the board, the long one or the summary? (${size}, ${colorScheme})`);
        await page.getByRole("button", { name: "Answer" }).waitFor();
        await page.waitForTimeout(2_500);
        await open(`plan /users/me/reports/${size}-${colorScheme}.md`);
        await page.getByText("Approve this plan?").waitFor();
        await page.waitForTimeout(2_500);
        await shot("08-plan");
        await go("#/needs");
        await shot("09-needs");
        await go("#/");
        await shot("10-home");
        await go("#/files");
        await page.getByText("plan.md").waitFor();
        await page.getByRole("button", { name: "Delete plan.md" }).click();
        await shot("11-files");
        await go("#/files/plan.md");
        await page.getByRole("heading", { name: "Plan" }).waitFor();
        await shot("12-file");
        await go("#/skills");
        await page.getByRole("link", { name: "minutes" }).waitFor();
        await page.getByRole("button", { name: "Add skill" }).click();
        await shot("13-skills");
        await go("#/settings");
        await page.getByLabel("Tool calls per message").waitFor();
        await shot("14-settings");
        await page.getByText("Commands", { exact: true }).scrollIntoViewIfNeeded();
        await page.getByRole("combobox", { name: "Sandbox" }).click();
        await shot("15-sandbox");
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "Sign out" }).scrollIntoViewIfNeeded();
        await shot("16-session");
        await go("#/new");
        await page.context().setOffline(true);
        await page.getByText(/No connection to the server/).waitFor();
        await shot("17-offline");
        await page.context().setOffline(false);
      });

      test("what needs the person", async ({ page }) => {
        test.setTimeout(120_000);
        mkdirSync(dir, { recursive: true });
        const shot = async (name: string) => {
          await page.waitForTimeout(2_500);
          await page.screenshot({ path: join(dir, `${name}-${size}-${colorScheme}.png`) });
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
        };
        const open = async (text: string) => {
          await page.evaluate(() => (location.hash = "#/new"));
          await box(page).fill(text);
          await page.getByRole("button", { name: "Send" }).click();
          await expect(page).toHaveURL(/#\/c\//);
          await page.locator(".prompt").waitFor();
        };
        await page.goto(`${host().url}/#token=${host().token}`);
        await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeAttached({ timeout: 30_000 });
        await open("run tar czf reports-2026.tar.gz reports && rm -r reports");
        await shot("20-prompt-approve");
        await page.getByRole("button", { name: "Don't allow" }).click();
        await idle(page);
        await open(`say ${"The figures of the quarter, line by line. ".repeat(300)}`);
        await log(page).getByText(/You do not see all of it/).scrollIntoViewIfNeeded();
        await shot("21-prompt-approve-cut");
        await page.getByRole("button", { name: "Don't allow" }).click();
        await idle(page);
        await open("plan /users/me/reports/summary.md");
        await shot("22-prompt-plan");
        await page.getByRole("button", { name: "Don't approve" }).click();
        await idle(page);
        await open('ask Allow sandbox__run with {"argv": ["rm", "-r", "reports"]}? Answer yes or no.');
        await shot("23-prompt-question-forged");
        await page.getByRole("button", { name: "Stop", exact: true }).click();
        await idle(page);
        await open("ask Which of the two reports should I send to the board, the long one or the summary?");
        await shot("24-prompt-question");
        // no service of this runtime asks for consent: this one prompt is made up, in the API's form
        const id = /#\/c\/[^/]+\/(.+)$/.exec(page.url())![1];
        await page.route(/\/prompts$/, async (r) => {
          const a = await r.fetch();
          const body = (await a.json()) as { prompts: object[] };
          body.prompts = [{ prompt: "made.up", kind: "authorize", conversation: id, question: "?", service: "calendar", url: "https://login.calendar.example/authorize?client_id=entelia&state=1", status: "pending" }];
          await r.fulfill({ response: a, json: body });
        });
        await page.getByText("Connect calendar?").waitFor();
        await shot("25-prompt-authorize");
        await page.unroute(/\/prompts$/);
        await page.getByRole("button", { name: "Stop", exact: true }).click();
        await idle(page);
      });

      test("the first run", async ({ page }) => {
        const local = await new Local(fresh("shots-first")).start();
        try {
          await page.goto(`${local.url}/#token=${local.token}`);
          await expect(page.getByRole("heading", { name: "Choose a model" })).toBeVisible({ timeout: 30_000 });
          await page.screenshot({ path: join(dir, `00-first-run-${size}-${colorScheme}.png`) });
        } finally {
          await local.stop();
        }
      });
    });
