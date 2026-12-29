import { expect, test } from "bun:test";
import {
  formatAmount,
  formatDollars,
  formatNumber,
  formatPercent,
  formatTokens,
  renderBar,
  renderPanel,
} from "./format.js";
import { barCells, paceCell } from "./graphics.js";

test("writes numbers in English, whatever the terminal speaks", () => {
  expect(formatNumber(1_234_567)).toBe("1,234,567");
  expect(formatDollars(1234.5)).toBe("$1,234.50");
  expect(formatAmount({ value: 1234.5, unit: "points" })).toBe("1,234.5 points");
  expect(formatAmount({ value: -1234.5, unit: "EUR" })).toBe("-€1,234.50");
});

test("shortens tokens to thousands and millions", () => {
  const shown = (values: number[]) => values.map((value) => formatTokens(value, false));
  expect(shown([0, 7, 999])).toEqual(["0", "7", "999"]);
  expect(shown([1_000, 1_499, 7_663, 9_949])).toEqual(["1.0K", "1.5K", "7.7K", "9.9K"]);
  expect(shown([9_950, 9_999, 10_000, 10_499, 107_300, 999_499])).toEqual(["10K", "10K", "10K", "10K", "107K", "999K"]);
  expect(shown([999_500, 999_950, 1_000_000, 6_440_000, 33_400_000])).toEqual([
    "1.0M",
    "1.0M",
    "1.0M",
    "6.4M",
    "33.4M",
  ]);
  expect(shown([99_940_000, 99_950_000, 100_000_000, 790_400_000])).toEqual(["99.9M", "100M", "100M", "790M"]);
  expect([999, 524_454, 18_751_654].map((value) => formatTokens(value, true))).toEqual([
    "999",
    "524,454",
    "18,751,654",
  ]);
});

test("percentages are 0% and 100% only when they really are", () => {
  expect([0, 0.04, 0.6, 1, 1.4, 50.5].map(formatPercent)).toEqual(["0%", "<1%", "<1%", "1%", "1%", "51%"]);
  expect([98.6, 99.4, 99.6, 99.99, 100].map(formatPercent)).toEqual(["99%", "99%", "99%", "99%", "100%"]);
});

test("a bar is full only at 100%", () => {
  expect(barCells(99.99, 4).join("")).toBe("\u2588\u2588\u2588\u2589");
  expect(barCells(100, 4).join("")).toBe("\u2588\u2588\u2588\u2588");
  expect(renderBar(99.99, 4)).toBe("\u2588\u2588\u2588\u2591");
  expect(renderBar(100, 4)).toBe("\u2588\u2588\u2588\u2588");
});

test("the terminal's panel follows the same rule", () => {
  const row = (percent: number) => ({ id: "a", label: "Week", percent, resetsAt: null, severity: "normal" }) as const;
  const state = { name: "Claude", rows: [row(99.7), row(0.2), row(100)], plan: null, fetchedAtMs: 0, error: null };
  const lines = renderPanel(state, 0).split("\n");
  expect(lines.map((line) => /\S+%/.exec(line)?.[0])).toEqual(["99%", "<1%", "100%"]);
  expect(new Set(lines.map((line) => line.indexOf("resets"))).size).toBe(1);
});

test("the pace mark follows the time, away from the round ends", () => {
  const HOUR = 3_600_000;
  const cellAt = (hoursLeft: number) => paceCell(new Date(hoursLeft * HOUR).toISOString(), 5 * HOUR, 0, 34);
  expect(cellAt(5)).toBe(1);
  expect(cellAt(2.5)).toBe(17);
  expect(cellAt(0.01)).toBe(32);
  // The reset is past, or further than the window is long.
  expect([cellAt(-3), cellAt(9)]).toEqual([32, 1]);
  expect([
    paceCell(null, HOUR, 0, 34),
    paceCell("soon", HOUR, 0, 34),
    paceCell(new Date(0).toISOString(), undefined, 0, 34),
  ]).toEqual([null, null, null]);
});
