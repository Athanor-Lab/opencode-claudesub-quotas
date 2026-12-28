import { expect, test } from "bun:test";
import { barCells, effortDots, frameBottom, frameTop, sparkline } from "./graphics.js";
import { costOf, newTokens, parsePrices, sumTokens } from "./session.js";

const PRICES = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7\nbroken\tx\n");
const usage = (modelName: string, cost = 0) => ({
  modelName,
  cost,
  tokens: { input: 1_000_000, output: 600_000, reasoning: 400_000, cache: { read: 10_000_000, write: 200_000 } },
});

test("sumTokens adds reasoning to output and includes subagents", () => {
  expect(sumTokens([usage("Opus 5.6"), usage("Opus 5.6")])).toEqual({
    input: 2_000_000,
    output: 2_000_000,
    cacheWrite: 400_000,
    cacheRead: 20_000_000,
  });
});

test("newTokens leaves cache reads out", () => {
  expect(newTokens(sumTokens([usage("Opus 5.6")]))).toBe(2_200_000);
});

test("costOf estimates plan sessions and keeps reported costs", () => {
  expect(costOf([usage("Claude Opus 5.6")], PRICES)).toEqual({ dollars: 27, estimated: true });
  expect(costOf([usage("GPT", 1.5)], PRICES)).toEqual({ dollars: 1.5, estimated: false });
  expect(costOf([usage("Unknown")], PRICES)).toBeNull();
});

test("barCells fills in eighths and dots the rest", () => {
  expect(barCells(0, 4).join("")).toBe("⬝⬝⬝⬝");
  expect(barCells(100, 4).join("")).toBe("████");
  expect(barCells(50, 3).join("")).toBe("█▌⬝");
  expect(barCells(0.1, 4).join("")).toBe("▏⬝⬝⬝");
});

test("barCells rounds the start, and the end only at 100%", () => {
  expect(barCells(50, 4, true).join("")).toBe("\ue0b6█⬝⬝");
  expect(barCells(100, 4, true).join("")).toBe("\ue0b6██\ue0b4");
  expect(barCells(0, 4, true).join("")).toBe("⬝⬝⬝⬝");
  expect(barCells(10, 4, true).join("")).toBe("▍⬝⬝⬝");
});

test("frames keep their width with long labels and notes", () => {
  const top = (label: string, value: string) => Object.values(frameTop(label, value, 34)).join("");
  const bottom = (note: string) => Object.values(frameBottom(note, 34)).join("");
  expect(top("Weekly · all models", "77%")).toBe("╭─ Weekly · all models ──── 77% ─╮");
  for (const edge of [top("Weekly · a very long model name", "100%"), top("5-hour limit", "0%"), bottom(""), bottom("↻ 13h")]) {
    expect(edge).toHaveLength(34);
  }
});

test("sparkline scales to the highest shown value", () => {
  expect(sparkline([100, 0, 4, 8], 3)).toBe("▁▄█");
  expect(sparkline([], 3)).toBe("");
});

test("effortDots shows the level", () => {
  expect(effortDots("xhigh")).toBe("●●●●○");
  expect(effortDots("turbo")).toBeNull();
});
