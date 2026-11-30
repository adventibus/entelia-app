import { expect, test } from "vitest";
import { SseParser } from "./sse";

test("messages split across chunks, comments and keep-alives skipped", () => {
  const p = new SseParser();
  expect(p.push(": keep-alive\n\nid: 7\nevent: step.pending\nda")).toEqual([]);
  expect(p.push('ta: {"seq":7}\n')).toEqual([]);
  expect(p.push("\nid: 8\ndata: a\ndata: b\n\n")).toEqual([
    { id: "7", event: "step.pending", data: '{"seq":7}' },
    { id: "8", event: null, data: "a\nb" },
  ]);
});

test("CRLF line ends, even split between chunks", () => {
  const p = new SseParser();
  expect(p.push("id: 1\r")).toEqual([]);
  expect(p.push("\ndata: x\r\n\r\n")).toEqual([{ id: "1", event: null, data: "x" }]);
});
