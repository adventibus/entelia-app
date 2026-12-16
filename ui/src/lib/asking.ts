// Which conversation a prompt belongs to. The API does not say; it is the one whose open call the
// question is about. If none or several fit it is not guessed: an approval shown under the wrong
// conversation would be given for the wrong reason.
import { working, type Conversation, type SessionPrompt, type State } from "../store/state";
import { asks, outstanding } from "./prompts";

export function conversationOf(s: Pick<State, "conversations">, p: SessionPrompt): Conversation | null {
  const asking = Object.values(s.conversations).filter((c) => c.session === p.session && working(c) && outstanding(c.events).some((call) => asks(call, p)));
  return asking.length === 1 ? asking[0]! : null;
}
