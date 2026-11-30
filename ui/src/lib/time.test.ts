import { expect, test } from "vitest";
import { duration, plural, relative } from "./time";

const now = Date.UTC(2026, 10, 30, 12, 0, 0);
const ago = (s: number) => now / 1000 - s;

test("relative within a week, absolute after", () => {
  expect(relative(ago(3), now)).toBe("Just now");
  expect(relative(ago(42), now)).toBe("42 s ago");
  expect(relative(ago(5 * 60), now)).toBe("5 min ago");
  expect(relative(ago(3 * 3600), now)).toBe("3 h ago");
  expect(relative(ago(86400), now)).toBe("1 day ago");
  expect(relative(ago(6 * 86400), now)).toBe("6 days ago");
  expect(relative(ago(8 * 86400), now)).toBe("Nov 22, 2026");
  expect(relative(null, now)).toBe("—");
});

test("plurals", () => {
  expect(plural(1, "run")).toBe("1 run");
  expect(plural(0, "run")).toBe("0 runs");
  expect(plural(2, "copy", "copies")).toBe("2 copies");
});

test("durations", () => {
  expect(duration(5)).toBe("5 s");
  expect(duration(125)).toBe("2 min");
  expect(duration(3600 + 300)).toBe("1 h 5 min");
  expect(duration(7200)).toBe("2 h");
  expect(duration(2 * 86400)).toBe("2 days");
});
