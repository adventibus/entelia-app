import { expect, test } from "vitest";
import { loaderFor, mergeSteps } from "./load";
import type { EngineEvent } from "../api/types";

const e = (seq: number) => ({ seq, kind: "step.pending", run: "r", at: 0, time: "", detail: {} }) as EngineEvent;

test("timeline events stay in seq order without repeats", () => {
  const prev = [e(1), e(2)];
  expect(mergeSteps(prev, [])).toBe(prev);
  expect(mergeSteps(prev, [e(3), e(4)]).map((x) => x.seq)).toEqual([1, 2, 3, 4]);
  expect(mergeSteps(prev, [e(2)])).toBe(prev);
  expect(mergeSteps(prev, [e(5), e(0), e(2)]).map((x) => x.seq)).toEqual([0, 1, 2, 5]);
});

test("every key the app asks for has a loader; unknown ones have none", () => {
  for (const key of ["caps", "runs", "attention", "tasks", "unknown", "agents", "effects", "workers", "run:a/b", "promises:a", "steps:a", "calls:a", "def:agent:x@1.0.0"]) {
    expect(loaderFor(key), key).not.toBeNull();
  }
  expect(loaderFor("metrics")).toBeNull();
  expect(loaderFor("def:agent:x")).toBeNull();
});
