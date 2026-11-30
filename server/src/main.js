// @ts-check
// Entry point of the server pod: ENTELIA_URL (the engine), HOST, PORT, ENTELIA_APP_DIST (the UI bundle).
import { fileURLToPath } from "node:url";
import { createAppServer } from "./server.js";

const engineUrl = process.env.ENTELIA_URL || "http://127.0.0.1:8080";
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8790);
const dist = process.env.ENTELIA_APP_DIST || fileURLToPath(new URL("../../ui/dist", import.meta.url));

const server = createAppServer({ dist, engineUrl });
server.listen(port, host, () => {
  console.log(`entelia app on http://${host}:${port} (engine ${engineUrl})`);
});

for (const signal of /** @type {const} */ (["SIGTERM", "SIGINT"])) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    // Event streams never end by themselves; give in-flight requests a moment, then leave.
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
