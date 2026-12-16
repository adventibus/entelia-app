// The agent limits a person may set in <home>/settings.json, read when a conversation is opened
// (user-api.md "Settings"). The defaults are entelia_agent.harness.LIMITS.
import { parseExact } from "../lib/exact";

export interface Limit {
  key: string;
  label: string;
  hint: string;
  default: number;
}

export const LIMITS: Limit[] = [
  { key: "turn_tool_calls", label: "Tool calls per message", hint: "The agent stops and says so when it has used this many.", default: 32 },
  { key: "turn_inferences", label: "Thinking steps per message", hint: "How many times the model is asked for one message.", default: 40 },
  { key: "parallel_calls", label: "Tools at once", hint: "Tool calls that may run at the same time.", default: 4 },
  { key: "subagents", label: "Subagents at once", hint: "How many helpers the agent may have working.", default: 2 },
  { key: "depth", label: "Subagent levels", hint: "0 turns subagents off. 1 lets the agent have them.", default: 1 },
  { key: "inbox", label: "Messages waiting", hint: "Follow-ups it takes while it works.", default: 8 },
  { key: "message_chars", label: "Longest message", hint: "In characters.", default: 16000 },
  { key: "result_chars", label: "Tool result kept in view", hint: "Characters of each result the model sees.", default: 4000 },
  { key: "context_chars", label: "Conversation kept in view", hint: "Characters of it the model sees before older parts are summarized.", default: 24000 },
  { key: "request_chars", label: "Largest request to the model", hint: "In characters, with instructions, tools and the answer's share.", default: 64000 },
];

/** The file takes at most this many characters (entelia_session.user.SETTINGS_MAX). */
export const SETTINGS_MAX = 4096;

export type Doc = Record<string, unknown> & { limits?: Record<string, unknown> };

export function parse(text: string): Doc | null {
  try {
    const v = parseExact(text); // what else it holds is written back as it was
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Doc) : null;
  } catch {
    return null;
  }
}

/** The document with `values` ("" for the default); what else it holds stays. */
export function withLimits(doc: Doc, values: Record<string, string>): Doc {
  const limits: Record<string, unknown> = { ...(typeof doc.limits === "object" ? doc.limits : {}) };
  for (const l of LIMITS) {
    const v = values[l.key]?.trim() ?? "";
    if (v === "") delete limits[l.key];
    else limits[l.key] = Number(v);
  }
  const { limits: _, ...rest } = doc;
  return Object.keys(limits).length ? { ...rest, limits } : rest;
}

export const bad = (v: string): boolean => v.trim() !== "" && !/^\d{1,9}$/.test(v.trim());
