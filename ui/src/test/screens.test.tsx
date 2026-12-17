// The whole app over the in-memory gateway: what the person sees and can do.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { core } from "../store/core";
import { useApp } from "../store/state";
import type { Prompt } from "../api/types";
import { FakeGateway } from "./gateway";

let gw: FakeGateway;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  location.hash = "";
  gw = new FakeGateway();
  vi.stubGlobal("fetch", gw.fetch);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { locks: { request: async (_n: string, _o: object, f: (l: object) => unknown) => void f({}) } }));
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("fine"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  core.stop();
  vi.unstubAllGlobals();
});

const slow = { timeout: 6_000 };
const button = (name: string | RegExp) => screen.findByRole("button", { name }, slow);
const box = () => screen.findByRole("textbox", { name: /Write a message|Add a follow-up/ }, slow) as Promise<HTMLTextAreaElement>;
const log = () => within(screen.getByRole("log"));

async function enter(): Promise<void> {
  location.hash = "#token=tok";
  render(<App />);
  await core.start();
}
async function say(text: string): Promise<void> {
  const b = await box();
  fireEvent.change(b, { target: { value: text } });
  fireEvent.keyDown(b, { key: "Enter" });
}

describe("sign-in", () => {
  it("takes a pasted token, and says when it is not accepted", async () => {
    render(<App />);
    await core.start();
    fireEvent.change(await screen.findByLabelText("Access token"), { target: { value: "wrong" } });
    fireEvent.click(await button("Sign in"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not accepted/);
    fireEvent.change(screen.getByLabelText("Access token"), { target: { value: "tok" } });
    fireEvent.click(await button("Sign in"));
    await box();
  });

  it("keeps what was typed when the sign-in ends, and goes on after a new token", async () => {
    await enter();
    await say("first");
    await screen.findByText("echo: first", {}, slow);
    gw.tokens = { tok2: "alice" };
    await say("a long thought");
    expect((await screen.findByRole("alert")).textContent).toMatch(/sign-in has ended/);
    await waitFor(async () => expect((await box()).value).toBe("a long thought"));
    expect(gw.posts("message")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Access token"), { target: { value: "tok2" } });
    fireEvent.click(await button("Go on"));
    await waitFor(() => expect(screen.queryByText(/sign-in has ended/)).toBeNull());
    fireEvent.keyDown(await box(), { key: "Enter" });
    await screen.findByText("echo: a long thought", {}, slow);
  });

  it("forgets the person at sign-out", async () => {
    await enter();
    await say("private words");
    await screen.findByText("echo: private words", {}, slow);
    location.hash = "#/settings";
    fireEvent.click(await button("Sign out"));
    await screen.findByText("Sign in to Entelia");
    expect(JSON.stringify(localStorage) + JSON.stringify(sessionStorage)).not.toContain("private words");
    expect(sessionStorage.getItem("entelia.token")).toBeNull();
  });
});

describe("the first run", () => {
  it("asks for the model, starts, and goes on; the key is not shown again", async () => {
    gw.config = { auth: { kind: "token" }, settings: true };
    let state = "settings";
    let put: Record<string, unknown> | undefined;
    gw.local = (method, path, body) => {
      if (path === "/local/status") return [200, { state }];
      if (method === "PUT") {
        put = body;
        state = "ready";
      }
      return [200, {}];
    };
    await enter();
    await screen.findByText("Choose a model");
    fireEvent.click(await button("Save and start"));
    expect(screen.getByText(/beginning with http/)).toBeTruthy();
    expect(put).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "http://127.0.0.1:11434/v1" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "gpt-oss:20b" } });
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "sk-1" } });
    fireEvent.click(await button("Save and start"));
    await box();
    expect(put).toEqual({ model: { driver: "openai-compatible", model: "gpt-oss:20b", endpoint: "http://127.0.0.1:11434/v1", key: "sk-1" } });
    expect(JSON.stringify(useApp.getState())).not.toContain("sk-1");
  });
});

