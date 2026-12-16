import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const cache = process.env.UI_CACHE ?? join(homedir(), ".cache/entelia-ui");

// One real system for all of it, so one worker: the tests share its Engine and its people.
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./host.ts",
  outputDir: join(cache, "results"),
  reporter: [["list"]],
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { channel: "chrome", viewport: { width: 1280, height: 800 }, screenshot: "only-on-failure", trace: "off", actionTimeout: 15_000 },
});
