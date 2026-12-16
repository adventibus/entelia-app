// Which conversation a prompt belongs to. The API does not say; it is the one whose open call the
// question is about. If none or several fit it is not guessed: an approval shown under the wrong
// conversation would be given for the wrong reason.
import type { ToolCall } from "../api/types";
import { working, type Conversation, type SessionPrompt, type State } from "../store/state";
import { asks, outstanding } from "./prompts";

export function conversationOf(s: Pick<State, "conversations">, p: SessionPrompt): Conversation | null {
  const fit = askingIt(s, p);
  return fit.length === 1 ? fit[0]! : null;
}

/** The conversations with an open call that the question fits; several may ask exactly the same. */
export function askingIt(s: Pick<State, "conversations">, p: SessionPrompt): Conversation[] {
  return Object.values(s.conversations).filter((c) => c.session === p.session && working(c) && outstanding(c.events).some((call) => asks(call, p)));
}

/** The call the prompt is about, if it is the only one that fits. */
export function callOf(s: Pick<State, "conversations">, p: SessionPrompt): ToolCall | null {
  const c = conversationOf(s, p);
  const calls = c ? outstanding(c.events).filter((call) => asks(call, p)) : [];
  return calls.length === 1 ? calls[0]! : null;
}
