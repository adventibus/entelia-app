import { join } from "node:path";
import { Model } from "./model";
import { echo, fresh, Local, python } from "./system";

/** One installation for the tests that do not need their own. */
export default async function setup(): Promise<() => Promise<void>> {
  const home = fresh("home");
  const model = await Model.start();
  const local = new Local(home);
  const stop = async () => {
    await local.stop();
    model.stop();
  };
  try {
    await local.start();
    await local.state("settings");
    await local.set({ model: { driver: "openai-compatible", model: "scripted", endpoint: model.url }, sandbox: "bwrap", mcp_servers: { echo: { command: [python, echo], env: { CALLS: join(home, "calls") } } } });
  } catch (e) {
    await stop();
    throw e;
  }
  process.env.UI_HOST = JSON.stringify({ url: local.url, token: local.token, home, pid: local.pid, model: model.url });
  return stop;
}
