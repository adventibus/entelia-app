import { defineConfig } from "@playwright/test";

// Chrome as installed on the machine (channel "chrome"); no browser download.
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "live", testMatch: /live\.spec\.ts/ },
    { name: "standalone", testMatch: /standalone\.spec\.ts/, timeout: 120_000 },
  ],
});