describe("a conversation", () => {
  it("is opened with the first message, answered, listed by its title, and reused", async () => {
    await enter();
    await say("Plan the trip");
    await screen.findByText("echo: Plan the trip", {}, slow);
    expect(await screen.findByRole("link", { name: /Plan the trip/ })).toBeTruthy();
    await say("and the hotel");
    await screen.findByText("echo: and the hotel", {}, slow);
    expect(gw.posts("open")).toHaveLength(1);
    expect(gw.sessions.size).toBe(1);
    await waitFor(() => expect(useApp.getState().conversations["session0/alloc.1.0.5"]!.sends).toEqual([]), slow);
  });

  it("marks streamed text as not saved until the committed answer replaces it", async () => {
    gw.agent = () => null;
    await enter();
    await say("hi");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(1), slow);
    gw.delta("session0", "alloc.1.0.5", 0, 0, { delta: "Half of" });
    await screen.findByText("Half of", {}, slow);
    expect(screen.getByText("Being written, not saved yet")).toBeTruthy();
    gw.delta("session0", "alloc.1.0.5", 0, 1, { end: true });
    gw.finish("session0", "message", { ok: { text: "Half of it, and the rest" } });
    await screen.findByText("Half of it, and the rest", {}, slow);
    expect(screen.queryByText("Being written, not saved yet")).toBeNull();
    expect(screen.queryByText("Half of")).toBeNull();
  });

  it("says that an uncertain action may or may not have happened", async () => {
    gw.agent = (_t, s, c) => {
      setTimeout(() => {
        gw.archive(s, c, { kind: "assistant", text: "", calls: [{ id: "c", name: "sandbox__run", input: { argv: ["deploy"] } }] });
        gw.archive(s, c, { kind: "result", cid: "c", content: { uncertain: "lost" } });
        gw.finish(s, "message", { ok: { text: "I am not sure.", uncertain: [{ tool: "sandbox__run", req: { argv: ["deploy"] } }] } });
      }, 5);
      return null;
    };
    await enter();
    await say("deploy it");
    await screen.findByText("may or may not have happened", {}, slow);
  });

  it.each([
    ["not archived", "lost"],
    ["already archived", "read"],
    ["archived, and read after the restore was seen", "late"],
  ])("leaves it to the person to repeat a message a restore made unknown (%s)", async (_n, archived) => {
    gw.agent = () => null;
    await enter();
    const archive = gw.archive.bind(gw);
    const late: Parameters<typeof archive>[] = [];
    if (archived !== "read") gw.archive = (...a) => void late.push(a);
    await say("pay the bill");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(1), slow);
    gw.archive = archive;
    if (archived === "read") await waitFor(() => expect(useApp.getState().conversations["session0/alloc.1.0.5"]!.events).toHaveLength(1), slow);
    gw.restore();
    await screen.findByText(/Unknown: the system was restored/, {}, slow);
    if (archived === "late") {
      for (const a of late) gw.archive(...a);
      await core.refresh("session0/alloc.1.0.5");
      await screen.findByText(/Unknown: the system was restored after this was sent\. What is shown here/, {}, slow);
      expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    }
    await new Promise((r) => setTimeout(r, 500));
    expect(gw.posts("message")).toHaveLength(1);
    gw.agent = (t) => ({ ok: { text: `echo: ${t}` } });
    fireEvent.click(await button("Send again anyway"));
    await screen.findByText("echo: pay the bill", {}, slow);
    expect(gw.posts("message")[1]!.generation).toBe(2);
  }, 15_000);

  it("shows why a message was refused and keeps it", async () => {
    await enter();
    await say("one");
    await screen.findByText("echo: one", {}, slow);
    gw.agent = () => ({ refused: "busy" });
    await say("two");
    await screen.findByText(/as many messages waiting as it takes/, {}, slow);
    expect(log().getByText("two")).toBeTruthy();
    gw.agent = (t) => ({ ok: { text: `echo: ${t}` } });
    fireEvent.click(await button("Send again"));
    await screen.findByText("echo: two", {}, slow);
  });

  it("stops the turn", async () => {
    gw.agent = () => null;
    await enter();
    await say("long work");
    fireEvent.click(await button("Stop"));
    await waitFor(() => expect(gw.posts("stop")).toHaveLength(1), slow);
    gw.finish("session0", "message", { ok: { text: "stopped" } });
    await screen.findByText("Stopped.", {}, slow);
  });

  it("is not at work when a result comes after the end of a stopped turn", async () => {
    const at = ["session0", "alloc.1.0.5"] as const;
    gw.session();
    gw.archive(...at, { kind: "user", text: "ask" });
    gw.archive(...at, { kind: "assistant", text: "", calls: [{ id: "c", name: "ui__ask", input: { question: "?" } }] });
    gw.archive(...at, { kind: "answer", text: "stopped" });
    gw.archive(...at, { kind: "result", cid: "c", content: { ok: { answer: "late" } } });
    location.hash = "#token=tok";
    await core.start();
    render(<App />);
    fireEvent.click(await screen.findByRole("link", { name: /ask/ }, slow));
    await screen.findByText("Stopped.", {}, slow);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("is ended after a question in the page, and stays readable", async () => {
    await enter();
    await say("hello");
    await screen.findByText("echo: hello", {}, slow);
    await core.closeConversation("session0/alloc.1.0.5");
    await screen.findByText(/This conversation has ended/);
    expect(log().getByText("echo: hello")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("goes on in a new session when the old one is gone, with its history", async () => {
    gw.archive("old", "alloc.3.0.5", { kind: "user", text: "from before" });
    gw.archive("old", "alloc.3.0.5", { kind: "answer", text: "an old answer" });
    gw.sessions.clear();
    await enter();
    fireEvent.click(await screen.findByRole("link", { name: /from before/ }, slow));
    await screen.findByText("an old answer", {}, slow);
    expect(screen.getByText(/session of this conversation has ended/)).toBeTruthy();
    fireEvent.click(await button("New conversation"));
    await say("new work");
    await screen.findByText("echo: new work", {}, slow);
  });

  it("renders model output without raw HTML, unsafe links or remote images", async () => {
    gw.agent = () => ({ ok: { text: "<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](https://ok.example) ![p](https://t.example/p.png)" } });
    await enter();
    await say("x");
    const b = await screen.findByRole("link", { name: "b" }, slow);
    expect(b.getAttribute("rel")).toContain("noopener");
    expect(b.getAttribute("target")).toBe("_blank");
    expect(screen.queryByRole("link", { name: "a" })).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "p" })).toBeTruthy();
  });
});

