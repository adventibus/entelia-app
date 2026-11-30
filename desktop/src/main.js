// @ts-check
// The desktop app: one window over the app server, and the engine's process group under the app. Quitting —
// or a signal, or a crash — stops the whole group.
import { app } from "electron";
import { parseArgs } from "node:util";
import { startApp } from "./app.js";
import { createWindow, installMenu, smoke } from "./window.js";

const { values } = parseArgs({ args: process.argv.slice(app.isPackaged ? 1 : 2), options: { config: { type: "string" }, smoke: { type: "string" } }, strict: false });

if (!app.requestSingleInstanceLock()) app.exit(0);

/** @type {Awaited<ReturnType<typeof startApp>> | null} */
let running = null;
let quitting = false;

app.on("before-quit", (event) => {
  if (quitting || !running) return;
  event.preventDefault();
  quitting = true;
  void running.stop().finally(() => app.exit(0));
});
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.on(signal, () => app.quit());
process.on("exit", () => running?.supervisor.killAllNow());
app.on("window-all-closed", () => app.quit());

app.whenReady().then(async () => {
  installMenu();
  const home = process.env.ENTELIA_APP_HOME || app.getPath("userData");
  running = await startApp({
    home,
    ...(typeof values.config === "string" ? { configPath: values.config } : {}),
    ...(app.isPackaged ? { resourcesPath: process.resourcesPath } : {}),
  });
  const smokeFile = typeof values.smoke === "string" ? values.smoke : null;
  const win = createWindow({ launchUrl: running.launchUrl, appUrl: running.url, show: !smokeFile });
  app.on("second-instance", () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  if (smokeFile) {
    const size = await smoke(win, smokeFile);
    console.log(`smoke: ${smokeFile} ${size.width}x${size.height}`);
    app.quit();
  }
});
