// An installation of its own, from the first start.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { begin, box, expect, log, pane, settled, test } from "./lib";
import { Model } from "./model";
import { echo, fresh, Local, python } from "./system";

let model: Model;
let local: Local;
test.beforeAll(async () => {
  model = await Model.start();
  local = await new Local(fresh("first")).start();
});
test.afterAll(async () => {
  await local.stop();
  model.stop();
});

test("the first run: a token, the model, progress, the first answer; then the settings", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(`${local.url}/#token=nonsense`);
  await expect(page.getByRole("alert")).toContainText("not accepted");
  await page.getByLabel("Access token").fill(local.token);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Choose a model" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Model").fill("scripted");
  await page.getByRole("button", { name: "Save and start" }).click();
  await expect(page.getByText("Enter the address, beginning with http:// or https://.")).toBeVisible();

  // a wrong address is accepted, and the conversation says why it waits
  await page.getByLabel("Address").fill("http://127.0.0.1:9/v1");
  await page.getByLabel("Key").fill("sk-very-secret");
  await page.getByRole("button", { name: "Save and start" }).click();
  await settled(page);
  await begin(page, "are you there");
  await expect(log(page).getByRole("alert")).toContainText("The model does not answer", { timeout: 40_000 });
  await log(page).getByRole("link", { name: "Check the model in Settings" }).click();
  await expect(page.getByText(/The model did not answer the last time/)).toBeVisible();
  await expect(page.getByText("A key is set. Leave this empty to keep it.")).toBeVisible();
  await expect(page.getByLabel("Key", { exact: true })).toHaveValue("");
  await page.getByLabel("Address").fill(model.url);
  await expect(page.getByText(/The key that is set was for another address/)).toBeVisible();
  await page.getByRole("button", { name: "Save model" }).click();
  await expect(page.getByText("Model saved. The agent uses it now.")).toBeVisible({ timeout: 40_000 });
  await page.goBack();
  await expect(log(page).getByText(/echo: are you there/)).toBeVisible({ timeout: 60_000 });
  await expect(log(page).getByText(/The model does not answer/)).toHaveCount(0);

  // tool servers, one that works and one that does not
  await pane(page, "Settings");
  for (const [name, command] of [["echo", `${python} ${echo}`], ["broken", "/no/such/server"]] as const) {
    await page.getByRole("button", { name: "Add server" }).click();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Command").fill(command);
    await page.getByLabel("Environment").fill(`CALLS=${join(local.home, "calls")}`);
    if (name === "echo") await page.getByLabel("Server key").fill("key-of-echo");
    await page.getByRole("button", { name: "Save server" }).click();
    await expect(page.getByRole("list", { name: "Tool servers" }).getByText(name, { exact: true })).toBeVisible();
    await expect(page.getByText("Tool servers saved. The agent uses it now.")).toBeVisible({ timeout: 40_000 });
  }
  await begin(page, "say with a key");
  await page.getByRole("button", { name: "Allow once" }).click();
  await expect(log(page).getByText(/said with a key with its key/)).toBeVisible();
  await pane(page, "Settings");
  const servers = page.getByRole("list", { name: "Tool servers" });
  await expect(servers.getByText("2 tools")).toBeVisible();
  await expect(servers.getByText(/It did not answer/)).toBeVisible();
  await servers.getByRole("button", { name: "Remove" }).first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await expect(servers.getByText("broken")).toHaveCount(0);
  await expect(servers.getByText("echo", { exact: true })).toBeVisible();

  // commands without isolation are called that
  await page.getByRole("combobox", { name: "Sandbox" }).click();
  await page.getByRole("option", { name: "Not isolated" }).click();
  await expect(page.getByText(/Nothing holds the agent's commands back/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Run commands without isolation" })).toBeVisible();
  expect(readFileSync(join(local.home, "settings.json"), "utf8")).not.toContain("process");
  expect(await page.content()).not.toContain("key-of-echo");
  await pane(page, "Settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Entelia" })).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});
