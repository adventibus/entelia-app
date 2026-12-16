import { describe, expect, it } from "vitest";
import { applyEvents, NOTHING, received } from "../lib/stream-text";
import { Unreachable } from "./http";
import { follow, parseEvents, type StreamEvent } from "./stream";

const delta = (id: number, turn: number, n: number, text: string): StreamEvent => ({ id, conversation: "c", turn, n, delta: text });
const end = (id: number, turn: number, n: number): StreamEvent => ({ id, conversation: "c", turn, n, end: true });
const sse = (events: unknown[]) => new Response(events.map((e) => `id: 0\ndata: ${JSON.stringify(e)}\n\n`).join(""));

describe("server-sent events", () => {
  it("parses blocks", () => {
    expect(parseEvents('id: 1\ndata: {"id": 1, "conversation": "c", "turn": 0, "n": 0, "delta": "a\\nb"}\n\nid: 2\r\ndata: {"id": 2, "conversation": "c", "turn": 0, "n": 1, "end": true}\r\n\r\n')).toEqual([
      delta(1, 0, 0, "a\nb"),
      end(2, 0, 1),
    ]);
  });

  async function run(answers: (Response | Error)[]): Promise<{ asked: string[]; got: StreamEvent[] }> {
    const asked: string[] = [];
    const got: StreamEvent[] = [];
    const stop = new AbortController();
    const http = {
      send: async (_m: string, path: string) => {
        asked.push(path.split("?")[1]!);
        const a = answers.shift();
        if (!a) {
          stop.abort(new DOMException("x", "AbortError"));
          throw new DOMException("x", "AbortError");
        }
        if (a instanceof Error) throw a;
        return a;
      },
    };
    await follow(http, "s", (e) => got.push(...e), stop.signal, 1).catch(() => {});
    return { asked, got };
  }

  it("reads on from the last event, and over a gap from where it says", async () => {
    const { asked, got } = await run([sse([delta(0, 0, 0, "a")]), sse([{ id: 1, gap: { from: 1, to: 9 }, next: 9 }, delta(9, 0, 9, "z")]), sse([])]);
    expect(asked).toEqual(["from=0&wait=1", "from=1&wait=1", "from=10&wait=1", "from=10&wait=1"]);
    expect(got).toHaveLength(3);
  });

  it("starts from the beginning when the gateway was restarted and counts anew", async () => {
    const { asked, got } = await run([sse([delta(40, 0, 0, "old")]), new Unreachable(), sse([delta(0, 2, 0, "new")]), sse([])]);
    expect(asked).toEqual(["from=0&wait=1", "from=41&wait=1", "from=0&wait=0", "from=1&wait=1", "from=1&wait=1"]);
    expect(got.map((e) => "delta" in e && e.delta)).toEqual(["old", "new"]);
  });

  it("does not show again what it has when only the connection was lost", async () => {
    const { asked, got } = await run([sse([delta(40, 0, 0, "old")]), new Unreachable(), sse([delta(40, 0, 0, "old")])]);
    expect(asked.at(-1)).toBe("from=41&wait=1");
    expect(got).toHaveLength(1);
  });

  it("ends when the session is gone", async () => {
    await expect(follow({ send: async () => new Response("", { status: 404 }) }, "s", () => {}, new AbortController().signal)).resolves.toBe("gone");
  });
});

describe("streamed text", () => {
  it("keeps one segment for each inference of a turn", () => {
    const live = applyEvents(NOTHING, [delta(0, 4, 0, "I will "), delta(1, 4, 1, "look."), end(2, 4, 2), delta(3, 4, 0, "Done.")]);
    expect(live.turns.get(4)).toEqual([
      { text: "I will look.", ended: true, gap: false },
      { text: "Done.", ended: false, gap: false },
    ]);
  });

  it("counts an inference that only called tools", () => {
    expect(applyEvents(NOTHING, [end(0, 1, 0), delta(1, 1, 0, "x")]).turns.get(1)!.map((s) => s.text)).toEqual(["", "x"]);
  });

  it("starts the text over when the inference was started over", () => {
    const live = applyEvents(NOTHING, [delta(0, 0, 0, "half an ans"), delta(1, 0, 0, "half an answer")]);
    expect(live.turns.get(0)).toEqual([{ text: "half an answer", ended: false, gap: false }]);
  });

  it("marks text with a gap", () => {
    const live = applyEvents(NOTHING, [delta(0, 0, 0, "a"), { id: 1, gap: { from: 1, to: 5 }, next: 5 }, delta(5, 0, 5, "b")]);
    expect(live.turns.get(0)).toEqual([{ text: "ab", ended: false, gap: true }]);
    expect(applyEvents(NOTHING, [delta(7, 0, 3, "later")]).turns.get(0)![0]!.gap).toBe(true);
  });
});

it("keeps the text of each conversation apart, though their turns have the same number", () => {
  const at = (conversation: string, id: number, n: number, text: string): StreamEvent => ({ id, conversation, turn: 0, n, delta: text });
  let live = received({}, "s", [at("a", 0, 0, "Hel"), at("b", 1, 0, "Good "), at("a", 2, 1, "lo"), at("b", 3, 1, "day")]);
  expect(live["s/a"]!.turns.get(0)![0]!.text).toBe("Hello");
  expect(live["s/b"]!.turns.get(0)![0]!.text).toBe("Good day");
  live = received({ ...live, "t/a": live["s/a"]! }, "s", [{ id: 4, gap: { from: 4, to: 9 }, next: 9 }]);
  expect([live["s/a"], live["s/b"], live["t/a"]].map((l) => l!.turns.get(0)![0]!.gap)).toEqual([true, true, false]); // whose it was is not told
});
