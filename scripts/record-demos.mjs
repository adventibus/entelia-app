// Records the demo videos. Each demo starts its own deployment — the desktop app's process group without a
// window (desktop/src/headless.js) in a temporary folder — and drives the app in Chrome with captions. It never
// touches another deployment.
//
//   ENTELIA_REPO=../entelia ENTELIA_ENGINE_BIN=… ENTELIA_PYTHON=… node scripts/record-demos.mjs OUT_DIR [quickstart survey assistant]
//
// Needs the entelia checkout (examples, and target/debug/survey-inspect for the survey), Python with entelia,
// Node, Chrome and ffmpeg. The assistant demo calls a real model: ENTELIA_LLM_API_KEY (or OPENROUTER_API_KEY)
// stays in the environment.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const REPO = resolve(process.env.ENTELIA_REPO ?? "");
const ENGINE = process.env.ENTELIA_ENGINE_BIN;
const PYTHON = process.env.ENTELIA_PYTHON ?? "python3";
const HEADLESS = fileURLToPath(new URL("../desktop/src/headless.js", import.meta.url));
const MOD = process.platform === "darwin" ? "Meta" : "Control";
if (!process.env.ENTELIA_REPO || !ENGINE) throw new Error("set ENTELIA_REPO and ENTELIA_ENGINE_BIN");

const CAPTION = (text) => {
  let el = document.getElementById("demo-caption");
  if (!el) {
    el = document.createElement("div");
    el.id = "demo-caption";
    el.style.cssText =
      "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:900px;background:rgba(17,20,23,.92);" +
      "color:#fff;font:600 17px/1.45 system-ui,sans-serif;padding:12px 18px;border-radius:10px;z-index:99;text-align:center";
    document.body.appendChild(el);
  }
  el.textContent = text;
};

async function freePort() {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

/** A deployment in a neutral folder: relative commands, so the app shows no local path. */
async function deploy(workers) {
  const folder = mkdtempSync(join(tmpdir(), "entelia-demo-"));
  symlinkSync(join(REPO, "examples"), join(folder, "examples"));
  symlinkSync(ENGINE, join(folder, "entelia-engine"));
  symlinkSync(join(REPO, "target", "debug", "survey-inspect"), join(folder, "survey-inspect"));
  const port = await freePort();
  // The survey workers take the engine's address as --url (the SDK workers read ENTELIA_URL themselves).
  const url = `http://127.0.0.1:${port}`;
  workers = workers.map((w) => ({ ...w, command: w.command.map((c) => c.replace("{url}", url)) }));
  const config = { engine: { binary: "./entelia-engine", data_dir: "data", port }, python: PYTHON, workers };
  writeFileSync(join(folder, "runtime.yaml"), JSON.stringify(config));
  const app = spawn(process.execPath, [HEADLESS, "--home", join(folder, ".app"), "--config", join(folder, "runtime.yaml")], { stdio: ["ignore", "pipe", "inherit"] });
  const launchUrl = await new Promise((ok, fail) => {
    let out = "";
    app.stdout.on("data", (d) => {
      out += d;
      const m = /entelia app: (\S+)/.exec(out);
      if (m) ok(m[1]);
    });
    app.once("exit", (code) => fail(new Error(`the deployment exited (${code})`)));
  });
  return {
    launchUrl,
    async stop() {
      const exited = new Promise((r) => app.once("exit", r));
      app.kill("SIGTERM");
      await exited;
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

const pyWorker = (id, ...args) => ["python", "-m", "entelia", "worker", "--path", ".", "--worker-id", id, ...args];

class Recorder {
  static async open(out, name, launchUrl, workers) {
    const r = new Recorder();
    r.out = out;
    r.name = name;
    r.raw = mkdtempSync(join(tmpdir(), "entelia-video-"));
    r.browser = await chromium.launch({ channel: "chrome" });
    r.context = await r.browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: r.raw, size: { width: 1280, height: 800 } } });
    r.page = await r.context.newPage();
    await r.page.goto(launchUrl);
    r.base = launchUrl.replace(/launch\/.*$/, "");
    await r.page.waitForSelector("body[data-ready=connected]", { timeout: 60_000 });
    // Wait until every worker has connected, so the demo starts on a complete picture.
    for (let t = 0; ; t++) {
      const live = await (await r.page.request.get(`${r.base}api/workers`)).json();
      if (live.length >= workers) break;
      if (t > 300) throw new Error(`only ${live.length} of ${workers} workers connected`);
      await r.page.waitForTimeout(300);
    }
    return r;
  }

  async say(text, hold = 2.5) {
    await this.page.evaluate(CAPTION, text);
    await this.page.waitForTimeout(hold * 1000);
  }

  async go(label, hold = 1.2) {
    await this.page.getByRole("link", { name: label, exact: true }).click();
    await this.page.waitForTimeout(hold * 1000);
  }

  async view(label) {
    await this.page.getByRole("group", { name: "View" }).getByRole("button", { name: label }).click();
    await this.page.waitForTimeout(600);
  }

  async startRun(agent, run, input) {
    const sheet = this.page.getByRole("dialog", { name: "New Run" });
    // The sheet lists the agents the app knew when it opened: reopen until the agent is registered.
    for (let attempt = 0; ; attempt++) {
      await this.page.keyboard.press(`${MOD}+KeyN`);
      await sheet.waitFor();
      if (await sheet.getByRole("combobox", { name: "Agent" }).isVisible()) break;
      if (attempt > 40) throw new Error(`${agent} never registered`);
      await this.page.keyboard.press("Escape");
      await this.page.waitForTimeout(1000);
    }
    await sheet.getByRole("combobox", { name: "Agent" }).click();
    await this.page.getByRole("option", { name: agent, exact: true }).click();
    await sheet.getByLabel("Name:").fill(run);
    await sheet.getByLabel("Input:").fill(JSON.stringify(input));
    await this.page.waitForTimeout(800);
    await sheet.getByRole("button", { name: "Start" }).click();
  }

  inspector() {
    return this.page.getByRole("complementary", { name: "Inspector" });
  }

  async finished(run, timeout) {
    await this.page.locator(".toolbar", { has: this.page.getByRole("heading", { name: run }) }).getByText("Finished").waitFor({ timeout });
  }

  async close() {
    const video = this.page.video();
    await this.context.close();
    const webm = await video.path();
    await this.browser.close();
    const mp4 = join(this.out, `${this.name}.mp4`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", webm, "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4]);
    rmSync(this.raw, { recursive: true, force: true });
    return mp4;
  }
}

