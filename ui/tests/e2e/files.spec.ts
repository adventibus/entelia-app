import { readFileSync } from "node:fs";
import { begin, control, enter, expect, host, idle, log, test } from "./lib";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("uploads, shows, downloads and deletes files", async ({ page }) => {
  await enter(page);
  await page.getByRole("link", { name: "Files", exact: true }).click();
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
  await page.getByRole("link", { name: "Files", exact: true }).click();
  await page.getByLabel("Files to upload").setInputFiles([
    { name: "large.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(765 * 1024, 255) },
    { name: "large.txt", mimeType: "text/plain", buffer: Buffer.alloc((1 << 20) - 4096, 97) },
  ]);
  await expect(page.getByText("Uploaded", { exact: true })).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole("link", { name: "large.bin" }).click();
  await expect(page.getByRole("button", { name: "Download" })).toBeEnabled();
});

test("adds a skill that the agent finds, and removes it", async ({ page }) => {
  await enter(page);
  await page.getByRole("link", { name: "Skills", exact: true }).click();
  await expect(page.getByRole("link", { name: "minutes" })).toBeVisible();
  await page.getByRole("button", { name: "Add skill" }).click();
  await page.getByLabel("SKILL.md file").setInputFiles({ name: "SKILL.md", mimeType: "text/markdown", buffer: Buffer.from("---\nname: weekly\ndescription: Write the weekly report.\n---\n\n# Weekly report\n\nOne page.\n") });
  await page.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByText(/Added weekly/)).toBeVisible();
  expect((await control<{ text: string }>("reads", { path: "/users/alice/.entelia/skills/weekly/SKILL.md" })).text).toContain("# Weekly report");
  await begin(page, "hi");
  await idle(page);
  await page.getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: /Look for new tools/ }).click();
  await expect(page.getByText(/and 2 skills/)).toBeVisible();
  await page.getByRole("link", { name: "Skills", exact: true }).click();
  await page.getByRole("link", { name: "weekly" }).click();
  await expect(page.getByRole("heading", { name: "Weekly report" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove skill" }).click();
  await expect(page.getByRole("link", { name: "minutes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "weekly" })).toHaveCount(0);
});

test("saves limits that the next conversation keeps to", async ({ page }) => {
  await enter(page, "bob");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Tools at once").fill("2");
  await page.getByLabel("Tool calls per message").fill("0");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/Saved\. New conversations use it/)).toBeVisible();
  await begin(page, "sh echo no");
  await expect(log(page).getByText(/^Stopped after 0 tool calls, the limit/)).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Use the defaults" }).click();
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText(/Saved\. New conversations use it/)).toBeVisible();
  expect(host().dir).toBeTruthy();
});

test("ends the session and goes on in a new one, with the history", async ({ page }) => {
  await enter(page, "bob");
  await begin(page, "before the end");
  await expect(log(page).getByText(/echo: before the end/)).toBeVisible();
  await idle(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "End session…" }).click();
  await page.getByRole("button", { name: "End session", exact: true }).click();
  await expect(page.getByRole("button", { name: "End session…" })).toBeEnabled({ timeout: 40_000 });
  await page.getByRole("navigation", { name: "Conversations" }).getByRole("link", { name: /before the end/ }).click();
  await expect(log(page).getByText(/echo: before the end/)).toBeVisible();
  await expect(page.getByText(/session of this conversation has ended/)).toBeVisible();
  await begin(page, "after the end");
  await expect(log(page).getByText("echo: after the end (turn 1)")).toBeVisible();
});