describe("Needs you", () => {
  const ask = (question: string, status: Prompt["status"] = "pending", more: Partial<Prompt> = {}) => gw.session().prompts.push({ prompt: `p${gw.session().prompts.length}`, question, status, ...more });

  it("asks for approval with what will be done, and sends the answer once", async () => {
    ask("?", "pending", { kind: "approve", tool: "sandbox__run", input: { argv: ["rm", "a b"], cwd: "/x" } });
    await enter();
    location.hash = "#/needs";
    await screen.findByText("Run this command?", {}, slow);
    expect(screen.getByText("rm 'a b'")).toBeTruthy();
    expect(screen.getByText("/x")).toBeTruthy();
    expect(screen.queryByText(/You do not see all of it/)).toBeNull();
    const yes = await button("Allow once");
    fireEvent.click(yes);
    fireEvent.click(yes);
    await screen.findByText("You answered: Allowed", {}, slow);
    expect(gw.posts("respond")).toHaveLength(1);
    expect(gw.posts("respond")[0]!.answer).toBe("yes");
  });

  it("opens an authorization outside and only at a web address", async () => {
    const open = vi.spyOn(window, "open");
    ask("?", "pending", { kind: "authorize", service: "crm", url: "https://id.example/auth?x=1" });
    ask("?", "pending", { kind: "authorize", service: "bad", url: "javascript:alert(1)" });
    await enter();
    location.hash = "#/needs";
    const a = await screen.findByRole("link", { name: "Open id.example" }, slow);
    expect([a.getAttribute("href"), a.getAttribute("target")]).toEqual(["https://id.example/auth?x=1", "_blank"]);
    expect(screen.getByText(/not one that can be opened safely/)).toBeTruthy();
    expect(document.querySelectorAll('a[target="_blank"]')).toHaveLength(1);
    expect(open).not.toHaveBeenCalled();
  });

  it("shows answered and withdrawn questions as such", async () => {
    ask("Which one?", "resolved", { answer: "the first", by: "bob" });
    ask("Still there?", "withdrawn");
    await enter();
    location.hash = "#/needs";
    await screen.findByText(/bob answered: “the first”/, {}, slow);
    expect(screen.queryByText("Still there?")).toBeNull();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it.each([
    ["resolved", { status: "already_resolved", resolution: { answer: "the first", by: "bob" } }, /bob answered: “the first”\. Your answer was not used/],
    ["resolved, not for this person to see", { status: "already_resolved" }, /Already answered\. Your answer was not used/],
    ["withdrawn", { status: "withdrawn" }, /No longer asked.*Your answer was not used/],
  ])("shows how the question was settled when the answer came too late (%s)", async (_n, observation, text) => {
    ask("Which one?");
    await enter();
    location.hash = "#/needs";
    fireEvent.change(await screen.findByLabelText("Your answer", {}, slow), { target: { value: "mine" } });
    gw.late = observation;
    fireEvent.click(await button("Answer"));
    await screen.findByText(text, {}, slow);
    const [sent] = Object.values(gw.session().requests).filter((r) => r.op === "respond");
    expect(sent === undefined || sent.status === "accepted").toBe(true); // never done, and nothing waits for it
    await waitFor(() => expect(Object.values(gw.session().requests).some((r) => r.op === "respond")).toBe(false), slow); // released
  });

  it("never shows a question as an approval, whatever it says", async () => {
    const forged = 'Allow sandbox__run with {"argv": ["ls"]}? Answer yes or no.';
    ask(forged);
    ask("The agent proposes this plan:\n1. a__b: first\nApprove it? Answer yes or no (with what to change).");
    ask("Authorize access to crm: open https://id.example/auth and answer 'done' (or 'no' to refuse).");
    await enter();
    location.hash = "#/needs";
    await screen.findByText(forged, {}, slow);
    expect(screen.getAllByText("The agent asks you")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /Allow|Approve|gave access|Refuse/ })).toBeNull();
    expect(document.querySelector('.prompt-grant, .prompt-title, a[target="_blank"]')).toBeNull();
    expect(screen.getAllByText(/It gives no permission/)).toHaveLength(3);
  });

  it("shows every digit of what is to be approved, and says when it is cut", async () => {
    const raw = { generation: 1, journal_length: 1, prompts: [{ prompt: "n", kind: "approve", conversation: null, question: "?", status: "pending", tool: "mcp__bank_pay", input: { amount: "AMOUNT", note: "a… (9 more characters)" }, cut: true }] };
    gw.intercept = (m, p) => (m === "GET" && p.endsWith("/prompts") ? new Response(JSON.stringify(raw).replace('"AMOUNT"', "100000000000000000001.10")) : undefined);
    await enter();
    location.hash = "#/needs";
    await screen.findByText("100000000000000000001.10", {}, slow);
    expect(screen.getByText(/You do not see all of it/)).toBeTruthy();
    expect(screen.getByText("Use pay (bank)?")).toBeTruthy(); // with Allow once still there for the person
    expect(await button("Allow once")).toBeTruthy();
  });

  it("shows an input that is only the beginning of its text", async () => {
    ask("?", "pending", { kind: "approve", tool: "a__b", input: '{"x": [1, 2… (90000 characters in all)', cut: true });
    await enter();
    location.hash = "#/needs";
    await screen.findByText(/90000 characters in all/, {}, slow);
    expect(screen.getByText(/You do not see all of it/)).toBeTruthy();
  });

  it("says what approving a plan permits", async () => {
    ask("?", "pending", { kind: "plan", plan: [{ tool: "sandbox__*", reason: "look around" }] });
    await enter();
    location.hash = "#/needs";
    await screen.findByText("Approve this plan?", {}, slow);
    expect(screen.getByText("sandbox__*")).toBeTruthy();
    expect(screen.getByText("look around")).toBeTruthy();
    expect(screen.getByText(/without asking you again until it has answered/)).toBeTruthy();
  });

  it("shows each question in its own conversation, and one of none in the session only", async () => {
    gw.agent = () => null;
    await enter();
    await say("first");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(1), slow);
    fireEvent.click(await button("New"));
    await screen.findByRole("heading", { name: "New conversation" }, slow);
    await say("second");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(2), slow);
    const [a, b] = gw.posts("message").map((m) => m.conversation as string);
    ask("Same words?", "pending", { conversation: a! });
    ask("Same words?", "pending", { conversation: b! });
    ask("Whose is this?");
    gw.delta("session0", a!, 0, 0, { delta: "text of the first" });
    gw.delta("session0", b!, 0, 0, { delta: "text of the second" });
    for (const [id, mine, other] of [[a, "text of the first", "text of the second"], [b, "text of the second", "text of the first"]] as const) {
      location.hash = `#/c/session0/${id}`;
      await screen.findByText(mine, {}, slow);
      await waitFor(() => expect(screen.getAllByText("Same words?")).toHaveLength(1), slow);
      expect(screen.queryByText(other)).toBeNull();
      expect(screen.queryByText("Whose is this?")).toBeNull();
    }
    expect(screen.getAllByText("asks you")).toHaveLength(2);
    location.hash = "#/needs";
    await screen.findByText("Whose is this?", {}, slow);
    expect(screen.getAllByText("Same words?")).toHaveLength(2);
    expect(screen.getByText(/belongs to no conversation/)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /^first/ }).length).toBe(2); // in the list, and over its question
  }, 15_000);

  it("says that the outcome of a question is not known", async () => {
    ask("Did it?", "uncertain");
    await enter();
    location.hash = "#/needs";
    await screen.findByText(/How it ended is not known/, {}, slow);
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
  });

  it("asks before it takes the place of another device", async () => {
    ask("Which one?");
    await enter();
    gw.session().lanes.other = { owner: "alice", kind: "control", from: 900_000, low: 900_000, to: 901_024, open: true };
    location.hash = "#/needs";
    fireEvent.change(await screen.findByLabelText("Your answer", {}, slow), { target: { value: "that" } });
    fireEvent.click(await button("Answer"));
    const here = await button("Use it here");
    expect(gw.posts("respond")).toHaveLength(0);
    fireEvent.click(here);
    await screen.findByText(/You answered: “that”/, {}, slow);
  });
});

