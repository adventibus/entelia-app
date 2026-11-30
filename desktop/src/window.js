// @ts-check
// The app's window: the UI from the app's own local server. Only that origin loads inside the window; links
// elsewhere open in the browser. The page has no Node access (context isolation, sandbox, no preload).
import { BrowserWindow, Menu, shell } from "electron";

/** @param {string} appUrl the server's origin + "/" @param {string} target */
function isOwn(appUrl, target) {
  try {
    return new URL(target).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

/** @param {{ launchUrl: string, appUrl: string, show?: boolean }} options */
export function createWindow({ launchUrl, appUrl, show = true }) {
  const mac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 480,
    show: false,
    title: "entelia",
    backgroundColor: "#00000000",
    ...(mac ? { titleBarStyle: /** @type {const} */ ("hiddenInset"), trafficLightPosition: { x: 14, y: 18 } } : {}),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isOwn(appUrl, url) && /^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isOwn(appUrl, url)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });
  if (show) win.once("ready-to-show", () => win.show());
  void win.loadURL(launchUrl);
  return win;
}

/** The menu. ⌥⌘I is the app's inspector toggle, so developer tools move to ⌥⌘J. */
export function installMenu() {
  const mac = process.platform === "darwin";
  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(mac ? [{ role: /** @type {const} */ ("appMenu") }] : [{ label: "File", submenu: [{ role: /** @type {const} */ ("quit") }] }]),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { label: "Developer Tools", accelerator: "Alt+CmdOrCtrl+J", click: () => BrowserWindow.getFocusedWindow()?.webContents.toggleDevTools() },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * `--smoke out.png`: wait for the UI's first data, save a picture of the window.
 * @param {BrowserWindow} win @param {string} file
 */
export async function smoke(win, file) {
  const { writeFile } = await import("node:fs/promises");
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const ready = await win.webContents.executeJavaScript("document.body && document.body.dataset.ready || ''").catch(() => "");
    if (ready) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 1500));
  const image = await win.webContents.capturePage();
  await writeFile(file, image.toPNG());
  return image.getSize();
}