async function quickstart(out) {
  const workers = [{ name: "python", command: pyWorker("python-1", "--agents", "examples.python.quickstart", "--effects", "examples.python.quickstart") }];
  const d = await deploy(workers);
  try {
    const r = await Recorder.open(out, "entelia-quickstart", d.launchUrl, workers.length);
    await r.say("entelia: one engine, one app, one protocol. The app runs the engine and a worker on this machine.", 3.5);
    await r.startRun("quickstart:total", "demo-1", {});
    await r.say("quickstart:total spawns two children that call the math:add effect, joins them, then asks a person.", 3.5);
    await r.inspector().getByText("The sum is 10. Multiply by?").waitFor({ timeout: 60_000 });
    await r.say("The run waits for an answer. Nothing runs while it waits; a restart would not lose it.", 3.5);
    await r.inspector().getByRole("textbox", { name: "Answer" }).fill("10");
    await r.inspector().getByRole("button", { name: "Answer" }).click();
    await r.finished("demo-1", 60_000);
    await r.say("Answered: the run resumes and finishes with total 100.", 3);
    await r.view("Calls");
    await r.say("Every effect call is journaled by the engine: its key, policy, worker and result reference.", 4);
    await r.view("Timeline");
    await r.say("Each step is a committed transition; the timeline is the engine's own event log.", 3);
    await r.go("Agents");
    await r.say("Agents declare their states and what each may start; workers serve them.", 3.5);
    await r.go("Workers");
    await r.page.getByRole("grid", { name: "Workers" }).getByText("engine", { exact: true }).click();
    await r.say("The app supervises the engine and worker processes: logs, restarts, and nothing left behind on quit.", 4);
    return await r.close();
  } finally {
    await d.stop();
  }
}

async function survey(out) {
  const workers = [
    { name: "python-survey", command: ["python", "examples/survey/python/survey.py", "--url", "{url}", "--worker-id", "python-survey"] },
    { name: "typescript-inspect", command: ["node", "examples/survey/ts/inspect.ts", "--url", "{url}", "--worker-id", "typescript-inspect"] },
    { name: "rust-inspect", command: ["./survey-inspect", "--url", "{url}", "--crash-marker", ".", "--worker-id", "rust-inspect"] },
  ];
  const d = await deploy(workers);
  try {
    const r = await Recorder.open(out, "entelia-survey-three-languages", d.launchUrl, workers.length);
    await r.say("One run across three languages: a Python survey, TypeScript and Rust inspectors.", 3.5);
    await r.go("Workers");
    await r.say("Three workers, three SDKs, one protocol.", 3);
    await r.go("Runs", 0.5);
    await r.startRun("survey:run", "survey-1", { sites: ["north", "harbor", "ridge", "delta"], crash: ["harbor"] });
    await r.say("The Rust inspector of 'harbor' kills its own process in the middle of its state: a power cut.", 4);
    await r.inspector().getByText(/Approve the survey\?/).waitFor({ timeout: 120_000 });
    await r.say("The engine gave the lost step to the restarted Rust worker; the recorded measurement was reused.", 4);
    await r.inspector().getByRole("button", { name: "Yes" }).click();
    await r.finished("survey-1", 60_000);
    await r.view("Files");
    await r.page.getByRole("grid", { name: "Files" }).getByText("sites/harbor.json").click();
    await r.say("Rust's survey:record wrote each finding into the run's workspace, by grant.", 3.5);
    return await r.close();
  } finally {
    await d.stop();
  }
}

async function assistant(out) {
  const workers = [
    {
      name: "assistant",
      command: pyWorker("python-assistant", "--agents", "examples.python.assistant", "--effects", "examples.python.assistant", "--effects", "entelia.effects.llm", "--effects", "entelia.effects.workspace"),
    },
  ];
  const d = await deploy(workers);
  try {
    const r = await Recorder.open(out, "entelia-llm-agent", d.launchUrl, workers.length);
    await r.say("An LlmAgent: a model that works only by calling effects as tools.", 3.5);
    await r.startRun("assistant:calc", "assistant-1", { task: "What is 48213 + 97845? Write the number to answer.txt." });
    await r.say("Each model turn and each round of tool calls is a durable step through the engine.", 3.5);
    await r.finished("assistant-1", 180_000);
    await r.view("Calls");
    await r.say("Every model call and tool call is journaled: a committed reply is never asked for again.", 4);
    await r.view("Files");
    await r.page.getByRole("grid", { name: "Files" }).getByText("answer.txt").click();
    await r.say("The answer, in the run's workspace.", 3);
    return await r.close();
  } finally {
    await d.stop();
  }
}

const DEMOS = { quickstart, survey, assistant };
const [outArg, ...names] = process.argv.slice(2);
if (!outArg) throw new Error("usage: node scripts/record-demos.mjs OUT_DIR [quickstart survey assistant]");
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
for (const name of names.length ? names : Object.keys(DEMOS)) console.log(await DEMOS[name](out));
