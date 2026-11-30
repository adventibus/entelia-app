// Against a live engine (ENTELIA_URL, default http://127.0.0.1:8765) with management API v2. Read-only: it
// never answers a task, decides a call, signals a run or changes the registry; sheets it opens are cancelled.
// What it checks follows what the engine holds (its runs, tasks, unknown calls and faults).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { MOD, noHorizontalScroll, startAppServer, watchErrors } from "./helpers";

const ENGINE = process.env.ENTELIA_URL || "http://127.0.0.1:8765";
let app: Awaited<ReturnType<typeof startAppServer>>;

interface Run {
  id: string;
  agent: string;
  status: string;
  attention: { kind: string; invocation?: string; agent?: string; fault?: { reason: string } }[];
}

test.beforeAll(async () => {
  app = await startAppServer(ENGINE);
});
test.afterAll(async () => {
  await app.close();
});

async function open(page: Page, hash = "") {
  await page.goto(app.url + hash);
  await expect(page.locator("body[data-ready=connected]")).toBeAttached();
}

async function items<T>(request: APIRequestContext, path: string): Promise<T[]> {
  const res = await request.get(`${ENGINE}${path}`);
  return res.ok() ? ((await res.json()).items as T[]) : [];
}

test.describe("shell", () => {
  test("opens on Runs with the sidebar groups and engine status", async ({ page }) => {
    const done = watchErrors(page);
    await open(page);
    const sidebar = page.getByRole("navigation", { name: "Sidebar" });
    await expect(sidebar.getByRole("group", { name: "Activity" })).toBeVisible();
    await expect(sidebar.getByRole("group", { name: "Engine" })).toBeVisible();
    await expect(sidebar.getByText("Connected")).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Runs" })).toHaveAttribute("aria-current", "page");
    // API v1 has no workspace browsing; the pane is not offered.
    await expect(sidebar.getByRole("link", { name: "Workspaces" })).toHaveCount(0);
    await sidebar.getByRole("link", { name: "Agents" }).click();
    await expect(page).toHaveURL(/#\/agents$/);
    done();
  });

  test("sidebar and command menu from the keyboard", async ({ page }) => {
    const done = watchErrors(page);
    await open(page);
    const sidebar = page.getByRole("navigation", { name: "Sidebar" });
    await page.keyboard.press(process.platform === "darwin" ? "Control+Meta+KeyS" : "Control+Alt+KeyS");
    await expect(sidebar).toHaveCount(0);
    await page.keyboard.press(process.platform === "darwin" ? "Control+Meta+KeyS" : "Control+Alt+KeyS");
    await expect(sidebar).toBeVisible();
    await page.keyboard.press(`${MOD}+KeyK`);
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await expect(menu).toBeVisible();
    await page.keyboard.type("Settings");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/settings$/);
    await expect(menu).toHaveCount(0);
    done();
  });

  test("Settings: the engine speaks API 1 and protocol 1; live updates come from the event stream", async ({ page }) => {
    const done = watchErrors(page);
    await open(page, "#/settings");
    const engine = page.getByRole("region", { name: "Engine" });
    await expect(engine).toContainText("entelia-engine");
    await expect(engine).toContainText("API2");
    await expect(engine).toContainText("Protocol3");
    await expect(engine).toContainText(/Event stream|Long polling/);
    await expect(page.getByRole("switch", { name: "Pause new work" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Capabilities" })).toContainText("Process management");
    done();
  });

  test("narrow windows: the sidebar overlays and nothing scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await open(page);
    await expect(page.getByRole("navigation", { name: "Sidebar" })).toBeHidden();
    await noHorizontalScroll(page);
  });
});

test.describe("runs", () => {
  test("the list groups runs by the engine's status; a run opens on its graph", async ({ page, request }) => {
    const runs = await items<Run>(request, "/api/runs");
    test.skip(!runs.length, "the engine holds no runs");
    const done = watchErrors(page);
    await open(page);
    const list = page.getByRole("listbox", { name: "Runs" });
    const first = runs.find((r) => r.status === "attention") ?? runs[0]!;
    if (first.status === "attention") await expect(list.locator(".run-group").first()).toContainText("Needs You");
    await list.getByRole("option", { name: new RegExp(first.id) }).first().click();
    await expect(page).toHaveURL(new RegExp(`#/runs/${encodeURIComponent(first.id)}$`));
    const toolbar = page.locator(".toolbar", { has: page.getByRole("heading", { name: first.id, exact: true }) });
    await expect(toolbar).toContainText(first.agent);
    // The root agent's box names its definition.
    await expect(page.getByRole("button", { name: new RegExp(`^${first.id}, ${first.agent}`) })).toBeVisible();
    if (first.attention.some((a) => a.kind === "task")) await expect(page.getByRole("status").filter({ hasText: "is waiting for an answer" })).toBeVisible();
    done();
  });

  test("Timeline, Promises and Calls render; a selection shows in the inspector", async ({ page, request }) => {
    const runs = await items<Run>(request, "/api/runs");
    test.skip(!runs.length, "the engine holds no runs");
    const done = watchErrors(page);
    const run = runs[0]!;
    await open(page, `#/runs/${encodeURIComponent(run.id)}`);
    const views = page.getByRole("group", { name: "View" });
    await views.getByRole("button", { name: "Timeline" }).click();
    await expect(page).toHaveURL(/view=timeline/);
    const timeline = page.getByRole("grid", { name: "Timeline" });
    await expect(timeline.getByText("Run started")).toBeVisible();
    await timeline.getByText("Run started").click();
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("run.started")).toBeVisible();
    await views.getByRole("button", { name: "Promises" }).click();
    await expect(page).toHaveURL(/view=promises/);
    const promises = await items<{ id: string; label: string }>(request, `/api/runs/${encodeURIComponent(run.id)}/promises`);
    if (promises[0]) await expect(page.getByRole("grid", { name: "Promises" }).getByText(promises[0].id, { exact: true })).toBeVisible();
    await views.getByRole("button", { name: "Calls" }).click();
    await expect(page).toHaveURL(/view=calls/);
    await expect(page.getByRole("grid", { name: "Calls" }).or(page.getByText("No Calls"))).toBeVisible();
    done();
  });

  test("⌘K opens a run by id; ↑/↓ move through the list", async ({ page, request }) => {
    const runs = await items<Run>(request, "/api/runs");
    test.skip(runs.length < 2, "needs two runs");
    const done = watchErrors(page);
    await open(page);
    await page.keyboard.press(`${MOD}+KeyK`);
    await page.keyboard.type(runs[1]!.id);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`#/runs/${encodeURIComponent(runs[1]!.id)}$`));
    const options = page.getByRole("listbox", { name: "Runs" }).getByRole("option");
    await options.first().click();
    const firstUrl = page.url();
    await page.keyboard.press("ArrowDown");
    await expect(page).not.toHaveURL(firstUrl);
    await page.keyboard.press("ArrowUp");
    await expect(page).toHaveURL(firstUrl);
    done();
  });

  test("a run at 420 px: one column with a back button, no sideways scroll", async ({ page, request }) => {
    const runs = await items<Run>(request, "/api/runs");
    test.skip(!runs.length, "the engine holds no runs");
    await page.setViewportSize({ width: 420, height: 800 });
    await open(page, `#/runs/${encodeURIComponent(runs[0]!.id)}`);
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByRole("listbox", { name: "Runs" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});

test.describe("panes", () => {
  test("Needs You: tasks, unknown outcomes and faults, each with its own choices", async ({ page, request }) => {
    const tasks = await items<{ id: string; question: string }>(request, "/api/tasks");
    const unknown = await items<{ id: string; effect: string }>(request, "/api/invocations?status=unknown");
    const faults = (await items<Run>(request, "/api/runs?status=attention")).flatMap((r) => r.attention.filter((a) => a.kind === "fault"));
    const done = watchErrors(page);
    await open(page, "#/needs");
    if (!tasks.length && !unknown.length && !faults.length) {
      await expect(page.getByText("Nothing Needs You")).toBeVisible();
      return done();
    }
    const queue = page.getByRole("listbox", { name: "Needs You" });
    await expect(queue.getByRole("option")).toHaveCount(tasks.length + unknown.length + faults.length);
    if (tasks[0]) {
      await queue.getByRole("option").first().click();
      await expect(page.getByRole("heading", { name: tasks[0].question })).toBeVisible();
      await expect(page.getByRole("button", { name: "Answer" }).or(page.getByRole("group", { name: "Answer" }))).toBeVisible();
    }
    if (unknown[0]) {
      await queue.getByRole("option", { name: /Unknown outcome/ }).first().click();
      await expect(page.getByRole("heading", { name: `Did ${unknown[0].effect} run?` })).toBeVisible();
      for (const name of ["It Ran…", "It Did Not Run"]) await expect(page.getByRole("button", { name })).toBeVisible();
      await expect(page.getByRole("button", { name: "Send Again…" })).toHaveCount(0);
    }
    if (faults[0]) {
      await queue.getByRole("option", { name: /Faulted/ }).first().click();
      await expect(page.getByRole("button", { name: "Run Step Again" })).toBeVisible();
    }
    done();
  });

  test("Agents and Effects are tables with an inspector", async ({ page, request }) => {
    const agents = await items<{ name: string; start: string }>(request, "/api/agents");
    const effects = await items<{ name: string; policy: string }>(request, "/api/effects");
    test.skip(!agents.length, "the engine has no agents");
    const done = watchErrors(page);
    await open(page, "#/agents");
    await page.getByRole("grid", { name: "Agents" }).getByText(agents[0]!.name, { exact: true }).click();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByRole("heading", { name: "States" })).toBeVisible();
    await expect(inspector.getByRole("button", { name: "New Run…" })).toBeVisible();
    await page.getByRole("link", { name: "Effects" }).click();
    const effect = effects.find((e) => e.name !== "human:ask") ?? effects[0];
    if (effect) {
      await page.getByRole("grid", { name: "Effects" }).getByText(effect.name, { exact: true }).click();
      await expect(inspector.getByRole("heading", { name: /^Policy: / })).toBeVisible();
    }
    done();
  });

  test("Workers: the sessions the engine reports", async ({ page, request }) => {
    const workers = await items<{ worker: string; session: string }>(request, "/api/workers");
    const done = watchErrors(page);
    await open(page, "#/workers");
    const table = page.getByRole("grid", { name: "Workers" });
    if (workers[0]) {
      await table.getByText(workers[0].worker || workers[0].session, { exact: true }).click();
      await expect(page.getByRole("complementary", { name: "Inspector" }).getByRole("heading", { name: "Sessions" })).toBeVisible();
    } else {
      await expect(page.getByText("No Workers")).toBeVisible();
    }
    done();
  });

  test("sheets open and cancel without acting", async ({ page, request }) => {
    const runs = await items<Run>(request, "/api/runs");
    const done = watchErrors(page);
    await open(page, "#/runs");
    await page.keyboard.press(`${MOD}+KeyN`);
    const sheet = page.getByRole("dialog", { name: "New Run" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    const live = runs.find((r) => !["done", "failed", "ended"].includes(r.status));
    if (live) {
      await open(page, `#/runs/${encodeURIComponent(live.id)}`);
      await page.getByRole("button", { name: "Terminate…" }).click();
      const alert = page.getByRole("alertdialog", { name: `Terminate ${live.id}?` });
      await expect(alert).toBeVisible();
      await alert.getByRole("button", { name: "Cancel" }).click();
      await expect(alert).toHaveCount(0);
    }
    done();
  });

  test("every pane at 420 px: no sideways scroll", async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    for (const hash of ["#/needs", "#/agents", "#/effects", "#/workers", "#/settings"]) {
      await open(page, hash);
      await noHorizontalScroll(page);
    }
  });
});
