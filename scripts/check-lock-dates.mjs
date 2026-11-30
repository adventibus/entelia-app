// Every package in package-lock.json must have been published before the cut-off date (default: 14 days
// before today), so a freshly published, possibly compromised release never enters the lockfile.
import { readFile } from "node:fs/promises";

const cutoff = new Date(process.argv[2] || Date.now() - 14 * 864e5);
const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
const wanted = new Map();
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path.includes("node_modules/") || meta.link || !meta.version) continue;
  const name = meta.name || path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  wanted.set(`${name}@${meta.version}`, { name, version: meta.version });
}
const late = [];
const queue = [...wanted.values()];
async function work() {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const res = await fetch(`https://registry.npmjs.org/${item.name.replace("/", "%2f")}`);
    const time = (await res.json()).time?.[item.version];
    if (!time || new Date(time) > cutoff) late.push(`${item.name}@${item.version} ${time ?? "unknown"}`);
  }
}
await Promise.all(Array.from({ length: 16 }, work));
console.log(`${wanted.size} packages checked against ${cutoff.toISOString().slice(0, 10)}`);
if (late.length) {
  console.log(late.sort().join("\n"));
  process.exit(1);
}
