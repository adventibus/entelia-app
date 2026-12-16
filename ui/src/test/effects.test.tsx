// Actions whose outcome is not known, and an installation whose record of them is lost.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { actionOf } from "../lib/effects";
import { core } from "../store/core";
import type { UncertainEffect } from "../api/types";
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

const slow = { timeout: 9_000 };
const log = () => within(screen.getByRole("log"));
const card = () => log().findByRole("region", { name: "This may or may not have happened" }, slow);

async function enter(): Promise<void> {
  location.hash = "#token=tok";
  render(<App />);
  await core.start();
}
async function say(text: string): Promise<void> {
  const b = await screen.findByRole("textbox", { name: /Write a message|Add a follow-up/ }, slow);
  fireEvent.change(b, { target: { value: text } });
  fireEvent.keyDown(b, { key: "Enter" });
  await screen.findByText(`echo: ${text}`, {}, slow);
}
const conversation = () => Object.keys(gw.session().conversations)[0]!;
const effect = (more: Partial<UncertainEffect> = {}): UncertainEffect => ({ call_id: "c1", conversation: conversation(), tool: "mcp/mail", req: { op: "invoke", operation: "send", input: { to: "board@example.org" } }, resolvable: true, ...more });

describe("an uncertain action", () => {
  it("is shown in its conversation with what it was, and is settled by the person's word", async () => {
    await enter();
    await say("mail the board");
    gw.session().effects = [effect()];
    const c = within(await card());
    expect(c.getByText(/send/)).toBeTruthy();
    expect(c.getByText("board@example.org")).toBeTruthy();
    expect(c.getByText(/not repeated automatically/)).toBeTruthy();
    expect(c.getByText(/Neither repeats it/)).toBeTruthy();
    fireEvent.change(c.getByRole("textbox"), { target: { value: "the sent folder" } });
    fireEvent.click(c.getByRole("button", { name: "It happened" }));
    await log().findByText(/You said of the uncertain action: it happened/, {}, slow);
    expect(log().getByText("Looked at: the sent folder")).toBeTruthy();
    expect(log().queryByRole("region")).toBeNull();
    expect(gw.posts("resolve")).toMatchObject([{ disposition: "happened", evidence: "the sent folder" }]);
    // the conversation is not taken for one that waits for an answer
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  }, 20_000);

  it("stays open when the word is not accepted, with the reason, and takes another", async () => {
    await enter();
    await say("mail the board");
    gw.session().effects = [effect()];
    gw.check = (b) => (b.disposition === "happened" ? null : b.evidence ? "may_still_complete" : "evidence_required");
    const no = async () => fireEvent.click(within(await card()).getByRole("button", { name: "It did not happen" }));
    await no();
    await log().findByText(/write below what you looked at/, {}, slow);
    fireEvent.change(within(await card()).getByRole("textbox"), { target: { value: "nothing sent" } });
    await no();
    await log().findByText(/it could still happen/, {}, slow);
    expect((within(await card()).getByRole("textbox") as HTMLTextAreaElement).value).toBe("nothing sent");
    expect(gw.session().effects).toHaveLength(1);
    fireEvent.click(within(await card()).getByRole("button", { name: "It happened" }));
    await waitFor(() => expect(log().queryByRole("region")).toBeNull(), slow);
  }, 20_000);

  it.each([
    ["already_resolved", /The first answer stands/],
    ["unknown_effect", /does not hold this as open any more/],
    ["closed", /conversation has ended/],
    ["contradicted", /the service itself says otherwise/],
  ])("says %s in words", async (code, words) => {
    await enter();
    await say("x");
    gw.session().effects = [effect()];
    gw.check = () => code;
    fireEvent.click(within(await card()).getByRole("button", { name: "It happened" }));
    await log().findByText(words, {}, slow);
  }, 20_000);

  it("says when the answer waits for the record of actions", async () => {
    await enter();
    await say("x");
    gw.session().effects = [effect()];
    gw.check = () => "held";
    fireEvent.click(within(await card()).getByRole("button", { name: "It happened" }));
    await log().findByText(/as soon as the record of actions can be used/, {}, { timeout: 12_000 });
    expect((within(await card()).getByRole("button", { name: "It did not happen" }) as HTMLButtonElement).disabled).toBe(true);
  }, 25_000);

  it("has no buttons when nothing can settle it here", async () => {
    await enter();
    await say("x");
    gw.session().effects = [effect({ resolvable: false, req: null })];
    const c = within(await card());
    expect(c.getByText(/cannot be settled here any more/)).toBeTruthy();
    expect(c.getByText(/too long to keep/)).toBeTruthy();
    expect(c.queryAllByRole("button")).toHaveLength(0);
  }, 20_000);

  it("is not shown to who may not settle it", async () => {
    await enter();
    await say("x");
    gw.mayResolve = false;
    gw.session().effects = [effect()];
    await waitFor(() => expect(gw.log.filter((l) => l.path.endsWith("/effects")).length).toBeGreaterThan(1), slow);
    expect(screen.queryByRole("button", { name: "It happened" })).toBeNull();
  }, 20_000);

  it("is listed in Needs you; what a restore took back is listed apart, and null says nothing", async () => {
    await enter();
    await say("x");
    gw.session().effects = [effect()];
    location.hash = "#/needs";
    await screen.findByText("Actions that may or may not have happened", {}, slow);
    expect(screen.queryByText("Done before the restore")).toBeNull();
    gw.session().abandoned = [{ call_id: "0123456789abcdef", op: "invoke", intent: "rolled_back", effect: "finished" }];
    const gone = within(await screen.findByRole("region", { name: "Done before the restore" }, slow));
    expect(gone.getByText(/It was carried out/)).toBeTruthy();
    expect(gone.queryAllByRole("button")).toHaveLength(0);
  }, 25_000);
});

it("names an action by what it was asked", () => {
  expect(actionOf({ tool: "sandbox", req: { op: "run", argv: ["ls"] } })).toEqual({ title: "Run this command", input: { argv: ["ls"] }, cut: false });
  expect(actionOf({ tool: "mcp/mail", req: { op: "invoke", operation: "send", input: { a: 1 }, cred: "x" } }).input).toEqual({ a: 1 });
  expect(actionOf({ tool: "sandbox", req: { truncated: '{"argv": ["pri', chars: 900 } })).toMatchObject({ input: '{"argv": ["pri', cut: true });
  expect(actionOf({ tool: "sandbox", req: null })).toMatchObject({ title: "Use sandbox", input: null });
});

describe("an installation whose record of actions is lost", () => {
  it("says so while the conversation stays readable, also after a reload, and recovers by itself", async () => {
    gw.config = { auth: { kind: "token" }, settings: true };
    let status: Record<string, unknown> = { state: "ready" };
    gw.local = (_m, path) => [200, path === "/local/status" ? status : {}];
    await enter();
    await say("read me");
    status = { state: "error", error: "The tools cannot be used. ledger_unavailable: no ledger at /x" };
    expect((await screen.findByText(/no ledger at \/x/, {}, slow)).textContent).toMatch(/The tools cannot be used/);
    expect(log().getByText("echo: read me")).toBeTruthy();
    // a reload meanwhile does not end at "could not start"
    cleanup();
    core.stop();
    render(<App />);
    await core.start();
    await screen.findByText(/no ledger at \/x/, {}, slow);
    expect(screen.queryByText("Entelia could not start")).toBeNull();
    await screen.findByText("echo: read me", {}, slow);
    status = { state: "ready" };
    await waitFor(() => expect(screen.queryByText(/no ledger/)).toBeNull(), slow);
  }, 30_000);
});
