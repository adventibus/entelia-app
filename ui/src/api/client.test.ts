import { afterEach, expect, test, vi } from "vitest";
import { api, errorOf, withQuery } from "./client";

afterEach(() => vi.unstubAllGlobals());

test("errors give their message and code", () => {
  const e = errorOf(404, "Not Found", { error: { code: "not_found", message: "no run nope", details: null } });
  expect(e.message).toBe("no run nope");
  expect(e.code).toBe("not_found");
  expect(errorOf(500, "Internal", "boom").message).toBe("500 Internal");
});

test("queries leave out empty values", () => {
  expect(withQuery("api/runs", { status: "attention", agent: undefined, limit: 5 })).toBe("api/runs?status=attention&limit=5");
});

test("all follows next until the end", async () => {
  const pages: Record<string, unknown> = {
    "api/runs/r/steps": { items: [{ seq: 1 }, { seq: 2 }], next: "2" },
    "api/runs/r/steps?cursor=2": { items: [{ seq: 3 }], next: null },
  };
  vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(pages[url]), { status: 200 }));
  const { items, complete } = await api.all<{ seq: number }>("api/runs/r/steps");
  expect(items.map((i) => i.seq)).toEqual([1, 2, 3]);
  expect(complete).toBe(true);
});
