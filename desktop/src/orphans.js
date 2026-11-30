// @ts-check
// A record of the running process groups (group.json), so a launch after a crash can stop what the last
// one left behind. A pid is killed only while its command line still matches the recorded one: pids are
// reused, and a stranger's process must never be touched.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { killGroup } from "./managed-process.js";

/** @param {number} pid */
export function commandLineOf(pid) {
  try {
    if (process.platform === "linux") return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
    if (process.platform === "darwin") return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).trim();
  } catch {
    // Not running.
  }
  return null;
}

/** @param {string} file @param {{ pid: number, cmdline: string }[]} groups */
export function writeGroupFile(file, groups) {
  writeFileSync(file, JSON.stringify(groups, null, 2));
}

/** Stop the groups a previous launch recorded and that still run the same command. @param {string} file */
export function sweepOrphans(file) {
  /** @type {{ pid: number, cmdline: string }[]} */
  let groups;
  try {
    groups = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const killed = [];
  for (const g of groups) {
    if (g.cmdline && commandLineOf(g.pid) === g.cmdline) {
      killGroup(g.pid, "SIGKILL");
      killed.push(g.pid);
    }
  }
  writeGroupFile(file, []);
  return killed;
}
