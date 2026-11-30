import { expect, test } from "vitest";
import { compatible } from "./data";
import type { Capabilities } from "../api/types";

const caps = (api_version: string, protocol: string[]) => ({ api_version, protocol, capabilities: {} }) as unknown as Capabilities;

test("the app talks to management API 1 with protocol 1 only", () => {
  expect(compatible(null)).toBe(true);
  expect(compatible(caps("1", ["1"]))).toBe(true);
  expect(compatible(caps("1", ["2"]))).toBe(false);
  expect(compatible(caps("2", ["2"]))).toBe(false);
});
