// Answer controls from a question's JSON schema: the smallest control that can only produce a valid answer.
import type { JsonSchema } from "../api/types";

export type AnswerControl =
  | { kind: "boolean" }
  | { kind: "buttons"; values: unknown[] }
  | { kind: "popup"; values: unknown[] }
  | { kind: "field"; type: "number" | "integer" | "string" }
  | { kind: "json" };

export function schemaToControl(schema: JsonSchema | null | undefined): AnswerControl {
  if (!schema) return { kind: "json" };
  if (Array.isArray(schema.enum) && schema.enum.length) {
    return schema.enum.length <= 4 ? { kind: "buttons", values: schema.enum } : { kind: "popup", values: schema.enum };
  }
  const type = Array.isArray(schema.type) ? schema.type.filter((t) => t !== "null") : schema.type ? [schema.type] : [];
  if (type.length !== 1) return { kind: "json" };
  const [only] = type;
  if (only === "boolean") return { kind: "boolean" };
  if (only === "number" || only === "integer" || only === "string") return { kind: "field", type: only };
  return { kind: "json" };
}

/** The value a field's text stands for, or an error sentence. */
export function parseField(type: "number" | "integer" | "string", text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (type === "string") return { ok: true, value: text };
  const trimmed = text.trim();
  const n = Number(trimmed);
  if (!trimmed || !Number.isFinite(n)) return { ok: false, error: "Enter a number." };
  if (type === "integer" && !Number.isInteger(n)) return { ok: false, error: "Enter a whole number." };
  return { ok: true, value: n };
}

/** The type of answer in words, for the facts list. */
export function answerTypeWords(schema: JsonSchema | null | undefined): string {
  const control = schemaToControl(schema);
  switch (control.kind) {
    case "boolean":
      return "Yes or no";
    case "buttons":
    case "popup":
      return `One of ${control.values.length} values`;
    case "field":
      return control.type === "string" ? "Text" : control.type === "integer" ? "Whole number" : "Number";
    case "json":
      return "JSON";
  }
}

export function valueLabel(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}
