// What went wrong, in words that say what to do about it.
import type { Outcome } from "../api/types";
import { size } from "../lib/files";

const REFUSED: Record<string, string> = {
  busy: "The agent has as many messages waiting as it takes. Send this one again when it has answered some.",
  closed: "This conversation has ended.",
  ended: "This session has ended.",
  too_long: "The message is longer than the agent accepts. Shorten it, or put the text in a file.",
  context_full: "The conversation holds all it can. Continue in a new one.",
  unknown_conversation: "The session does not know this conversation any more.",
  unknown_session: "The session is gone.",
  quota: "The session has no room for it now: it holds earlier work until that is finished and read. Nothing was done. Try again in a moment.",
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
  too_large: "It is larger than one request takes. Nothing was done.",
  result_too_large: "The answer is larger than can be given back.",
  result_too_deep: "The answer is nested too deep to be given back.",
  too_many_uploads: "Too many uploads are not finished. Cancel or finish another one, then try again. One that nobody continues goes after a day.",
  conflict: "The parts that were sent do not fit this file. The upload was given up: try again.",
  beyond_size: "The parts that were sent do not fit this file. The upload was given up: try again.",
  not_a_file: "A folder of this name is here, or something on the way to it is not a folder.",
  not_supported: "The storage here takes no file this large.",
  bad_request: "The request was not understood.",
};

/** The session's own words that it was done, or may have been, and that its answer is lost. */
export const UNKEPT = "result_too_large";
export const unkept = (out: Outcome | undefined, own: boolean | undefined): boolean => Boolean(own && out && "refused" in out && out.refused === UNKEPT);

/** `max`: the bytes one request may have, when the answer says so. */
export function refusal(code: string, max?: number): string {
  const base = code.split(":", 1)[0]!.trim();
  if (base === "too_large" && max !== undefined) return `It is larger than one request takes (${size(max)}). Nothing was done.`;
  const file = /^too_large: (\d+) bytes, at most (\d+) in one file/.exec(code);
  if (file) return `Not sent: it is ${size(Number(file[1]))}, and this server takes files of up to ${size(Number(file[2]))}.`;
  if (code.startsWith("quota:")) return "The uploads that are not finished take all the room there is for them. Cancel or finish another one, then try again. One that nobody continues goes after a day.";
  if (base === "too_large" && code.endsWith("names in one directory")) return "This folder holds more than can be listed.";
  if (base === "init_failed") return `The agent could not start: ${code.slice(code.indexOf(":") + 1).trim()}`;
  if (base === "out_of_scope") return "This is outside your own folder.";
  return REFUSED[base] ?? `It was refused (${code}).`;
}

export const outcomeError = (out: Outcome, own?: boolean): string =>
  unkept(out, own)
    ? "It may have been done: its answer was too large to keep. Look before doing it again."
    : "refused" in out ? refusal(String(out.refused)) : "uncertain" in out ? "It may or may not have happened." : "The answer was not understood.";

export const message = (e: unknown): string => (e instanceof Error ? (/^[a-z_]+$/.test(e.message) ? refusal(e.message) : e.message) : String(e));
