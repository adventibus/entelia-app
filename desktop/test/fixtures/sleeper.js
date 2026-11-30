// Starts a grandchild that sleeps, writes its pid where the test can read it, then sleeps too.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
if (process.env.GRANDCHILD_PID_FILE) writeFileSync(process.env.GRANDCHILD_PID_FILE, String(child.pid));
console.log(`sleeping with grandchild ${child.pid}`);
setInterval(() => {}, 1000);
