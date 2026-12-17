// Files sent in parts, and titles that are not read yet.
import { createHash, randomBytes } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { Sha256 } from "../lib/sha256";
import { core } from "../store/core";
import { useApp } from "../store/state";
import { FakeGateway } from "./gateway";

let gw: FakeGateway;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  location.hash = "";
  gw = new FakeGateway();
  vi.stubGlobal("fetch", gw.fetch);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { locks: { request: async (_n: string, _o: object, f: (l: object) => unknown) => f({}) } }));
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("fine"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  core.stop();
  useApp.setState({ uploads: [], maxFile: null });
  vi.unstubAllGlobals();
});

const slow = { timeout: 15_000 };
const path = "/users/alice/big.bin";
const bytes = randomBytes(900_001);
const big = () => new File([new Uint8Array(bytes)], "big.bin");
const choose = (f: File) => fireEvent.change(screen.getByLabelText("Files to upload"), { target: { files: [f] } });
const row = async () => within(await screen.findByRole("list", { name: "Uploads" }, slow));
const asked = (action: string) => gw.log.filter((l) => l.body.action === action && l.body.path === path).map((l) => l.body);
const there = () => Buffer.from(gw.files.get(path) ?? "").equals(bytes);
async function enter(): Promise<void> {
  location.hash = "#token=tok";
  render(<App />);
  await core.start();
  location.hash = "#/files";
  await screen.findByText(/Up to 4.8 MiB each/, {}, slow);
}

it("hashes what comes piece by piece", () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1_000, 200_003]) {
    const b = randomBytes(n);
    const h = new Sha256();
    for (let at = 0; at < n; at += 37 + (at % 101)) h.update(b.subarray(at, Math.min(n, at + 37 + (at % 101))));
    expect(h.hex(), String(n)).toBe(createHash("sha256").update(b).digest("hex"));
  }
});

describe("an upload in parts", () => {
  it("arrives whole, one part after another, all of one name", async () => {
    await enter();
    choose(big());
    await (await row()).findByText("Uploaded", {}, slow);
    expect(there()).toBe(true);
    expect(asked("write_part").map((b) => b.offset)).toEqual([0, 200_000, 400_000, 600_000, 800_000]);
    expect(new Set([...asked("write_status"), ...asked("write_part"), ...asked("write_end")].map((b) => JSON.stringify([b.upload, b.size, b.sha256]))).size).toBe(1);
    expect(localStorage.getItem("entelia.uploads/alice")).toBe("[]");
    await waitFor(() => expect(gw.held(gw.session())).toBeLessThan(10_000), slow);
  }, 40_000);

  it("goes on where the storage stands after failures, and begins anew when the bytes do not match", async () => {
    await enter();
    const answers = ["unavailable", "wrong_order: the next part starts at 0", "missing_part: the next part starts at 0"];
    let n = 0;
    let wrong = 1;
    gw.onFile = (b) => {
      if (b.action === "write_part" && b.offset === 400_000 && n < answers.length) return { refused: answers[n++]! };
      if (b.action === "write_end" && wrong-- > 0) {
        gw.uploads.clear();
        return { refused: "wrong_sha256: the parts are not the file announced" };
      }
      return undefined;
    };
    choose(big());
    await (await row()).findByText("Uploaded", {}, { timeout: 25_000 });
    expect(there()).toBe(true);
    expect(new Set(asked("write_part").map((b) => b.upload)).size).toBe(2);
    expect(asked("write_part").filter((b) => b.offset === 0)).toHaveLength(2); // once for each
  }, 60_000);

  it("is taken up again after a reload, when the same file is chosen", async () => {
    await enter();
    gw.onFile = (b) => (b.action === "write_part" && b.offset === 600_000 ? { refused: "quota: 9 bytes are staged, at most 9" } : undefined);
    choose(big());
    await (await row()).findByText(/take all the room there is/, {}, slow);
    cleanup();
    core.stop();
    useApp.setState({ uploads: [], maxFile: null });
    gw.onFile = () => undefined;
    const before = asked("write_part").length;
    await enter();
    await (await row()).findByText("Not finished (66%). Choose the same file again to go on.", {}, slow);
    choose(big());
    await (await row()).findByText("Uploaded", {}, slow);
    expect(there()).toBe(true);
    expect(asked("write_part").slice(before).map((b) => b.offset)).toEqual([600_000, 800_000]);
  }, 60_000);

  it("is cancelled, and nothing of it stays", async () => {
    await enter();
    let sent = 0;
    gw.onFile = (b) => {
      if (b.action === "write_part" && ++sent === 2) fireEvent.click(screen.getByRole("button", { name: "Cancel big.bin" }));
      return undefined;
    };
    choose(big());
    await waitFor(() => expect(asked("write_cancel")).toHaveLength(1), slow);
    await waitFor(() => expect(screen.queryByRole("list", { name: "Uploads" })).toBeNull(), slow);
    expect([gw.uploads.size, gw.files.has(path), sent]).toEqual([0, false, 2]);
  }, 40_000);

  it.each([
    ["too_many_uploads: 16 are under way", /Too many uploads are not finished/],
    ["conflict: another part was sent for 0", /do not fit this file/],
    ["beyond_size: the file has 3 bytes", /do not fit this file/],
    ["not_a_file", /A folder of this name/],
    ["read_only", /read-only/],
    ["too_large: 9 bytes, at most 8 in one part", /larger than one request takes/],
  ])("says %s in words", async (code, words) => {
    await enter();
    gw.onFile = (b) => (b.action === "write_part" ? { refused: code } : undefined);
    choose(big());
    await (await row()).findByText(words, {}, slow);
    expect(asked("write_part")).toHaveLength(1);
  }, 40_000);

  it("asks before it replaces, before anything is sent", async () => {
    gw.files.set(path, "old");
    await enter();
    choose(big());
    await (await row()).findByText("A file of this name is here.", {}, slow);
    expect(asked("write_part")).toHaveLength(0);
    fireEvent.click((await row()).getByRole("button", { name: "Replace it" }));
    await (await row()).findByText("Uploaded", {}, slow);
    expect(there()).toBe(true);
  }, 40_000);
});

describe("a conversation whose title is not read", () => {
  it("is told apart by its number, says when it failed, and gets its title later", async () => {
    for (const [id, text] of [["alloc.1.0.5", "the older"], ["alloc.2.0.5", "the newer"]] as const) gw.archive("session0", id, { kind: "user", text });
    let down = true;
    gw.onFile = (b) => (down && b.action === "read" && String(b.path).includes("alloc.2.0.5") ? { refused: "unavailable" } : undefined);
    location.hash = "#token=tok";
    render(<App />);
    await core.start();
    const list = within(screen.getByRole("navigation", { name: "Conversations" }));
    await list.findByText("the older", {}, slow);
    await list.findByText("Conversation 2: its title could not be read", {}, slow);
    down = false;
    await list.findByText("the newer", {}, slow);
  }, 40_000);
});
