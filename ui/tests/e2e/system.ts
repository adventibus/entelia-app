// The product's own runtime (common/runtime) behind the built bundle: Engine, Workers, gateway and
// web host. Nothing of the system is simulated but the model (model.ts).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, globSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = process.env.ENTELIA_ROOT ?? join(homedir(), "workspace/entelia");
const sel = process.env.ENTELIA_SEL ?? join(root, "entelia-sel-integration");
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export const cache = process.env.UI_CACHE ?? join(homedir(), ".cache/entelia-ui");
/** Whether this SEL keeps numbers with a fraction as they were written. */
export const exactNumbers = existsSync(join(sel, "std/src/entelia_std/decimals.py"));
export const bundle = here("../../dist");
export const python = process.env.ENTELIA_PYTHON ?? join(root, "entelia-sel/.venv/bin/python");
export const serverBin = process.env.ENTELIA_SERVER_BIN ?? join(root, "entelia/target/debug/entelia-server");
export const definition = process.env.ENTELIA_DEFINITION ?? join(sel, "definitions/standard-agent-system.yaml");
export const echo = here("../../../tests/runtime/mcp_echo.py");
export const env = {
  ...process.env,
  PYTHONPATH: [here("../../../common/runtime/src"), ...globSync(join(sel, "packages/*/src")), join(sel, "std/src")].join(":"),
  PYTHONDONTWRITEBYTECODE: "1",
  TMPDIR: join(cache, "tmp"),
};

export async function until<T>(f: () => Promise<T | false | null | undefined>, what: string, ms = 60_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const v = await f().catch(() => null);
    if (v) return v;
  }
  throw new Error(`timed out: ${what}`);
}

/** An empty folder of the tests' own. */
export function fresh(name: string): string {
  const dir = join(cache, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(cache, "tmp"), { recursive: true });
  return dir;
}

export class Local {
  private p: ChildProcess | null = null;
  url = "";
  token = "";

  constructor(readonly home: string) {}

  async start(): Promise<this> {
    if (!existsSync(join(bundle, "index.html"))) throw new Error("Build the bundle first: npm run build");
    const log = openSync(`${this.home}.log`, "a");
    this.p = spawn(python, ["-m", "entelia_runtime", "local", "--home", this.home, "--server", serverBin, "--definition", definition, "--ui", bundle, "--parent-pid", String(process.pid)], {
      stdio: ["ignore", "pipe", log],
      env,
    });
    const first = await new Promise<string>((resolve, reject) => {
      let text = "";
      this.p!.stdout!.on("data", (d) => {
        text += String(d);
        if (text.includes("\n")) resolve(text.split("\n")[0]!);
      });
      this.p!.on("exit", (code) => reject(new Error(`The system did not start (${code}). See ${this.home}.log`)));
    });
    const said = JSON.parse(first) as { url?: string; error?: string };
    if (!said.url) throw new Error(said.error ?? "no address");
    [this.url, this.token] = said.url.split("/#token=") as [string, string];
    return this;
  }

  get pid(): number {
    return this.p!.pid!;
  }

  async set(settings: object): Promise<void> {
    const r = await fetch(`${this.url}/local/settings`, { method: "PUT", headers: { Authorization: `Bearer ${this.token}` }, body: JSON.stringify(settings) });
    if (!r.ok) throw new Error(await r.text());
    await this.state("ready");
  }

  async state(wanted: string): Promise<void> {
    await until(async () => ((await (await fetch(`${this.url}/local/status`, { headers: { Authorization: `Bearer ${this.token}` } })).json()) as { state: string }).state === wanted, `the system ${wanted}`);
  }

  async stop(): Promise<void> {
    const p = this.p;
    if (!p || p.exitCode !== null) return;
    const gone = new Promise((r) => p.once("exit", r));
    p.kill("SIGTERM");
    await gone;
  }
}

/** The parts of a running system, by the supervisor's process id. */
export function parts(pid: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of execFileSync("ps", ["-o", "pid=,args=", "--ppid", String(pid)], { encoding: "utf8" }).split("\n"))
    for (const [name, mark] of [["engine", " serve "], ["control", " worker control "], ["agents", " worker agents "], ["tools", " worker tools "]] as const)
      if (line.includes(mark)) out[name] = Number(line.trim().split(/\s+/)[0]);
  return out;
}

/** The Engine's administration, as an operator has it. */
export async function admin<T>(home: string, method: string, path: string, body?: object): Promise<T> {
  const listen = /listen = "([^"]+)"/.exec(readFileSync(join(home, "server/server.toml"), "utf8"))![1]!;
  const r = await fetch(`http://${listen}/v1/admin/${path}`, {
    method,
    headers: { Authorization: `Bearer ${readFileSync(join(home, "keys/admin.token"), "utf8").trim()}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}
