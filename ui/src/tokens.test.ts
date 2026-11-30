import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { tokensCss } from "../scripts/tokens.mjs";

test("tokens.css is the generator's output for tokens.json", () => {
  const tokens = JSON.parse(readFileSync(resolve(import.meta.dirname, "../tokens.json"), "utf8"));
  const css = readFileSync(resolve(import.meta.dirname, "styles/tokens.css"), "utf8");
  expect(css).toBe(tokensCss(tokens));
});
