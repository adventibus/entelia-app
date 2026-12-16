// Which conversation a prompt belongs to. The API does not say; it is the one whose open call the
// question is about, or the only one at work in the session. Otherwise it is not guessed.
import { working, type Conversation, type SessionPrompt, type State } from "../store/state";
import { asks, outstanding } from "./prompts";

export function conversationOf(s: Pick<State, "conversations">, p: SessionPrompt): Conversation | null {
  const busy = Object.values(s.conversations).filter((c) => c.session === p.session && working(c));
  const asking = busy.filter((c) => outstanding(c.events).some((call) => asks(call, p)));
  if (asking.length === 1) return asking[0]!;
  return busy.length === 1 ? busy[0]! : null;
}
