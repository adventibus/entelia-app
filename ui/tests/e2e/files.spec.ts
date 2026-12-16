import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, begin, enter, expect, hold, host, idle, list, log, pane, say, test } from "./lib";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("uploads, shows, downloads and deletes files", async ({ page }) => {
  await enter(page);
  await pane(page, "Files");
  await expect(page.getByText(/Up to 1 MiB for text; about 765 KiB/)).toBeVisible();
  const files = page.getByRole("list", { name: "Files and folders" });
  await page.getByLabel("Files to upload").setInputFiles([
    { name: "notes ü #1.txt", mimeType: "text/plain", buffer: Buffer.from("first line\n두 번째 줄\n") },
    { name: "dot.png", mimeType: "image/png", buffer: PNG },
    { name: "huge.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(900_000, 255) },
  ]);
  await expect(page.getByText(/more than one upload takes/)).toBeVisible();
  await files.getByRole("link", { name: "notes ü #1.txt" }).click();
  await expect(page.getByText("두 번째 줄")).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
  expect(readFileSync((await download.path())!, "utf8")).toBe("first line\n두 번째 줄\n");
  await page.goBack();
  await files.getByRole("link", { name: "dot.png" }).click();
  await expect(page.getByRole("img", { name: "dot.png" })).toHaveJSProperty("naturalWidth", 1);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("group", { name: /cannot be undone/ }).getByRole("button", { name: "Delete" }).click();
  await expect(files.getByRole("link", { name: "dot.png" })).toHaveCount(0);
  await expect(files.getByRole("link", { name: "notes ü #1.txt" })).toBeVisible();
});

test("takes files up to what it says", async ({ page }) => {
  await enter(page);
  await pane(page, "Files");
  await page.getByLabel("Files to upload").setInputFiles([
    { name: "large.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(765 * 1024, 255) },
    { name: "large.txt", mimeType: "text/plain", buffer: Buffer.alloc((1 << 20) - 4096, 97) },
  ]);
  await expect(page.getByText("Uploaded", { exact: true })).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole("link", { name: "large.bin" }).click();
  await expect(page.getByRole("button", { name: "Download" })).toBeEnabled();
});

test("opens and downloads a file of more than 3 MiB whole, and says before sending that one cannot be uploaded", async ({ page }) => {
  test.setTimeout(150_000);
  const mine = join(host().home, "workspace/users/me");
  mkdirSync(mine, { recursive: true });
  const text = `${"세 바이트 글자가 조각의 가장자리에 걸린다.\n".repeat(56_000)}the last line\n`;
  expect(Buffer.byteLength(text)).toBeGreaterThan(3 << 20);
  const bytes = randomBytes((3 << 20) + 4_321);
  writeFileSync(join(mine, "large.log"), text);
  writeFileSync(join(mine, "large.dat"), bytes);
  await enter(page);
  await pane(page, "Files");
  for (const [name, content] of [["large.log", Buffer.from(text)], ["large.dat", bytes]] as const) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("button", { name: "Download" })).toBeEnabled({ timeout: 60_000 });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
    expect(readFileSync((await download.path())!).equals(content)).toBe(true);
    if (name === "large.log") await expect(page.locator(".file-text")).toContainText("the last line");
    await page.goBack();
  }
  // the API has no write in parts (user-api.md "Files"): nothing is sent, and the person is told
  const sent: string[] = [];
  page.on("request", (r) => r.postData()?.includes('"write"') && sent.push(r.url()));
  await page.getByLabel("Files to upload").setInputFiles({ name: "up.dat", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.getByText("Not sent: it is 3.0 MiB, more than one upload takes, and a file cannot be sent in parts.")).toBeVisible();
  expect(sent).toEqual([]);
});

test("a full session keeps what was typed, and goes on once there is room", async ({ page }) => {
  test.setTimeout(120_000);
  const mine = join(host().home, "workspace/users/me");
  mkdirSync(mine, { recursive: true });
  writeFileSync(join(mine, "filler.txt"), "f".repeat(1_138_000));
  await enter(page);
  await begin(page, "before it is full");
  await idle(page);
  await page.waitForTimeout(3_000);
  // another client reads large files and releases nothing
  const id = (await api("GET", "/v1/sessions")).sessions.find((s: { ready: boolean }) => s.ready).session;
  const at = `/v1/sessions/${id}`;
  const lane = randomBytes(16).toString("hex");
  const { next_seq, generation } = await api("GET", `${at}/lanes`);
  await api("PUT", `${at}/lanes/${lane}`, { kind: "work", at: next_seq, generation });
  await expect.poll(async () => (await api("GET", `${at}/lanes`)).lanes.some((l: { lane: string }) => l.lane === lane)).toBe(true);
  let seq = next_seq;
  const put = async (body: object) => {
    const r = await api("POST", `${at}/requests`, { ...body, lane, seq, generation });
    if (r.error) return r.error as string;
    let s = { status: "", reason: "" };
    await expect.poll(async () => (s = await api("GET", `${at}/lanes/${lane}/requests/${seq}`)).status).toMatch(/done|refused|dispatched/);
    if (s.status === "refused") return s.reason;
    seq++;
    return "";
  };
  for (let i = 0; i < 2; i++) expect(await put({ op: "file", action: "read", path: "/users/me/filler.txt" })).toBe("");
  // and has a message at work, whose answer has its room kept
  await put({ op: "open" });
  const { conversation } = await api("GET", `${at}/lanes/${lane}/requests/${seq - 1}`);
  await hold(true);
  await put({ op: "message", conversation, text: "at work" });

  await say(page, "typed with care");
  await expect(log(page).getByText(/has no room for it now/)).toBeVisible({ timeout: 40_000 });
  await expect(log(page).getByText("typed with care")).toBeVisible();
  const before = page.url();
  await begin(page, "and this one too");
  await expect(log(page).getByText(/has no room for it now/)).toBeVisible({ timeout: 40_000 });
  await expect(log(page).getByText("and this one too")).toBeVisible();

  await hold(false);
  await expect.poll(async () => (await api("GET", `${at}/lanes/${lane}/requests/${seq - 1}`)).status).toBe("done");
  await api("POST", `${at}/requests`, { op: "release", lane, below: seq, generation });
  await page.waitForTimeout(1_500);
  await log(page).getByRole("button", { name: "Send again" }).click();
  await expect(log(page).getByText("echo: and this one too (turn 1)")).toBeVisible();
  await page.goto(before);
  await log(page).getByRole("button", { name: "Send again" }).click();
  await expect(log(page).getByText("echo: typed with care (turn 2)")).toBeVisible();
});

test("adds a skill that the agent finds, and removes it", async ({ page }) => {
  await enter(page);
  await pane(page, "Skills");
  await expect(page.getByText(/You have no skills yet/)).toBeVisible();
  await page.getByRole("button", { name: "Add skill" }).click();
  await page.getByLabel("SKILL.md file").setInputFiles({ name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.from("---\nname: weekly\ndescription: Write the weekly report.\n---\n\n# Weekly report\n\nOne page.\n") });
  await page.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByText(/Added weekly/)).toBeVisible();
  expect(readFileSync(join(host().home, "workspace/users/me/.entelia/skills/weekly/SKILL.md"), "utf8")).toContain("# Weekly report");
  await begin(page, "hi");
  await idle(page);
  await page.getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: /Look for new tools/ }).click();
  await expect(page.getByText(/and 1 skill/)).toBeVisible();
  await pane(page, "Skills");
  await page.getByRole("link", { name: "weekly" }).click();
  await expect(page.getByRole("heading", { name: "Weekly report" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove skill" }).click();
  await expect(page.getByText(/You have no skills yet/)).toBeVisible();
});

test("saves limits that the next conversation keeps to", async ({ page }) => {
  await enter(page);
  await pane(page, "Settings");
  await page.getByLabel("Tools at once").fill("2");
  await page.getByLabel("Tool calls per message").fill("0");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/Saved\. New conversations use it/)).toBeVisible();
  await begin(page, "read /users/me/x");
  await expect(log(page).getByText(/^Stopped after 0 tool calls, the limit/)).toBeVisible();
  await pane(page, "Settings");
  await page.getByRole("button", { name: "Use the defaults" }).click();
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/Saved\. New conversations use it/)).toBeVisible();
});

test("ends the session and goes on in a new one, with the history", async ({ page }) => {
  await enter(page);
  await begin(page, "before the end");
  await expect(log(page).getByText(/echo: before the end/)).toBeVisible();
  await idle(page);
  await pane(page, "Settings");
  await page.getByRole("button", { name: "End session…" }).click();
  await page.getByRole("button", { name: "End session", exact: true }).click();
  await expect(page.getByRole("button", { name: "End session…" })).toBeEnabled({ timeout: 40_000 });
  await list(page).getByRole("link", { name: /before the end/ }).click();
  await expect(log(page).getByText(/echo: before the end/)).toBeVisible();
  await expect(page.getByText(/session of this conversation has ended/)).toBeVisible();
  await begin(page, "after the end");
  await expect(log(page).getByText("echo: after the end (turn 1)")).toBeVisible();
});
