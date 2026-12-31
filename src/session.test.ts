import { expect, test } from "bun:test";
import { barCells, effortDots, sparkline } from "./graphics.js";
import { costOf, newTokens, parsePrices, sumTokens } from "./session.js";

const PRICES = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7\nbroken\tx\n");
const usage = (modelName: string, cost = 0, id = "opus", providerID = "anthropic") => ({
  model: { id, providerID },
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
  expect(costOf([usage("Claude Opus 5.6")], PRICES)).toEqual({ dollars: 27, estimated: true, isPartial: false });
  expect(costOf([usage("GPT", 1.5)], PRICES)).toEqual({ dollars: 1.5, estimated: false, isPartial: false });
  expect(costOf([usage("Unknown")], PRICES)).toBeNull();
});

test("costOf has nothing to say before any token", () => {
  const none = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  expect(costOf([], PRICES)).toBeNull();
  expect(costOf([{ ...usage("Claude Opus 5.6"), tokens: none }], PRICES)).toBeNull();
  expect(costOf([{ ...usage("Unknown"), tokens: none }], PRICES)).toBeNull();
});

test("costOf counts what Claude Code caches as kept for an hour, which costs twice the input", () => {
  expect(costOf([usage("Claude Opus 5.6", 0, "opus", "claude-agent")], PRICES)?.dollars).toBeCloseTo(27.6);
});

test("costOf finds a price by the model's ID before its name", () => {
  const known = { dollars: 27, estimated: true, isPartial: false };
  // A model that isn't in the list has its ID as the name.
  expect(costOf([usage("claude-opus-5-6", 0, "claude-opus-5-6")], PRICES)).toEqual(known);
  expect(costOf([usage("My favorite", 0, "claude-opus-5-6")], PRICES)).toEqual(known);
  const both = parsePrices("claude-opus-5-6\t1\t1\t1\t1\ncustom\t0.000004\t0.00002\t0.000005\t2E-7");
  expect(costOf([usage("Claude Opus 5.6", 0, "custom")], both)).toEqual(known);
});

test("costOf adds up what it knows and says that something is missing", () => {
  expect(costOf([usage("Claude Opus 5.6"), usage("Unknown")], PRICES)).toMatchObject({ dollars: 27, isPartial: true });
  expect(costOf([usage("Unknown"), usage("GPT", 1.5)], PRICES)).toMatchObject({ dollars: 1.5, isPartial: true });
  const idle = { ...usage("Unknown"), tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
  expect(costOf([usage("Claude Opus 5.6"), idle], PRICES)).toMatchObject({ dollars: 27, isPartial: false });
});

test("barCells fills in eighths and dots the rest", () => {
  expect(barCells(0, 4).join("")).toBe("⬝⬝⬝⬝");
  expect(barCells(100, 4).join("")).toBe("████");
  expect(barCells(50, 3).join("")).toBe("█▌⬝");
  expect(barCells(0.1, 4).join("")).toBe("▏⬝⬝⬝");
});

test("sparkline scales to the highest shown value", () => {
  expect(sparkline([100, 0, 4, 8], 3)).toBe("▁▄█");
  expect(sparkline([], 3)).toBe("");
});

test("effortDots shows the level", () => {
  expect(effortDots("xhigh")).toBe("●●●●○");
  expect(effortDots("turbo")).toBeNull();
});
