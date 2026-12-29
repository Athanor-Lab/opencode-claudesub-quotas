import { expect, test } from "bun:test";
import { formatAmount, formatDollars, formatNumber } from "./format.js";

test("writes numbers in English, whatever the terminal speaks", () => {
  expect(formatNumber(1_234_567)).toBe("1,234,567");
  expect(formatDollars(1234.5)).toBe("$1,234.50");
  expect(formatAmount({ value: 1234.5, unit: "points" })).toBe("1,234.5 points");
  expect(formatAmount({ value: -1234.5, unit: "EUR" })).toBe("-€1,234.50");
});
