// The installed app's own window, driven as a person does: node window.mjs <debug URL> <step> <folder for pictures> [endpoint]
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium, expect } = createRequire(fileURLToPath(new URL("../../ui/package.json", import.meta.url)))("@playwright/test");
const [, , debug, step, pictures, endpoint] = process.argv;
const browser = await chromium.connectOverCDP(debug);
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith("http://127.0.0.1"));
const picture = (name) => page.screenshot({ path: `${pictures}/window-${name}.png` });
const log = page.getByRole("log");
const say = async (text) => {
  await page.getByRole("textbox", { name: /message|follow-up/i }).fill(text);
  await page.keyboard.press("Enter");
};
page.setDefaultTimeout(30_000);

try {
  if (step === "first") {
    await expect(page.getByLabel("Address")).toBeVisible({ timeout: 60_000 });
    await picture("settings");
    expect(page.url()).not.toContain("token="); // it does not stay where it can be copied from
    await page.getByLabel("Address").fill(endpoint);
    await page.getByRole("textbox", { name: "Model" }).fill("m");
    await page.getByLabel("Key", { exact: true }).fill("key-of-model");
    await page.getByRole("button", { name: /^(Save|Use|Connect|Start|Continue)/ }).first().click();
    await say("hello");
    await expect(log).toContainText("you said: hello", { timeout: 60_000 });
    await say('call sandbox__run {"argv": ["sh", "-c", "echo ran > window.txt; cat window.txt"]}');
    await expect(page.getByRole("button", { name: "Allow once" })).toBeVisible();
    await picture("approval");
    await page.getByRole("button", { name: "Allow once" }).click();
    await expect(page.getByRole("button", { name: "Allow once" })).toBeHidden();
    await expect(log).toContainText(/result: .*ran/, { timeout: 60_000 }); // isolated commands work without a setting
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeHidden();
    await picture("answer");
    await page.getByRole("link", { name: "Files", exact: true }).click();
    await expect(page.getByRole("link", { name: "window.txt" })).toBeVisible();
    await picture("files");
  } else {
    await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: "hello" }).first().click({ timeout: 60_000 });
    await expect(log).toContainText("you said: hello");
    await say("still there?");
    await expect(log).toContainText("you said: still there?", { timeout: 60_000 });
    await picture("restarted");
  }
} catch (e) {
  await picture("failed");
  console.error(page.url(), String(e).slice(0, 2500), (await page.locator("body").innerText()).slice(0, 1500));
  process.exitCode = 1;
} finally {
  await browser.close(); // only the connection: the app runs on
}
