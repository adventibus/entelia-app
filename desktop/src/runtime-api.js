// @ts-check
// /api/runtime/* in the desktop app, answered by its own supervisor. The process routes match the Python
// Runtime Manager's; adding and removing workers and reading or changing the group's settings are the
// desktop's additions.
import { saveConfig } from "./config.js";
import { splitWords } from "./shell-words.js";

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const BUILTIN = new Set(["llm", "workspace", "sandbox", "mcp"]);

/** @param {import("node:http").ServerResponse} res @param {number} status @param {unknown} body */
function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
}

/** @param {import("node:http").IncomingMessage} req */
async function readJson(req) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 1_000_000) throw new Error("the request body is too large");
  }
  return text ? JSON.parse(text) : {};
}

/** @param {string} list */
function names(list) {
  return String(list ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(",");
}

/**
 * The worker command a request asks for.
 * @param {Record<string, any>} body
 * @returns {string[]}
 */
export function workerCommand(body) {
  const name = String(body.name);
  if (body.kind === "python") {
    const agents = names(body.agents);
    const effects = names(body.effects);
    if (!agents && !effects) throw new Error("a Python worker serves agents, effects or both");
    return ["python", "-m", "entelia", "worker", ...(agents ? ["--agents", agents] : []), ...(effects ? ["--effects", effects] : []), "--worker-id", name];
  }
  if (body.kind === "builtin") {
    const modules = Array.isArray(body.modules) ? body.modules.map(String) : [];
    if (!modules.length || modules.some((m) => !BUILTIN.has(m))) throw new Error("built-in effects are llm, workspace, sandbox and mcp");
    return ["python", "-m", "entelia", "worker", ...modules.flatMap((m) => ["--effects", `entelia.effects.${m}`]), "--worker-id", name];
  }
  if (body.kind === "command") {
    const words = splitWords(String(body.command ?? ""));
    if (!words.length) throw new Error("the command is empty");
    return words;
  }
  throw new Error("kind is python, builtin or command");
}

/** @param {import("./supervisor.js").Supervisor} supervisor */
export function createRuntimeHandler(supervisor) {
  return {
    /** @type {import("../../server/src/server.js").RuntimeHandler["handle"]} */
    async handle(req, res, url) {
      const parts = url.pathname.split("/").filter(Boolean).slice(2).map(decodeURIComponent);
      const method = req.method ?? "GET";
      try {
        if (parts[0] === "config" && parts.length === 1) {
          if (method === "GET") {
            const c = supervisor.config;
            return send(res, 200, { path: c.path, engine: c.engine, python: c.python, workers: c.workers });
          }
          if (method === "PUT") {
            const body = await readJson(req);
            const engine = body.engine ?? {};
            const port = Number(engine.port);
            if (!Number.isInteger(port) || port < 1 || port > 65535) return send(res, 400, { error: "the port is a number from 1 to 65535" });
            const c = supervisor.config;
            c.engine = { ...c.engine, data_dir: String(engine.data_dir || "data"), port };
            if (engine.binary) c.engine.binary = String(engine.binary);
            else delete c.engine.binary;
            c.python = body.python ? String(body.python) : null;
            saveConfig(c);
            return send(res, 200, { restart_required: true });
          }
        }
        if (parts[0] !== "processes") return send(res, 404, { error: `no route ${method} ${url.pathname}` });
        if (parts.length === 1) {
          if (method === "GET") return send(res, 200, supervisor.rows());
          if (method === "POST") {
            const body = await readJson(req);
            if (!NAME.test(String(body.name ?? ""))) return send(res, 400, { error: "a name is lowercase letters, digits and dashes" });
            const replicas = Number(body.replicas ?? 1);
            if (!Number.isInteger(replicas) || replicas < 1 || replicas > 16) return send(res, 400, { error: "copies are 1 to 16" });
            const rows = supervisor.addWorker({ name: body.name, command: workerCommand(body), replicas });
            return send(res, 201, rows);
          }
        }
        const name = parts[1] ?? "";
        const process = supervisor.get(name);
        if (parts.length === 2 && method === "DELETE") {
          return (await supervisor.removeWorker(name)) ? send(res, 200, { removed: name }) : send(res, 404, { error: "no such configured worker" });
        }
        if (!process) return send(res, 404, { error: "no such process" });
        const action = parts[2] ?? "";
        if (method === "GET" && action === "") return send(res, 200, process.row());
        if (method === "GET" && action === "logs") return send(res, 200, { name, lines: process.logs(Number(url.searchParams.get("lines") ?? 200)) });
        if (method === "POST" && (action === "start" || action === "stop" || action === "restart")) return send(res, 200, await supervisor.act(name, action));
        return send(res, 404, { error: `no route ${method} ${url.pathname}` });
      } catch (error) {
        return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    },
  };
}
