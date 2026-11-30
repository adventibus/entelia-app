import { expect, test } from "vitest";
import { keepIfSame, mergeById } from "./merge";

test("unchanged rows keep their identity; the list does too", () => {
  const prev = [{ id: "a", n: 1 }, { id: "b", n: 2 }];
  const same = mergeById(prev, [{ id: "a", n: 1 }, { id: "b", n: 2 }], (x) => x.id);
  expect(same).toBe(prev);
  const next = mergeById(prev, [{ id: "a", n: 1 }, { id: "b", n: 3 }], (x) => x.id);
  expect(next).not.toBe(prev);
  expect(next[0]).toBe(prev[0]);
  expect(next[1]).toEqual({ id: "b", n: 3 });
});

test("reordering changes the list but keeps rows", () => {
  const prev = [{ id: "a" }, { id: "b" }];
  const next = mergeById(prev, [{ id: "b" }, { id: "a" }], (x) => x.id);
  expect(next).not.toBe(prev);
  expect(next[0]).toBe(prev[1]);
});

test("keepIfSame", () => {
  const a = { x: [1] };
  expect(keepIfSame(a, { x: [1] })).toBe(a);
  expect(keepIfSame(a, { x: [2] })).toEqual({ x: [2] });
});
