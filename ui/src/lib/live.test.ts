import { describe, expect, it } from "vitest";
import type { Conversation, SessionPrompt } from "../store/state";
import { liveFor, received } from "./live";
import { NOTHING } from "./stream-text";

const conv = (id: string, events: object[], more: object = {}) =>
  ({ key: `s/${id}`, session: "s", id, closed: false, sends: [], idleAt: null, events: events.map((e, seq) => ({ seq, ...e })), ...more }) as unknown as Conversation;
const asking = conv("a", [{ kind: "user", text: "x" }, { kind: "assistant", text: "", calls: [{ id: "c", name: "ui__ask", input: { question: "Which?" } }] }]);
const fresh = conv("b", [{ kind: "user", text: "y" }]);
const state = (cs: Conversation[], prompts: SessionPrompt[] = [], live = NOTHING) => ({ live: { s: live }, conversations: Object.fromEntries(cs.map((c) => [c.key, c])), prompts });
const question = { session: "s", prompt: "p", question: "Which?", status: "pending" } as unknown as SessionPrompt;
const text = [{ id: 0, turn: 0, n: 0, delta: "Hello" }];

describe("whose streamed text it is", () => {
  it("is shown although another conversation waits for the person", () => {
    const s = state([asking, fresh], [question]);
    const live = received(s, "s", text);
    expect(liveFor({ ...s, live: { s: live } }, fresh).turns.get(0)?.[0]?.text).toBe("Hello");
    expect(liveFor({ ...s, live: { s: live } }, asking)).toBe(NOTHING);
  });

  it("is shown although several others wait with the same question", () => {
    const twin = { ...asking, key: "s/a2", id: "a2" };
    const s = state([asking, twin, fresh], [question, { ...question, prompt: "p2" }]);
    expect(liveFor({ ...s, live: { s: received(s, "s", text) } }, fresh).turns.get(0)?.[0]?.text).toBe("Hello");
  });

  it("is not shown for either of two that may be writing the same turn, also after one has ended", () => {
    const other = conv("a", [{ kind: "user", text: "x" }]);
    const s = state([other, fresh]);
    const live = received(s, "s", text);
    expect(liveFor({ ...s, live: { s: live } }, fresh)).toBe(NOTHING);
    const ended = state([conv("a", [{ kind: "user", text: "x" }, { kind: "answer", text: "z" }]), fresh], [], live);
    expect(liveFor(ended, fresh)).toBe(NOTHING);
  });

  it("is told apart by the turn when the turns differ", () => {
    const later = conv("a", [{ kind: "user", text: "1" }, { kind: "answer", text: "2" }, { kind: "user", text: "3" }]);
    const s = state([later, fresh]);
    const live = received(s, "s", [...text, { id: 1, turn: 2, n: 0, delta: "Third" }]);
    expect(liveFor({ ...s, live: { s: live } }, fresh).turns.get(0)?.[0]?.text).toBe("Hello");
    expect(liveFor({ ...s, live: { s: live } }, later).turns.get(2)?.[0]?.text).toBe("Third");
  });
});
