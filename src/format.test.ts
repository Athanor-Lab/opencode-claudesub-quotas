import { expect, test } from "bun:test";
import { formatAmount, formatDollars, formatNumber, formatTokens } from "./format.js";

test("writes numbers in English, whatever the terminal speaks", () => {
  expect(formatNumber(1_234_567)).toBe("1,234,567");
  expect(formatDollars(1234.5)).toBe("$1,234.50");
  expect(formatAmount({ value: 1234.5, unit: "points" })).toBe("1,234.5 points");
  expect(formatAmount({ value: -1234.5, unit: "EUR" })).toBe("-€1,234.50");
});

test("shortens tokens to thousands and millions", () => {
  const shown = (values: number[]) => values.map(formatTokens);
  expect(shown([0, 7, 999])).toEqual(["0", "7", "999"]);
  expect(shown([1_000, 1_499, 1_500, 107_300, 999_499])).toEqual(["1K", "1K", "2K", "107K", "999K"]);
  expect(shown([999_500, 999_950, 1_000_000, 6_440_000, 33_400_000])).toEqual(["1.0M", "1.0M", "1.0M", "6.4M", "33.4M"]);
  expect(shown([99_940_000, 99_950_000, 100_000_000, 790_400_000])).toEqual(["99.9M", "100M", "100M", "790M"]);
});
