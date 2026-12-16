// @ts-check
// The desktop app: one window on the local system's own address (docs/plans/mvp.md §2). It has no
// API of its own: the page is the same UI a server serves, with no access to Node or to this process.
import { app, BrowserWindow, Menu, session, shell } from "electron";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { locate } from "./paths.js";
import { Runtime } from "./runtime.js";

const here = dirname(fileURLToPath(import.meta.url));
const home = process.env.ENTELIA_HOME || join(app.getPath("userData"), "system");
/** @type {BrowserWindow | null} */
let window = null;
/** @type {Runtime | null} */
let runtime = null;
let shown = ""; // the origin the window shows, "" for the waiting page
let quitting = false;

const origin = (/** @type {string} */ url) => { try { return new URL(url).origin; } catch { return ""; } };

/** Opens a link outside the app: web and mail addresses only. @param {string} url */
function outside(url) {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
}

function open() {
  window = new BrowserWindow({
    width: 1240, height: 820, minWidth: 420, minHeight: 480, title: "Entelia", show: false, backgroundColor: "#17181a",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => { window = null; });
  window.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: "deny" }; });
  window.webContents.on("will-navigate", (e, url) => {
    if (origin(url) !== shown) { e.preventDefault(); outside(url); }
  });
  shown = "";
  show();
}

function show() {
  const s = runtime?.status;
  if (!window || !s) return;
  if (s.state === "up" && s.url) {
    if (shown !== origin(s.url)) { // the same address after a restart: the page finds it again by itself
      shown = origin(s.url);
      window.loadURL(s.url);
    }
  } else if (!shown) {
    window.loadFile(join(here, "waiting.html"), { query: s.state === "failed" ? { error: s.error ?? "" } : {} });
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (!window) open(); window?.restore(); window?.focus(); });
  app.on("activate", () => { if (!window) open(); });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (e) => {
    if (quitting || !runtime) return;
    e.preventDefault(); // the Engine and the Workers end first
    quitting = true;
    runtime.stop().finally(() => app.quit());
  });
  for (const sig of /** @type {const} */ (["SIGTERM", "SIGINT"])) process.on(sig, () => app.quit());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [/** @type {const} */ ({ role: "appMenu" })] : []),
      { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
      { role: "help", submenu: [{ label: "Open the log folder", click: () => shell.openPath(join(home, "logs")) }] },
    ]));
    // the page may copy text; it gets no camera, location, notification or other permission
    session.defaultSession.setPermissionRequestHandler((_w, what, answer) => answer(what === "clipboard-sanitized-write"));
    mkdirSync(join(home, "logs"), { recursive: true });
    const log = (/** @type {string} */ text) => appendFileSync(join(home, "logs", "app.log"), `${new Date().toISOString()} ${text}\n`);
    runtime = new Runtime({ home, parts: locate({ packaged: app.isPackaged, resourcesPath: process.resourcesPath }) });
    runtime.on("status", (s) => { log(`${s.state} ${s.error ?? ""}`); show(); }); // never the url: it carries the token
    runtime.on("log", log);
    runtime.start();
    open();
  });
}
