import { expect, test } from "vitest";
import { groupPromises, promiseOrigin, promiseWhat } from "./promises";
import type { PromiseRecord } from "../api/types";

const p = (id: string, owner: string, label: string, status: string, step = 0, n = 1, extra: Partial<PromiseRecord> = {}) =>
  ({ id, owner, label, status, created: { step, state: "s", n }, kind: "effect", effect: "math:add", ...extra }) as PromiseRecord;

test("grouped by owner and label, open counted, in creation order", () => {
  const groups = groupPromises([p("r/2.1", "r", "factor", "pending", 2), p("r/0.2", "r", "parts", "ok", 0, 2), p("r/0.1", "r", "parts", "pending"), p("r/0.1/0.1", "r/0.1", "sum", "ok")]);
  expect(groups.map((g) => `${g.owner}:${g.label}:${g.open}`)).toEqual(["r:parts:1", "r:factor:1", "r/0.1:sum:0"]);
  expect(groups[0]!.promises.map((x) => x.id)).toEqual(["r/0.1", "r/0.2"]);
});

test("what and where", () => {
  expect(promiseWhat(p("a", "r", "l", "ok"))).toBe("math:add");
  expect(promiseWhat(p("r/0.1", "r", "l", "ok", 0, 1, { kind: "child", import: "adder", child: "r/0.1" }))).toBe("adder → r/0.1");
  expect(promiseWhat(p("r/1.1", "r", "l", "ok", 1, 1, { kind: "timer", args: 30 }))).toBe("Timer, 30 s");
  expect(promiseOrigin(p("a", "r", "l", "ok", 3))).toBe("s, step 3");
});
