// The server deployment's own parts (entelia_runtime keys, engine, web, serve-worker) with a real
// identity provider: Keycloak, with the realm of tests/server. Needs Docker; skipped without it.
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { begin, box, expect, list, log, pane, say, settled, test } from "./lib";
import { Model } from "./model";
import { bundle, definition, env, fresh, python, serverBin, until } from "./system";

const KEYCLOAK = "quay.io/keycloak/keycloak:26.4";
const [IDP, WEB, ENGINE] = [20_731, 20_732, 20_733];
const idp = `http://127.0.0.1:${IDP}`;
const app = `http://127.0.0.1:${WEB}`;
const name = `entelia-ui-test-idp-${process.pid}`;
const here = spawnSync("docker", ["image", "inspect", KEYCLOAK], { stdio: "ignore" }).status === 0;
const running: ChildProcess[] = [];
let model: Model;

test.skip(!here, `needs the image ${KEYCLOAK}`);
test.describe.configure({ timeout: 120_000 });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  model = await Model.start();
  const dir = fresh("server");
  const realm = JSON.parse(readFileSync(new URL("../../../tests/server/realm.json", import.meta.url), "utf8")) as object;
  // tokens that end while a test looks on: renewed half a minute before, so every ten seconds
  writeFileSync(join(dir, "realm.json"), JSON.stringify({ ...realm, accessTokenLifespan: 40 }));
  execFileSync("docker", ["run", "-d", "--rm", "--name", name, "--memory", "1500m", "-p", `127.0.0.1:${IDP}:8080`, "-e", `KC_HOSTNAME=${idp}`, "-e", "KC_BOOTSTRAP_ADMIN_USERNAME=admin", "-e", "KC_BOOTSTRAP_ADMIN_PASSWORD=admin",
    "-v", `${join(dir, "realm.json")}:/opt/keycloak/data/import/realm.json:ro`, KEYCLOAK, "start-dev", "--import-realm"]);
  mkdirSync(join(dir, "secrets"));
  writeFileSync(join(dir, "deployment.yaml"), JSON.stringify({
    engine: `http://127.0.0.1:${ENGINE}`, gateway: app, oidc: { issuer: `${idp}/realms/entelia`, client_id: "entelia" },
    model: { driver: "openai-compatible", model: "scripted", endpoint: model.url }, sandbox: "bwrap",
  }));
  const part = (run: string, ...argv: string[]) => {
    const log = openSync(join(dir, `${run}.log`), "w");
    const p = spawn(python, ["-m", "entelia_runtime", ...argv], {
      stdio: ["ignore", log, log],
      env: { ...env, ENTELIA_CONFIG: join(dir, "deployment.yaml"), ENTELIA_KEYS: join(dir, "keys"), ENTELIA_SECRETS: join(dir, "secrets"), ENTELIA_ENGINE_DIR: join(dir, "engine"), ENTELIA_DATA: join(dir, "data"), ENTELIA_RUN: join(dir, "run", run), ENTELIA_SERVER_BIN: serverBin, ENTELIA_UI: bundle, ENTELIA_DEFINITION: definition, ENTELIA_LISTEN: `127.0.0.1:${ENGINE}`, ENTELIA_PORT: String(WEB) },
    });
    running.push(p);
    return p;
  };
  await new Promise((r) => part("keys", "keys").once("exit", r));
  for (const d of ["web", "control", "agents", "tools"]) mkdirSync(join(dir, "run", d), { recursive: true });
  part("engine", "engine");
  await until(async () => (await fetch(`http://127.0.0.1:${ENGINE}/`)).status > 0, "the Engine");
  part("web", "web");
  for (const pool of ["control", "agents", "tools"]) part(pool, "serve-worker", pool);
  await until(async () => (await fetch(`${idp}/realms/entelia`)).ok, "Keycloak", 180_000);
  await until(async () => (await fetch(`${app}/readyz`)).ok, "the system built", 60_000);
});
test.afterAll(async () => {
  spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
  for (const p of running.reverse())
    if (p.exitCode === null && p.signalCode === null) {
      const gone = new Promise((r) => p.once("exit", r));
      p.kill("SIGTERM");
      await gone;
    }
  model?.stop();
});

async function password(page: Page, who: string): Promise<void> {
  await page.locator("#username").fill(who);
  await page.locator("#password").fill(`${who}-pw`);
  await page.locator("#kc-login").click();
}
async function signIn(page: Page, who: string): Promise<void> {
  await page.goto(app);
  await page.getByRole("button", { name: "Sign in" }).click();
  await password(page, who);
  await settled(page);
}

test("signs in, keeps no token in the browser's storage, renews, and signs out for good", async ({ page }) => {
  let exchanges = 0;
  page.on("request", (r) => void (r.url().endsWith("/token") && exchanges++));
  await signIn(page, "alice");
  expect(page.url()).not.toMatch(/code=|state=/);
  await expect(page.getByText("Alice A")).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain("eyJ");
  await begin(page, "with an account");
  await expect(log(page).getByText(/echo: with an account/)).toBeVisible();
  await page.waitForTimeout(45_000); // past the first token's end
  await say(page, "still signed in");
  await expect(log(page).getByText(/echo: still signed in/)).toBeVisible();
  expect(exchanges).toBeGreaterThan(2);
  await page.reload(); // the tokens went with the page; the identity provider still knows the person
  await expect(log(page).getByText(/echo: still signed in/)).toBeVisible({ timeout: 30_000 });
  await pane(page, "Settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Entelia" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#password")).toBeVisible(); // not let in without the password
});

test("what was typed outlives a sign-in that ended", async ({ page }) => {
  await signIn(page, "alice");
  await begin(page, "a place to come back to");
  await expect(log(page).getByText(/echo: a place/)).toBeVisible();
  await box(page).fill("a half-written thought");
  // an administrator ends the person's sign-in: the refresh token is refused
  const form = (f: Record<string, string>) => ({ method: "POST", body: new URLSearchParams(f) });
  const { access_token } = (await (await fetch(`${idp}/realms/master/protocol/openid-connect/token`, form({ grant_type: "password", client_id: "admin-cli", username: "admin", password: "admin" }))).json()) as { access_token: string };
  const admin = { headers: { Authorization: `Bearer ${access_token}` } };
  const [{ id }] = (await (await fetch(`${idp}/admin/realms/entelia/users?username=alice`, admin)).json()) as [{ id: string }];
  await fetch(`${idp}/admin/realms/entelia/users/${id}/logout`, { method: "POST", ...admin });
  await expect(page.getByText("Your sign-in has ended. What you typed stays here.")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Sign in again" }).click();
  await password(page, "alice");
  await expect(log(page).getByText(/echo: a place/)).toBeVisible({ timeout: 30_000 });
  await expect(box(page)).toHaveValue("a half-written thought");
});

test("keeps two people apart", async ({ page, browser }) => {
  await signIn(page, "alice");
  await begin(page, "alice's secret plan");
  await expect(log(page).getByText(/echo: alice's secret plan/)).toBeVisible();
  const bob = await (await browser.newContext()).newPage();
  await signIn(bob, "bob");
  await expect(bob.getByText("Bob B")).toBeVisible();
  await begin(bob, "bob here");
  await expect(log(bob).getByText(/echo: bob here/)).toBeVisible();
  await expect(list(bob).getByRole("link")).toHaveCount(1);
  await bob.context().close();
});
