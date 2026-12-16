// What went wrong, in words that say what to do about it.
import type { Outcome } from "../api/types";

const REFUSED: Record<string, string> = {
  busy: "The agent has as many messages waiting as it takes. Send this one again when it has answered some.",
  closed: "This conversation has ended.",
  ended: "This session has ended.",
  too_long: "The message is longer than the agent accepts. Shorten it, or put the text in a file.",
  context_full: "The conversation holds all it can. Continue in a new one.",
  unknown_conversation: "The session does not know this conversation any more.",
  unknown_session: "The session is gone.",
  quota: "The session is full of answers that nobody has read yet. Wait a moment and try again; if it stays, end the session in Settings.",
  lanes: "Your session is open in as many tabs and devices as it takes.",
  forbidden: "You are not allowed to do this here.",
  not_authorized: "You are not allowed to do this here.",
  generation_changed: "The system was restored while this was sent. It was not sent.",
  bad_target: "The agent could not be started with these settings.",
  no_files: "This session has no files.",
  not_found: "It does not exist (any more).",
  read_only: "This place is read-only.",
  unavailable: "The file storage did not answer.",
  exists: "Something else is already there.",
  unknown_prompt: "This question is not asked any more.",
  not_responder: "This question is for someone else to answer.",
  too_large: "It is larger than the server takes.",
  bad_request: "The request was not understood.",
};

export function refusal(code: string): string {
  const base = code.split(":", 1)[0]!.trim();
  if (base === "init_failed") return `The agent could not start: ${code.slice(code.indexOf(":") + 1).trim()}`;
  if (base === "out_of_scope") return "This is outside your own folder.";
  return REFUSED[base] ?? `It was refused (${code}).`;
}

export const outcomeError = (out: Outcome): string =>
  "refused" in out ? refusal(String(out.refused)) : "uncertain" in out ? "It may or may not have happened." : "The answer was not understood.";

export const message = (e: unknown): string => (e instanceof Error ? (/^[a-z_]+$/.test(e.message) ? refusal(e.message) : e.message) : String(e));
