// @ts-check
// The app's side of the reaper: start it once, tell it about each process group as it starts and ends.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export class ReaperClient {
  constructor() {
    const script = fileURLToPath(new URL("./reaper.js", import.meta.url));
    // Under Electron, execPath is the Electron binary: run it as plain Node.
    this.child = spawn(process.execPath, [script], {
      stdio: ["pipe", "ignore", "ignore"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true,
    });
    this.child.stdin?.on("error", () => {});
  }

  /** @param {number} pid */
  add(pid) {
    this.child.stdin?.write(`add ${pid}\n`);
  }

  /** @param {number} pid */
  del(pid) {
    this.child.stdin?.write(`del ${pid}\n`);
  }

  /** After a clean stop: nothing left to reap. */
  close() {
    this.child.stdin?.end();
  }
}
