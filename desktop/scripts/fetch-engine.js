// @ts-check
// Puts the standalone engine binary for this platform into resources/bin, from the entelia GitHub release
// named in package.json ("entelia": {"engine": "…"}). ENTELIA_ENGINE_BIN, when set, is copied instead (a
// local build, or no network). The packaged app finds it at resources/bin/entelia-engine[.exe].
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const version = pkg.entelia.engine;
const platform = process.env.npm_config_platform || process.platform;
const ASSETS = /** @type {Record<string, string>} */ ({
  linux: `entelia-engine-standalone-${version}-linux-x64`,
  darwin: `entelia-engine-standalone-${version}-macos-arm64`,
  win32: `entelia-engine-standalone-${version}-windows-x64.exe`,
});
const asset = ASSETS[platform];
if (!asset) throw new Error(`no engine build for ${platform}`);
const dir = fileURLToPath(new URL("resources/bin/", root));
const target = `${dir}entelia-engine${platform === "win32" ? ".exe" : ""}`;
// Which asset is in bin/, kept outside it so it is not packaged.
const marker = fileURLToPath(new URL("resources/engine.version", root));
mkdirSync(dir, { recursive: true });

if (process.env.ENTELIA_ENGINE_BIN) {
  copyFileSync(process.env.ENTELIA_ENGINE_BIN, target);
  console.log(`engine: copied ${process.env.ENTELIA_ENGINE_BIN}`);
} else if (existsSync(marker) && readFileSync(marker, "utf8") === asset && existsSync(target)) {
  console.log(`engine: ${asset} already here`);
} else {
  const url = `https://github.com/adventibus/entelia/releases/download/v${version}/${asset}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`engine: ${url} answered ${res.status}`);
  writeFileSync(target, Buffer.from(await res.arrayBuffer()));
  writeFileSync(marker, asset);
  console.log(`engine: downloaded ${asset}`);
}
if (platform !== "win32") chmodSync(target, 0o755);
