// A prompt's question is text (the API gives it no kind). The Agent's own questions have fixed words
// (entelia_agent.harness.call_question, plan_question; invocation.ask_authorization); any other is a
// question of the model's, answered in free text.
import type { Prompt, ToolCall, TranscriptEvent } from "../api/types";

export type Ask =
  | { kind: "approval"; tool: string; input: Record<string, unknown> | null; raw: string }
  | { kind: "plan"; steps: { tool: string; why: string }[] }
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

export function readPrompt(question: string): Ask {
  let m = /^Allow (\S+) with ([\s\S]*)\? Answer yes or no\.$/.exec(question);
  if (m) {
    let input: Record<string, unknown> | null = null;
    try {
      const v: unknown = JSON.parse(m[2]!);
      if (typeof v === "object" && v !== null && !Array.isArray(v) && !("truncated" in v && "chars" in v)) input = v as Record<string, unknown>;
    } catch {
      // shown as it is
    }
    return { kind: "approval", tool: m[1]!, input, raw: m[2]! };
  }
  m = /^The agent proposes this plan:\n([\s\S]*)\nApprove it\? Answer yes or no \(with what to change\)\.$/.exec(question);
  if (m) {
    const steps: { tool: string; why: string }[] = [];
    for (const line of m[1]!.split("\n")) {
      const s = /^\d+\. ([^\s:]+): (.*)$/.exec(line);
      if (s) steps.push({ tool: s[1]!, why: s[2]! });
      else if (steps.length) steps[steps.length - 1]!.why += `\n${line}`;
    }
    return { kind: "plan", steps };
  }
  m = /^Authorize access to (\S+): open (\S+) and answer 'done' \(or 'no' to refuse\)\.$/.exec(question);
  if (m) {
    const url = safeUrl(m[2]!, ["https:", "http:"]);
    return { kind: "authorize", service: m[1]!, url, host: url ? new URL(url).host : m[2]! };
  }
  return { kind: "question", text: question };
}

/** The calls without a result yet. */
export function outstanding(events: TranscriptEvent[]): ToolCall[] {
  const done = new Set(events.flatMap((e) => (e.kind === "result" ? [e.cid] : [])));
  const turn = events.slice(events.findLastIndex((e) => e.kind === "user") + 1);
  if (turn.some((e) => e.kind === "answer")) return [];
  return turn.flatMap((e) => (e.kind === "assistant" ? e.calls.filter((c) => !done.has(c.id)) : []));
}

/** A step's reason that the Agent shortened (by the length of its JSON, so soon for non-Latin text): the
 * question then has the shortened value as Python writes it. */
export const shortened = (why: string): boolean => why.startsWith("{'truncated': ");

/** Whether `call` is what the prompt is about. The API does not say which conversation asks. */
export function asks(call: ToolCall, p: Pick<Prompt, "question">): boolean {
  const ask = readPrompt(p.question);
  if (ask.kind === "approval") return call.name === ask.tool && (ask.input === null || same(ask.input, call.input));
  if (ask.kind === "plan") {
    const steps = call.input.steps;
    return call.name === "plan__propose" && Array.isArray(steps) && steps.length === ask.steps.length && steps.every((s: { tool?: unknown; why?: unknown }, i) => {
      const { tool, why } = ask.steps[i]!;
      const said = typeof s?.why === "string" ? s.why : "";
      return s?.tool === tool && (said === why || shortened(why));
    });
  }
  if (ask.kind === "authorize") return call.name.startsWith(`${ask.service}__`);
  return call.name === "ui__ask" && call.input.question === p.question;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [Object.entries(a), b as Record<string, unknown>];
  return x.length === Object.keys(y).length && x.every(([k, v]) => k in y && same(v, y[k]));
}