describe("room", () => {
  it.each([["at once", false], ["after it was taken in", true]])("keeps a message the session has no room for, and sends it once there is (told %s)", async (_n, late) => {
    await enter();
    await say("one");
    await screen.findByText("echo: one", {}, slow);
    Object.assign(gw, { room: 10, lateQuota: late });
    await say("typed with care");
    await screen.findByText(/has no room for it now/, {}, { timeout: 25_000 });
    expect(log().getByText("typed with care")).toBeTruthy();
    gw.room = Infinity;
    fireEvent.click(await button("Send again"));
    await screen.findByText("echo: typed with care", {}, slow);
    const seqs = gw.posts("message").filter((b) => b.text === "typed with care").map((b) => b.seq);
    expect(new Set(seqs).size).toBe(1);
  }, 40_000);

  it("keeps the first message of a conversation that cannot be opened", async () => {
    await enter();
    await box();
    gw.room = 10;
    await say("typed with care");
    await screen.findByText(/has no room for it now/, {}, { timeout: 10_000 });
    expect((await box()).value).toBe("typed with care");
  }, 15_000);

  it("says how large a request may be", async () => {
    await enter();
    await say("one");
    await screen.findByText("echo: one", {}, slow);
    gw.mostRequest = 2_048;
    await say("x".repeat(3_000));
    await screen.findByText(/larger than one request takes \(2\.0 KiB\)/, {}, slow);
    expect(log().getByText("x".repeat(3_000))).toBeTruthy();
  });

  it("says that an answer too large to keep may have had its effect", async () => {
    gw.agent = () => null;
    await enter();
    await say("do much");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(1), slow);
    Object.assign(Object.values(gw.session().requests).find((r) => r.op === "message")!, { status: "done", own: true, out: { refused: "result_too_large" } });
    await screen.findByText(/What it did may have taken effect/, {}, slow);
    expect(screen.queryByText(/Not sent/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  });

  it("says that an answer was cut, until the transcript has all of it", async () => {
    gw.agent = () => null;
    await enter();
    await say("tell me all");
    await waitFor(() => expect(gw.posts("message")).toHaveLength(1), slow);
    Object.assign(Object.values(gw.session().requests).find((r) => r.op === "message")!, { status: "done", out: { ok: { text: "The begin", truncated: { chars: 70_000, kept: 9 } } } });
    await screen.findByText(/first 9 of its 70,000 characters/, {}, slow);
    gw.archive("session0", "alloc.1.0.5", { kind: "answer", text: "The beginning and the end" });
    await core.refresh("session0/alloc.1.0.5");
    await screen.findByText("The beginning and the end", {}, slow);
    expect(screen.queryByText(/This answer was cut/)).toBeNull();
  });
});

describe("a large file", () => {
  const path = "/users/alice/large.txt";
  // three bytes a character, so that the parts' edges fall inside one
  const text = "한글 text\n".repeat(200_000);

  it("is read whole in parts, characters at the edges included", async () => {
    gw.files.set(path, text);
    await enter();
    await box();
    const steps: number[] = [];
    const bytes = await core.readWhole(path, Buffer.byteLength(text), (done, of) => steps.push(done / of));
    expect(new TextDecoder("utf-8", { fatal: true }).decode(await bytes.arrayBuffer())).toBe(text);
    expect(steps.at(-1)).toBe(1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(await core.readText(path)).toBe(text);
    await waitFor(() => expect(gw.held(gw.session())).toBeLessThan(10_000), slow); // nothing of it stays in the session
  }, 30_000);

  it("is never a mixture: a change of the same length is seen, and it is read anew", async () => {
    const [old, changed] = ["a", "b"].map((c) => c.repeat(2_000_000));
    gw.files.set(path, old!);
    await enter();
    await box();
    gw.onRead = (p, offset) => {
      if (p === path && offset > 0 && gw.files.get(path) === old) gw.files.set(path, changed!);
    };
    const bytes = await core.readWhole(path, 2_000_000);
    expect(new Set(new Uint8Array(await bytes.arrayBuffer()))).toEqual(new Set(["b".charCodeAt(0)]));
    let n = 0;
    gw.onRead = () => void gw.files.set(path, "c".repeat(1_900_000 + n++));
    await expect(core.readWhole(path, 2_000_000)).rejects.toThrow(/being changed while it is read/);
  }, 30_000);

  it("is read in smaller parts where less fits in an answer", async () => {
    gw.mostRead = 400_000;
    gw.files.set(path, text.slice(0, 300_000));
    await enter();
    await box();
    expect(await core.readText(path)).toBe(text.slice(0, 300_000));
  }, 30_000);
});

describe("files, skills and settings", () => {
  it("states the limit, asks before replacing and before deleting", async () => {
    gw.files.set("/users/alice/a.txt", "old");
    await enter();
    location.hash = "#/files";
    await screen.findByText(/Up to 4.8 MiB each/, {}, slow);
    await screen.findByText("a.txt", {}, slow);
    fireEvent.change(screen.getByLabelText("Files to upload"), { target: { files: [new File(["new"], "a.txt"), new File([new Uint8Array(5_000_001).fill(255)], "big.bin")] } });
    await screen.findByText("A file of this name is here.", {}, slow);
    await screen.findByText(/this server takes files of up to 4.8 MiB/, {}, slow);
    expect(gw.files.get("/users/alice/a.txt")).toBe("old");
    expect(gw.log.some((l) => l.body.size === 5_000_001)).toBe(false); // said before anything is sent
    fireEvent.click(await button("Replace it"));
    await waitFor(() => expect(String(gw.files.get("/users/alice/a.txt"))).toBe("new"), slow);
    fireEvent.click(await button("Delete a.txt"));
    expect(gw.files.has("/users/alice/a.txt")).toBe(true);
    fireEvent.click(await button("Delete"));
    await screen.findByText("This folder is empty.", {}, slow).catch(() => {});
    expect(gw.files.has("/users/alice/a.txt")).toBe(false);
  });

  it("adds a skill from its SKILL.md and removes it", async () => {
    await enter();
    location.hash = "#/skills";
    fireEvent.click(await button("Add skill"));
    const text = screen.getByLabelText("SKILL.md");
    fireEvent.change(text, { target: { value: "# no front matter" } });
    expect(screen.getByRole("alert").textContent).toMatch(/three dashes/);
    fireEvent.change(text, { target: { value: "---\nname: minutes\ndescription: Write minutes.\n---\n# Do it\n" } });
    fireEvent.click(await button("Add skill"));
    fireEvent.click(await screen.findByRole("link", { name: "minutes" }, slow));
    await screen.findByRole("heading", { name: "Do it" }, slow);
    fireEvent.click(await button("Remove"));
    fireEvent.click(await button("Remove skill"));
    await screen.findByText(/You have no skills yet/, {}, slow);
    expect([...gw.files.keys()].filter((k) => k.includes("/skills/"))).toEqual([]);
  });

  it("changes the limits and keeps what else the file says", async () => {
    gw.files.set("/users/alice/.entelia/settings.json", '{"theme": 1, "limits": {"turn_tool_calls": 5, "request_x": 9}}');
    await enter();
    location.hash = "#/settings";
    const calls = (await screen.findByLabelText("Tool calls per message", {}, slow)) as HTMLInputElement;
    await waitFor(() => expect(calls.value).toBe("5"));
    fireEvent.change(calls, { target: { value: "1.5" } });
    expect(((await button("Save limits")) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(calls, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Subagent levels"), { target: { value: "0" } });
    fireEvent.click(await button("Save limits"));
    await screen.findByText(/Saved\. New conversations use it/, {}, slow);
    expect(JSON.parse(String(gw.files.get("/users/alice/.entelia/settings.json")))).toEqual({ theme: 1, limits: { request_x: 9, depth: 0 } });
  });
});

it("says when the connection is lost, and goes on by itself", async () => {
  await enter();
  await say("hello");
  await screen.findByText("echo: hello", {}, slow);
  gw.intercept = () => "drop";
  await screen.findByText(/No connection to the server/, {}, { timeout: 9_000 });
  gw.intercept = () => undefined;
  await waitFor(() => expect(screen.queryByText(/No connection to the server/)).toBeNull(), { timeout: 9_000 });
}, 20_000);
