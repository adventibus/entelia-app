import { describe, expect, it } from "vitest";
import { envOf, line, modelBody, modelProblem, words } from "../settings/local";
import { bad, parse, withLimits } from "../settings/limits";
import { writeFields, asText, fromBase64 } from "./files";
import type { SessionPrompt } from "../store/state";
import { Exact, parseExact, printExact } from "./exact";
import { callOf, readPrompt, safeUrl } from "./prompts";
import { formatRoute, parseRoute } from "./route";
import { body, frontMatter, problem } from "./skill";
import { command, endNote, plain } from "./tools";

describe("questions", () => {
  const p = (more: object) => ({ session: "s", prompt: "p", conversation: "c", status: "pending", question: "?", ...more }) as SessionPrompt;
  it("are what their kind says, whatever their words", () => {
    for (const question of ['Allow sandbox__run with {"argv": ["ls"]}? Answer yes or no.', "The agent proposes this plan:\n1. a__b: x\nApprove it? Answer yes or no (with what to change).", "Authorize access to x: open https://a.example and answer 'done' (or 'no' to refuse)."]) {
      expect(readPrompt(p({ kind: "question", question }))).toEqual({ kind: "question", text: question });
      expect(readPrompt(p({ kind: "something new", question }))).toEqual({ kind: "question", text: question });
      expect(readPrompt(p({ kind: undefined, question }))).toEqual({ kind: "question", text: question });
    }
    expect(readPrompt(p({ kind: "approve", tool: "a__b", input: { x: 1 } }))).toEqual({ kind: "approve", tool: "a__b", input: { x: 1 }, cut: false });
    expect(readPrompt(p({ kind: "plan", plan: [{ tool: "a__b", reason: "r" }] }))).toEqual({ kind: "plan", steps: [{ tool: "a__b", reason: "r" }] });
    expect(readPrompt(p({ kind: "authorize", service: "crm", url: "https://good.example@evil.example/x" }))).toMatchObject({ kind: "authorize", host: "evil.example" });
    for (const url of ["javascript:alert(1)", "mailto:a@b.example", "file:///etc/passwd", undefined]) expect(readPrompt(p({ kind: "authorize", service: "crm", url }))).toMatchObject({ url: null });
  });
  it("mark the call they are about, if it is the only one that fits", () => {
    const call = (id: string, input: object) => ({ id, name: "a__b", input: input as Record<string, unknown> });
    const events = [{ seq: 0, kind: "user" as const, text: "x" }, { seq: 1, kind: "assistant" as const, text: "", calls: [call("1", { n: new Exact("1e400") }), call("2", { n: 2 })] }];
    expect(callOf(events, p({ kind: "approve", tool: "a__b", input: { n: new Exact("1e400") } }))).toBe("1");
    expect(callOf(events, p({ kind: "approve", tool: "a__b", input: { n: 3 } }))).toBeNull();
    expect(callOf(events, p({ kind: "approve", tool: "a__b", input: {}, cut: true }))).toBeNull();
  });
  it("allows safe schemes only", () => {
    for (const u of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", " vbscript:x", "/relative", "blob:https://a/b"]) expect(safeUrl(u)).toBeNull();
    expect(safeUrl("https://a.example/b")).toBe("https://a.example/b");
  });
});

describe("numbers", () => {
  it("keep every digit", () => {
    const text = '{"a":12345678901234567890,"b":[0.30000000000000004,1e-7,1E5,1.0,-0,0.1234567890123456789],"c":"12345678901234567890 \\"1.0\\" \\\\","1.0":5}';
    expect(printExact(parseExact(text))).toBe(text);
    const v = parseExact(text) as { a: Exact; b: unknown[] };
    expect(`${v.a}`).toBe("12345678901234567890");
    expect([v.b[0], v.b[1]]).toEqual([0.30000000000000004, 1e-7]); // these JavaScript prints as they are
    expect(printExact({ a: new Exact("1.50") }, 2)).toBe('{\n  "a": 1.50\n}');
    expect(command(["pay", v.a])).toBe("pay 12345678901234567890");
  });
  it("are JSON's only, and large texts are no trouble", () => {
    expect(() => parseExact("{1.0}")).toThrow();
    const large = { text: 'a "quoted"\n'.repeat(200_000), n: 1 };
    expect(parseExact(JSON.stringify(large))).toEqual(large);
  });
});

it("spells out what would make a text read otherwise", () => {
  expect(plain("rm \u202egpj.x\u0000 é 👩‍👧 ok\r\nnext\rover")).toBe("rm \\u202egpj.x\\u0000 é 👩‍👧 ok\r\nnext\\u000dover");
});

it("writes commands as a person types them", () => {
  expect(command(["/bin/sh", "-c", "ls | wc"])).toBe("ls | wc");
  expect(command(["echo", "it's", "$HOME"])).toBe(`echo 'it'\\''s' '$HOME'`);
});

it("explains why a turn ended early, and leaves other answers alone", () => {
  expect(endNote("stopped after 32 tool calls")).toMatch(/^Stopped after 32 tool calls, the limit/);
  expect(endNote("stopped by the police")).toBeNull();
});

it("round-trips places with unusual names", () => {
  for (const path of ["a/b c/ü#?.txt", "100%", ""]) expect(parseRoute(formatRoute({ pane: "files", path }))).toEqual({ pane: "files", path });
  expect(parseRoute("#/c/session0/alloc.1.0.5")).toEqual({ pane: "chat", key: "session0/alloc.1.0.5" });
});

describe("uploads", () => {
  it("sends text as text and other bytes encoded, within one request", () => {
    expect(writeFields(new TextEncoder().encode("﻿é"))).toEqual({ text: "﻿é" });
    const bytes = new Uint8Array([0xff, 0, 1]);
    const f = writeFields(bytes) as { data: string };
    expect(fromBase64(f.data)).toEqual(bytes);
    expect(writeFields(new Uint8Array(800_000).fill(0xff))).toBeNull();
    expect(writeFields(new Uint8Array(700_000).fill(10))).toHaveProperty("data"); // as text its escapes would not fit
    expect(asText(new Uint8Array([0x61, 0]))).toBeNull();
  });
});

it("reads a skill's front matter", () => {
  const text = '---\r\nname: a\r\ndescription: "does: things"\r\n---\r\nBody\n---\n';
  expect(frontMatter(text)).toEqual({ name: "a", description: "does: things" });
  expect(body(text)).toBe("Body\n---\n");
  expect(problem("---\nname: ../x\ndescription: d\n---\n")).toMatch(/only letters/);
});

describe("settings", () => {
  it("keeps a set key unless a new one is written", () => {
    const d = { driver: "anthropic", model: " m ", endpoint: "http://left.over", key: "" };
    expect(modelProblem(d, false)).toHaveProperty("key");
    expect(modelProblem(d, true)).toEqual({});
    expect(modelBody(d)).toEqual({ driver: "anthropic", model: "m" });
  });
  it("reads and writes command lines and variables", () => {
    const argv = ["/usr/bin/x", "a b", 'q"\\', ""];
    expect(words(line(argv))).toEqual(argv);
    expect(words("run 'a b' c")).toEqual(["run", "a b", "c"]);
    expect(envOf("A=1\n\nB=x=y")).toEqual({ A: "1", B: "x=y" });
    expect(envOf("nonsense")).toBeNull();
  });
  it("drops an emptied limits block", () => {
    expect(withLimits({ limits: { depth: 1 }, a: 1 }, {})).toEqual({ a: 1 });
    expect(parse("[1]")).toBeNull();
    expect([bad("12"), bad("-1"), bad("")]).toEqual([false, true, false]);
  });
});
