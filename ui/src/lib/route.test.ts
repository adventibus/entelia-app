import { expect, test } from "vitest";
import { formatRoute, parseRoute } from "./route";

test("round trip with ids that hold slashes", () => {
  const route = { pane: "runs" as const, id: "survey-1/delta", view: "calls" as const };
  expect(formatRoute(route)).toBe("#/runs/survey-1%2Fdelta?view=calls");
  expect(parseRoute(formatRoute(route))).toEqual(route);
});

test("defaults", () => {
  expect(parseRoute("")).toEqual({ pane: "runs" });
  expect(parseRoute("#/nowhere")).toEqual({ pane: "runs" });
  expect(parseRoute("#/runs/demo-1?view=bogus")).toEqual({ pane: "runs", id: "demo-1" });
  expect(formatRoute({ pane: "runs", id: "demo-1", view: "graph" })).toBe("#/runs/demo-1");
  expect(parseRoute("#/settings")).toEqual({ pane: "settings" });
  expect(parseRoute("#/needs/survey-1%2F2%2Freview")).toEqual({ pane: "needs", id: "survey-1/2/review" });
});
