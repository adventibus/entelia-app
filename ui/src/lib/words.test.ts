import { describe, expect, it } from "vitest";
import { envOf, line, modelBody, modelProblem, words } from "../settings/local";
import { bad, parse, withLimits } from "../settings/limits";
import { writeFields, asText, fromBase64 } from "./files";
import { readPrompt, safeUrl } from "./prompts";
import { formatRoute, parseRoute } from "./route";
import { body, frontMatter, problem } from "./skill";
import { command, endNote } from "./tools";

describe("questions", () => {
  it("reads the Agent's own", () => {
    expect(readPrompt('Allow workspace__write with {"path": "/a", "text": "Really? Answer yes or no."}? Answer yes or no.')).toMatchObject({ kind: "approval", tool: "workspace__write", input: { path: "/a", text: "Really? Answer yes or no." } });
    expect(readPrompt('Allow x__y with {"a": tru? Answer yes or no.')).toMatchObject({ kind: "approval", input: null, raw: '{"a": tru' });
    expect(readPrompt("The agent proposes this plan:\n1. a__b: first\nand more\n2. c__d: second\nApprove it? Answer yes or no (with what to change).")).toEqual({ kind: "plan", steps: [{ tool: "a__b", why: "first\nand more" }, { tool: "c__d", why: "second" }] });
    expect(readPrompt("Allow me to ask?")).toEqual({ kind: "question", text: "Allow me to ask?" });
  });
  it("allows safe schemes only", () => {
    for (const u of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", " vbscript:x", "/relative", "blob:https://a/b"]) expect(safeUrl(u)).toBeNull();
    expect(safeUrl("https://a.example/b")).toBe("https://a.example/b");
  });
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
