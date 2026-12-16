// A tool call in words: what is being done to what. Names are `<service>__<operation>` (agent.md §5.3).
import { outcome, type ToolCall } from "../api/types";
import { refusal } from "../store/words";

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** argv as a person would type it; `sh -c X` is X. */
export function command(argv: unknown): string {
  if (!Array.isArray(argv)) return "";
  const a = argv.map(String);
  if (a.length === 3 && /^(ba|z)?sh$/.test(a[0]!.split("/").at(-1)!) && /^-\w*c$/.test(a[1]!)) return a[2]!;
  return a.map((x) => (/^[\w@%+=:,./-]+$/.test(x) ? x : `'${x.replace(/'/g, `'\\''`)}'`)).join(" ");
}

type Describe = [doing: string, done: string, subject: (i: Record<string, unknown>) => string];

const KNOWN: Record<string, Describe> = {
  workspace__read: ["Reading", "Read", (i) => str(i.path)],
  workspace__list: ["Listing", "Listed", (i) => str(i.path)],
  workspace__stat: ["Looking at", "Looked at", (i) => str(i.path)],
  workspace__write: ["Writing", "Wrote", (i) => str(i.path)],
  workspace__delete: ["Deleting", "Deleted", (i) => str(i.path)],
  sandbox__run: ["Running", "Ran", (i) => command(i.argv)],
  sandbox__start: ["Starting", "Started", (i) => command(i.argv)],
  sandbox__poll: ["Checking run", "Checked run", (i) => str(i.run)],
  sandbox__cancel: ["Stopping run", "Stopped run", (i) => str(i.run)],
  ui__ask: ["Asking you", "Asked you", (i) => str(i.question)],
  agent__delegate: ["Subagent at work", "Subagent", (i) => str(i.task)],
  skill__load: ["Loading skill", "Loaded skill", (i) => str(i.name)],
  skill__search: ["Looking for skills", "Looked for skills", (i) => str(i.query)],
  plan__propose: ["Proposing a plan", "Proposed a plan", () => ""],
};

export interface Described {
  verb: string;
  subject: string;
}

export function describe(call: ToolCall, done: boolean, carried = true): Described {
  const known = KNOWN[call.name];
  if (known) {
    // "Wrote x" only if it was done: a refused or uncertain call is named, not claimed
    const verb = !done ? known[0] : carried ? known[1] : NAMED[call.name] ?? known[1];
    return { verb, subject: known[2](call.input) };
  }
  return { verb: done ? "Used" : "Using", subject: named(call.name) };
}

/** `mcp__<server>_<tool>` (the runtime's hub; a server's name has no "_") or `<service>__<tool>`. */
function named(name: string): string {
  const [service = "", ...rest] = name.split("__");
  const tool = rest.join("__");
  const hub = service === "mcp" ? /^([a-z0-9-]+)_(.+)$/.exec(tool) : null;
  return hub ? `${hub[2]} (${hub[1]})` : tool ? `${tool} (${service})` : name;
}

const NAMED: Record<string, string> = {
  workspace__read: "Read",
  workspace__list: "List",
  workspace__stat: "Look at",
  workspace__write: "Write",
  workspace__delete: "Delete",
  sandbox__run: "Run",
  sandbox__start: "Start",
  sandbox__poll: "Check run",
  sandbox__cancel: "Stop run",
  ui__ask: "Ask you",
  skill__load: "Load skill",
  skill__search: "Look for skills",
  plan__propose: "Propose a plan",
};

export const imperative = (tool: string): string => NAMED[tool] ?? `Use ${named(tool)}`;

/** The outcome in a word or two; "" when there is nothing to say beyond that it was done. */
export function outcomeWord(call: ToolCall, content: unknown): { tone: "quiet" | "bad" | "unsure"; text: string } {
  switch (outcome(content)) {
    case "uncertain":
      return { tone: "unsure", text: "may or may not have happened" };
    case "refused": {
      const code = String((content as { refused: unknown }).refused);
      if (code === "not_approved") return { tone: "quiet", text: "not allowed by you" };
      if (code === "stopped") return { tone: "quiet", text: "stopped before it began" };
      if (code === "uncertain_not_repeated") return { tone: "quiet", text: "not repeated: an earlier one may have happened" };
      if (code === "not_authorized") return { tone: "quiet", text: "not authorized" };
      return { tone: "bad", text: refusal(code).replace(/\.$/, "").replace(/^(It|The|This|You|Something)\b/, (w) => w.toLowerCase()) };
    }
    default: {
      const ok = (content as { ok?: Record<string, unknown> } | null)?.ok;
      if (call.name === "sandbox__run" && typeof ok?.exit === "number" && ok.exit !== 0) return { tone: "bad", text: `exit ${ok.exit}` };
      if (call.name === "ui__ask" && ok && "answer" in ok) return { tone: "quiet", text: `you said: ${str(ok.answer)}` };
      if (call.name === "plan__propose" && ok) return { tone: "quiet", text: ok.approved ? "approved by you" : "not approved by you" };
      return { tone: "quiet", text: "" };
    }
  }
}

/** Answers the Agent itself gives when a turn ends early (harness.py): the API has no other mark. */
export function endNote(text: string): string | null {
  if (text === "stopped") return "Stopped.";
  if (text === "closed") return "Stopped: the conversation was ended.";
  if (/^stopped after \d+ (tool calls|inference steps)$/.test(text)) return `${text[0]!.toUpperCase()}${text.slice(1)}, the limit in Settings. Send a message to go on.`;
  if (text === "the context is full") return "The conversation holds all it can. Continue in a new one.";
  if (text === "the model declined") return "The model declined to answer.";
  if (text === "the model ran out of output") return "The model's answer was cut off: it reached its longest output.";
  if (text === "the model gave an invalid call") return "The model asked for a tool in a way that could not be understood. Try again.";
  const failed = /^the model failed: (\w+)(?: \((.*)\))?$/.exec(text);
  if (failed) return failed[2] === "backend_error" || !failed[2] ? "The model did not answer. Check the model in Settings, or try again." : `The model did not answer (${failed[2]}).`;
  return null;
}

const QUESTION: Record<string, string> = {
  workspace__write: "Write this file?",
  workspace__delete: "Delete this file?",
  workspace__read: "Read this file?",
  sandbox__run: "Run this command?",
  sandbox__start: "Start this command in the background?",
};

/** Text as it is, with what would make it read otherwise (direction marks, control characters) spelled out. */
export const plain = (text: string): string => text.replace(/\r(?!\n)|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export const permission = (tool: string): string => QUESTION[tool] ?? `${imperative(tool)}?`;
