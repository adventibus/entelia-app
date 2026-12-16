// Actions whose outcome is not known (user-api.md "Uncertain effects"): what each was, in words.
import type { AbandonedEffect, UncertainEffect } from "../api/types";
import { imperative, permission } from "./tools";

export interface Action {
  /** As one would ask for it: "Run", "Use say (echo)". */
  title: string;
  /** What it was asked to do; null if the session had no room to keep it. */
  input: unknown;
  /** Only the beginning of it was kept. */
  cut: boolean;
}

export function actionOf(e: Pick<UncertainEffect, "tool" | "req">): Action {
  if (e.req === null || e.req === undefined) return { title: `Use ${e.tool}`, input: null, cut: false };
  if (typeof e.req.truncated === "string" && typeof e.req.chars !== "undefined") return { title: `Use ${e.tool}`, input: e.req.truncated, cut: true };
  const { op, operation, input, cred: _reference, ...rest } = e.req as Record<string, unknown>;
  // a tool server's call names its operation and carries the input of it
  if (typeof operation === "string") return { title: imperative(`${e.tool}__${operation}`), input: input ?? {}, cut: false };
  const name = `${e.tool}__${String(op ?? "")}`;
  return { title: permission(name).replace(/\?$/, ""), input: rest, cut: false };
}

/** Why the person's word was not accepted, and what they can do. */
const REFUSED: Record<string, string> = {
  may_still_complete: "Not accepted: nothing shows that this action has ended, so it could still happen. Try again later, or say that it happened if that is what you see.",
  evidence_required: "One more thing is needed: nothing of the action runs any more, but it may have changed something before. Look, write below what you looked at, and choose again.",
  contradicted: "Not accepted: the service itself says otherwise. Look again.",
  already_resolved: "This was answered before. The first answer stands.",
  unknown_effect: "The system does not hold this as open any more.",
  closed: "Its conversation has ended, so it cannot be settled here.",
  no_service: "Its conversation does not have this tool any more, so it cannot be settled here.",
  unknown_call: "The record of actions has no such call of this conversation.",
  not_uncertain: "The record of actions does not hold this one as uncertain.",
  forbidden: "You are not allowed to settle this.",
  ended: "Its session has ended, so it cannot be settled here.",
};
export const effectRefusal = (code: string): string | null => REFUSED[code.split(":", 1)[0]!.trim()] ?? null;

export const FATE: Record<AbandonedEffect["effect"], string> = {
  finished: "It was carried out.",
  failed: "It was tried and failed.",
  running: "It may still be running.",
  unknown: "Whether it was carried out is not known.",
  none: "Nothing of it was carried out.",
};
