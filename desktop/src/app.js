// @ts-check
// The desktop app without its window: supervisor + app server + the launch secret. Electron (main.js) and
// the headless entry (headless.js, for terminals and tests) both start it.
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { defaultConfigPath, loadConfig, loadToken } from "./config.js";
import { loadServer, uiDist } from "./paths.js";
import { createRuntimeHandler } from "./runtime-api.js";
import { Supervisor } from "./supervisor.js";

/**
 * @param {{ home: string, configPath?: string, port?: number, resourcesPath?: string }} options
 */
export async function startApp({ home, configPath, port = 0, resourcesPath }) {
  mkdirSync(home, { recursive: true });
  const config = loadConfig(configPath ?? defaultConfigPath(home));
  const token = loadToken(home);
  const supervisor = new Supervisor({ config, home, token, ...(resourcesPath ? { resourcesPath } : {}) });
  const launchSecret = randomBytes(32).toString("hex");
  const { createAppServer } = await loadServer();
  const server = createAppServer({
    dist: uiDist(resourcesPath),
    engineUrl: supervisor.engineUrl,
    runtime: createRuntimeHandler(supervisor),
    injectToken: token,
    launchSecret,
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(undefined));
  });
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : port}/`;
  // The window may open while the engine starts: the UI shows "Connecting…" until it answers.
  const started = supervisor.start();
  return {
    supervisor,
    server,
    url,
    /** Opening this sets the launch cookie and lands on the app. */
    launchUrl: `${url}launch/${launchSecret}`,
    started,
    async stop() {
      await supervisor.stopAll();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(() => resolve(undefined)));
    },
  };
}
