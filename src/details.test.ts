import { expect, test } from "bun:test";
import { detailsOf, shareOf, type ContextUsage } from "./details.js";
import { parsePrices, type SessionUsage } from "./session.js";

const PRICES = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7\nclaude-sonnet-5-6\t0.000002\t0.00001\t0.0000025\t1E-7");
const used = (id: string, input: number, output: number, reasoning: number, write: number, read: number): SessionUsage => ({
  model: { providerID: "anthropic", id },
  modelName: id,
  tokens: { input, output, reasoning, cache: { read, write } },
  cost: 0,
});
const CONTEXT: ContextUsage = {
  compactionCount: 2,
  estimatedTotal: 100_000,
  window: { measured: 111_515, limit: 400_000, compactionTrigger: 340_000, lastOutput: 667, lastReasoning: 1_467 },
  cache: { last: { input: 1_861, cacheRead: 107_520, cacheWrite: 0 } },
  buckets: [
    { id: "chat", tokens: 20_000 },
    { id: "shell", tokens: 70_000 },
    { id: "agents_global", tokens: 4_000 },
    { id: "agents_local", tokens: 5_990 },
    { id: "something_new", tokens: 10 },
    { id: "mcp", tokens: 0 },
  ],
};
const make = (change: Partial<Parameters<typeof detailsOf>[0]> = {}) =>
  detailsOf({
    context: CONTEXT,
    usage: [used("claude-opus-5-6", 1_000, 200, 300, 5_000, 90_000)],
    subagents: { count: 0, usage: [] },
    prices: PRICES,
    fullTokens: true,
    ...change,
  });
const pairs = (rows: Array<{ label: string; value: string }>) => rows.map(({ label, value }) => `${label} ${value}`);

test("the context: how full it is, and when it is compacted", () => {
  expect(make().context).toEqual({
    value: "111,515 / 400,000",
    percent: (111_515 / 400_000) * 100,
    share: "27.9%",
    compactsAt: 85,
    note: "compacts at 340,000 \u00b7 compacted 2 times",
  });
  const unknown = { ...CONTEXT, compactionCount: 1, window: { ...CONTEXT.window, limit: 0 } };
  expect(make({ context: unknown }).context).toEqual({
    value: "111,515",
    percent: null,
    share: "",
    compactsAt: null,
    note: "compacted once",
  });
});

test("the last request", () => {
  expect(pairs(make().last)).toEqual([
    "Input 1,861",
    "Output 667",
    "Reasoning 1,467",
    "Cache write 0",
    "Cache read 107,520",
    "Cache hits 98.3%",
  ]);
});

test("the parts of the context, largest first, with the ones of the same name together", () => {
  expect(make().parts.map(({ label, value, share }) => `${label} ${value} ${share}`)).toEqual([
    "Shell ~70,000 70.0%",
    "Messages ~20,000 20.0%",
    "Instructions ~9,990 10.0%",
    "something_new ~10 <0.1%",
  ]);
  expect(make().parts.reduce((sum, part) => sum + part.percent, 0)).toBeCloseTo(100, 6);
});

test("without an answer about the context, the rest is there", () => {
  const details = make({ context: null });
  expect([details.context, details.last, details.parts]).toEqual([null, [], []]);
  expect(details.session).not.toEqual([]);
  // A session that hasn't asked anything yet.
  expect(make({ context: { ...CONTEXT, window: { ...CONTEXT.window, measured: 0 } } }).context).toBeNull();
});

test("the session has its subagents in it, and tells how much is theirs", () => {
  expect(pairs(make().session)).toEqual([
    "Input 1,000",
    "Output 200",
    "Reasoning 300",
    "Cache write 5,000",
    "Total 6,500",
    "Cache read 90,000",
    "Cache hits 93.8%",
    "List price \u2248 $0.06",
  ]);
  const usage = [used("claude-sonnet-5-6", 500, 100, 0, 0, 10_000)];
  const rows = pairs(make({ subagents: { count: 2, usage } }).session);
  expect(rows[4]).toBe("Total 7,100");
  expect(rows.at(-1)).toBe("In 2 subagents 600");
  expect(pairs(make({ subagents: { count: 1, usage } }).session).at(-1)).toBe("In 1 subagent 600");
});

test("the models, each with its tokens and its price", () => {
  const usage = [used("claude-sonnet-5-6", 500_000, 0, 0, 0, 0), used("claude-opus-5-6", 0, 100, 0, 0, 0), used("mystery", 5, 5, 0, 0, 0)];
  expect(make({ subagents: { count: 3, usage } }).models).toEqual([
    { label: "claude-sonnet-5-6", tokens: "500,000 tokens", value: "\u2248 $1.00" },
    { label: "claude-opus-5-6", tokens: "6,600 tokens", value: "\u2248 $0.06" },
    { label: "mystery", tokens: "10 tokens", value: "" },
  ]);
  expect(make({ usage: [used("claude-opus-5-6", 0, 0, 0, 0, 0)] }).models).toEqual([]);
});

test("only nothing is 0%, and only everything is 100%", () => {
  expect([shareOf(0, 10), shareOf(1, 100_000), shareOf(99_999, 100_000), shareOf(10, 10), shareOf(1, 0)]).toEqual([
    "0%",
    "<0.1%",
    "99.9%",
    "100%",
    "0%",
  ]);
});
