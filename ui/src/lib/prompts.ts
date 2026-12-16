// What a prompt asks, by its `kind` alone (user-api.md "Prompts"): only the code that asks sets it. The
// question's words may be the model's and decide nothing, so a question that reads like a request for
// permission is still shown, and answered, as a question.
import type { Prompt, ToolCall, TranscriptEvent } from "../api/types";
import type { Conversation, SessionPrompt, State } from "../store/state";

export type Ask =
  | { kind: "approve"; tool: string; input: unknown; cut: boolean }
  | { kind: "plan"; steps: { tool: string; reason: string }[] }
  /** `url` is null if it is not one to open; `host` is then the address as given. */
  | { kind: "authorize"; service: string; url: string | null; host: string }
  | { kind: "question"; text: string };

export function safeUrl(text: string, schemes = ["https:", "http:", "mailto:"]): string | null {
  try {
    const u = new URL(text);
    return schemes.includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export function readPrompt(p: Pick<Prompt, "kind" | "question" | "tool" | "input" | "cut" | "plan" | "service" | "url">): Ask {
  if (p.kind === "approve" && p.tool !== undefined) return { kind: "approve", tool: p.tool, input: p.input, cut: p.cut === true };
  if (p.kind === "plan" && p.plan) return { kind: "plan", steps: p.plan };
  if (p.kind === "authorize" && p.service !== undefined) {
    const given = p.url ?? "";
    const url = safeUrl(given, ["https:", "http:"]);
    return { kind: "authorize", service: p.service, url, host: url ? new URL(url).host : given };
  }
  return { kind: "question", text: p.question }; // also a kind that this app does not know
}

/** The conversation that asks, or null: the asker named none, or it is not known here. */
export const conversationOf = (s: Pick<State, "conversations">, p: SessionPrompt): Conversation | null =>
  (p.conversation !== null && s.conversations[`${p.session}/${p.conversation}`]) || null;

/** The calls without a result yet. */
export function outstanding(events: TranscriptEvent[]): ToolCall[] {
  const done = new Set(events.flatMap((e) => (e.kind === "result" ? [e.cid] : [])));
  const turn = events.slice(events.findLastIndex((e) => e.kind === "user") + 1);
  if (turn.some((e) => e.kind === "answer")) return [];
  return turn.flatMap((e) => (e.kind === "assistant" ? e.calls.filter((c) => !done.has(c.id)) : []));
}

/** The call of its conversation that a prompt is about, to mark its line as waiting; null if none or
 * several fit. The API does not name the call, so nothing is decided or approved by it. */
export function callOf(events: TranscriptEvent[], p: SessionPrompt): string | null {
  const ask = readPrompt(p);
  const fit = outstanding(events).filter((call) => {
    switch (ask.kind) {
      case "approve":
        return call.name === ask.tool && (ask.cut || same(ask.input, call.input));
      case "plan":
        return call.name === "plan__propose";
      case "authorize":
        return call.name.startsWith(`${ask.service}__`);
      default:
        return call.name === "ui__ask" && call.input.question === ask.text;
    }
  });
  return fit.length === 1 ? fit[0]!.id : null;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [Object.entries(a), b as Record<string, unknown>];
  return x.length === Object.keys(y).length && x.every(([k, v]) => k in y && same(v, y[k]));
}
