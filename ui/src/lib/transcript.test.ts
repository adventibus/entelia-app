import { describe, expect, it } from "vitest";
import vectors from "../test/transcript.json"; // written by entelia_agent.harness (archived, transcript)
import { chain, link, tips, title, type Link } from "./transcript";

async function links(files: Record<string, string>): Promise<Map<string, Link>> {
  const all = await Promise.all(Object.entries(files).map(([n, t]) => link(n, t)));
  return new Map(all.filter((l) => l !== null).map((l) => [l.digest, l]));
}

describe("the transcript", () => {
  it("reads the Agent's files as the Agent's own reader does", async () => {
    const all = await links(vectors.files);
    expect(all.size).toBe(4);
    expect(tips(all.values()).map((t) => t.digest)).toEqual([vectors.head]);
    expect(chain(all, vectors.head)).toEqual({ events: vectors.events, complete: true });
  });

  it("drops a file whose content is not what its name says, and says that the beginning is missing", async () => {
    const [first, ...rest] = Object.entries(vectors.files);
    const all = await links({ [first![0]]: first![1].replace("quoted", "altered"), ...Object.fromEntries(rest) });
    expect(all.size).toBe(3);
    const c = chain(all, vectors.head);
    expect(c.complete).toBe(false);
    expect(c.events.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it("keeps the continuations of before and after a restore apart", async () => {
    const all = await links({ ...vectors.files, ...vectors.branch });
    expect(tips(all.values()).map((t) => t.digest)).toEqual([vectors.head, vectors.branchHead]);
    expect(chain(all, vectors.branchHead).events).toEqual(vectors.branchEvents);
  });

  it("ignores other files", async () => {
    expect(await link("notes.txt", "x")).toBeNull();
  });

  it("titles a conversation by its first line", () => {
    expect(title("  Plan the trip\nwith details")).toBe("Plan the trip");
    expect(title("x".repeat(100))).toHaveLength(80);
    expect(title(" ")).toBe("Untitled");
  });
});
