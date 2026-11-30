// @ts-check
// The reaper: a tiny process the app starts and keeps a pipe to. It learns every supervised process group
// ("add <pid>", "del <pid>" on stdin). When the pipe closes — the app quit, crashed or was killed with
// SIGKILL — it stops every group it knows and exits, so nothing the app started outlives it.
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";

const isWindows = process.platform === "win32";
/** @type {Set<number>} */
const groups = new Set();

/** @param {number} pid @param {NodeJS.Signals} signal */
function signalGroup(pid, signal) {
  if (isWindows) {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], () => {});
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
}

// Ctrl-C in a terminal signals the whole foreground group, the reaper included; it must live long enough
// to clean up, so it waits for its pipe to close instead.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => {});

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const [verb, arg] = line.trim().split(/\s+/);
    const pid = Number(arg);
    if (!Number.isInteger(pid) || pid <= 0) return;
    if (verb === "add") groups.add(pid);
    if (verb === "del") groups.delete(pid);
  })
  .on("close", () => {
    if (!groups.size) process.exit(0);
    for (const pid of groups) signalGroup(pid, "SIGTERM");
    setTimeout(() => {
      for (const pid of groups) signalGroup(pid, "SIGKILL");
      process.exit(0);
    }, 3000);
  });
