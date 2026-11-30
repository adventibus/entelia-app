import { expect, test } from "vitest";
import { answerTypeWords, parseField, schemaToControl } from "./schema";

test("controls from schemas", () => {
  expect(schemaToControl({ type: "boolean" })).toEqual({ kind: "boolean" });
  expect(schemaToControl({ enum: ["a", "b"] })).toEqual({ kind: "buttons", values: ["a", "b"] });
  expect(schemaToControl({ enum: [1, 2, 3, 4, 5] })).toEqual({ kind: "popup", values: [1, 2, 3, 4, 5] });
  expect(schemaToControl({ type: "integer" })).toEqual({ kind: "field", type: "integer" });
  expect(schemaToControl({ type: ["number", "null"] })).toEqual({ kind: "field", type: "number" });
  expect(schemaToControl({ type: "string" })).toEqual({ kind: "field", type: "string" });
  expect(schemaToControl({ type: "object" })).toEqual({ kind: "json" });
  expect(schemaToControl(null)).toEqual({ kind: "json" });
});

test("fields parse to their type", () => {
  expect(parseField("integer", "10")).toEqual({ ok: true, value: 10 });
  expect(parseField("integer", "1.5").ok).toBe(false);
  expect(parseField("number", "")).toMatchObject({ ok: false });
  expect(parseField("string", " x ")).toEqual({ ok: true, value: " x " });
});

test("answer types in words", () => {
  expect(answerTypeWords({ type: "boolean" })).toBe("Yes or no");
  expect(answerTypeWords({ type: "integer" })).toBe("Whole number");
});
