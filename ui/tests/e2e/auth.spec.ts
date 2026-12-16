import { begin, box, control, expect, host, log, say, test } from "./lib";

test("OpenID Connect: signs in, keeps no token in the browser's storage, renews, and signs out", async ({ page }) => {
  await control("issuer", { person: "alice", ttl: 40, refresh: true, log: [] });
  await page.goto(host().oidc);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  expect(page.url()).not.toMatch(/code=|state=/);
  expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain("eyJ");
  await begin(page, "with an account");
  await expect(log(page).getByText(/echo: with an account/)).toBeVisible();
  await page.waitForTimeout(16_000); // past the time of the first token's renewal
  await say(page, "still signed in");
  await expect(log(page).getByText(/echo: still signed in/)).toBeVisible();
  const { log: seen } = await control<{ log: string[] }>("issuer", {});
  expect(seen.filter((x) => x === "auth")).toHaveLength(1);
  expect(seen.length).toBeGreaterThan(2);
  await page.reload(); // the tokens went with the page; the issuer still knows the person
  await expect(log(page).getByText(/echo: still signed in/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Entelia" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Entelia" })).toBeVisible();
});

test("OpenID Connect without refresh: what was typed outlives the new sign-in", async ({ page }) => {
  await control("issuer", { person: "alice", ttl: 8, refresh: false });
  await page.goto(host().oidc);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  await box(page).fill("a half-written thought");
  await expect(page.getByText("Your sign-in has ended. What you typed stays here.")).toBeVisible({ timeout: 30_000 });
  await control("issuer", { ttl: 600, refresh: true });
  await page.getByRole("button", { name: "Sign in again" }).click();
  await expect(page.getByText("Your sign-in has ended")).toHaveCount(0);
  await expect(box(page)).toHaveValue("a half-written thought", { timeout: 30_000 });
});

test("OpenID Connect: a refusal is said", async ({ page }) => {
  await control("issuer", { person: null });
  await page.goto(host().oidc);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("refused or cancelled");
  await control("issuer", { person: "alice" });
});

test("a wrong token is refused, and the next one taken", async ({ page }) => {
  await page.goto(`${host().server}/#token=nonsense`);
  await expect(page.getByRole("alert")).toContainText("not accepted");
  await page.getByLabel("Access token").fill("tok-alice");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(box(page)).toBeVisible();
});

test("the local first run: settings, progress, ready; then the settings again", async ({ page }) => {
  await control("local", { state: { state: "settings" }, settings: {} });
  await page.goto(`${host().local}/#token=tok-alice`);
  await expect(page.getByRole("heading", { name: "Choose a model" })).toBeVisible();
  await page.getByLabel("Address").fill("http://127.0.0.1:11434/v1");
  await page.getByLabel("Model").fill("refuse-me");
  await page.getByLabel("Key").fill("sk-very-secret");
  await page.getByRole("button", { name: "Save and start" }).click();
  await expect(page.getByRole("alert")).toContainText("does not serve this model");
  await page.getByLabel("Model").fill("gpt-oss:20b");
  await page.getByRole("button", { name: "Save and start" }).click();
  await expect(page.getByRole("heading", { name: "Starting Entelia" })).toBeVisible();
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByText("A key is set. Leave this empty to keep it.")).toBeVisible();
  await expect(page.getByLabel("Key")).toHaveValue("");
  await page.getByRole("button", { name: "Add server" }).click();
  await page.getByLabel("Name", { exact: true }).fill("notes");
  await page.getByLabel("Command").fill('/usr/bin/notes-mcp "my notes"');
  await page.getByLabel("Environment").fill("LEVEL=2");
  await page.getByRole("button", { name: "Save server" }).click();
  await expect(page.getByText("The agent restarts with the new settings.")).toBeVisible();
  await expect(page.getByText("Tool servers saved. The agent uses it now.")).toBeVisible();
  await expect(page.getByText('/usr/bin/notes-mcp "my notes"')).toBeVisible();
  await expect(page.getByText("A key is set. Leave this empty to keep it.")).toBeVisible();
});

test("the local start that failed says why", async ({ page }) => {
  await control("local", { state: { state: "error", error: "Port 8080 is in use." } });
  await page.goto(`${host().local}/#token=tok-alice`);
  await expect(page.getByRole("alert")).toContainText("Port 8080 is in use.");
  await control("local", { state: { state: "ready" } });
  await page.getByRole("button", { name: "Look again" }).click();
  await expect(box(page)).toBeVisible();
});
