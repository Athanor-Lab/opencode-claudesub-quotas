/** @jsxImportSource @opentui/solid */
import { RGBA } from "@opentui/core";
import { expect, test } from "bun:test";
import { createContext, draw, THEME, tokens, type PretendedContext } from "./test-sidebar.js";
import { SessionCard } from "./cards.js";
import { createEarlierReader } from "./models-reader.js";
import { SessionDialog } from "./session-dialog.js";
import { parsePrices } from "./session.js";
import type { QuotaState } from "./types.js";

const PRICES = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7");
const NOW = Date.parse("2026-12-31T19:00:00Z");
const answer = (measured = 111_515) => ({
  compactionCount: 1,
  estimatedTotal: 110_000,
  window: { measured, limit: 400_000, compactionTrigger: 340_000, lastOutput: 667, lastReasoning: 1_467 },
  cache: { last: { input: 1_861, cacheRead: 107_520, cacheWrite: 0 } },
  buckets: [
    { id: "chat", tokens: 77_000 },
    { id: "shell", tokens: 33_000 },
  ],
});

function prepare(): PretendedContext {
  const context = createContext();
  context.addSession({ id: "main", title: "Fix the reconnect", tokens: tokens(1_000, 500, 5_000, 90_000) });
  context.addSession({ id: "child", parentID: "main", tokens: tokens(200, 100, 0, 0) });
  return context;
}

/** In a terminal of the given width. OpenCode's large dialog takes 88 columns, or all of them but two. */
async function open(context: PretendedContext, terminal = 120, fullTokens = true, limits: QuotaState | null = null, height = 60) {
  const width = Math.min(88, terminal - 2);
  const earlierOf = createEarlierReader(context.context.client.message as never);
  const drawn = await draw(
    context,
    () => (
      <SessionDialog
        sessionID="main"
        prices={PRICES}
        fullTokens={fullTokens}
        earlierOf={earlierOf}
        limits={limits}
        now={NOW}
      />
    ),
    width,
    terminal,
    height,
  );
  const lines = async () => {
    await Bun.sleep(5);
    await drawn.screen.renderOnce();
    return drawn.screen
      .captureCharFrame()
      .split("\n")
      .map((line) => line.trimEnd());
  };
  return { ...drawn, lines };
}

test("shows the context, what fills it, the last request and the whole session", async () => {
  const context = prepare();
  const asked: unknown[] = [];
  context.server.contextUsage = async (input) => (asked.push(input), answer());
  const { lines } = await open(context);
  const text = await lines();
  const row = (start: string) => text.find((line) => line.trim().startsWith(start))?.trim().replace(/ {2,}/g, "  ");
  expect(asked).toEqual([{ sessionID: "main", topItems: 1 }]);
  expect(row("Fix the reconnect")).toBe("Fix the reconnect \u00b7 Claude Opus 5.6");
  expect(row("Context")).toMatch(/^Context \u2500+ compacts at 340,000 \u00b7 compacted once$/);
  expect(row("111,515")).toBe("111,515 / 400,000  27.9%");
  expect(row("\u25a0 Messages")).toBe("\u25a0 Messages  ~77,000  70.0%  \u25a0 Shell  ~33,000  30.0%");
  expect(row("\u25cb Reasoning")).toBe("\u25cb Reasoning  1,467  % Cache hits  98.3%");
  // The subagent is in it.
  expect(text.filter((line) => line.trim().startsWith("\u2191 Input")).at(-1)?.trim().replace(/ {2,}/g, "  ")).toBe(
    "\u2191 Input  1,200  \u25c7 Cache read  90,000",
  );
  expect(row("Claude Opus 5.6")).toBe("Claude Opus 5.6  6,800 tokens \u00b7 \u2248 $0.07");
  expect(text.join("\n")).not.toContain("Reading the context");
});

const hours = (count: number) => new Date(NOW + count * 3_600_000).toISOString();
const WEEK = { label: "Weekly \u00b7 all models", windowMs: 7 * 24 * 3_600_000, severity: "normal" } as const;
const limits = (percent: number): QuotaState => ({
  name: "Claude",
  plan: "Ultra",
  fetchedAtMs: NOW,
  error: null,
  rows: [
    { ...WEEK, id: "all", percent, resetsAt: hours(112) },
    { ...WEEK, id: "one", label: "Weekly \u00b7 Fable", percent: 0, resetsAt: hours(112), isSingleModel: true },
  ],
});

test("each part of the context has its color, in the bar and beside its name", async () => {
  const context = prepare();
  context.server.contextUsage = async () => answer();
  const { lines, screen } = await open(context);
  await lines();
  const spans = screen.captureSpans().lines.map((line) => line.spans.filter((span) => span.text.trim()));
  const names = spans.find((line) => line.some((span) => span.text.includes("Messages")))!;
  const bar = spans.slice(0, spans.indexOf(names)).findLast((line) => line.length > 0)!;
  const colors = names.filter((span) => span.text.startsWith("\u25a0")).map((span) => span.fg.toInts());
  expect(colors).toHaveLength(2);
  const cells = colors.map((color) =>
    bar.filter((span) => span.fg.equals(RGBA.fromInts(...color))).reduce((sum, span) => sum + Bun.stringWidth(span.text), 0),
  );
  // 70% and 30% of 80 columns.
  expect(cells).toEqual([56, 24]);
});

test("tells the week in words", async () => {
  const day = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(hours(112)).getDay()]} `;
  for (const [percent, color] of [
    [23, THEME.text.feedback.success.base],
    [60, THEME.text.feedback.warning.base],
  ] as const) {
    const { lines, styleOf } = await open(prepare(), 120, true, limits(percent));
    const text = (await lines()).map((line) => line.trim().replace(/ {2,}/g, "  ")).filter(Boolean);
    const from = text.findIndex((line) => line.startsWith("Claude plan"));
    expect(text[from]).toMatch(/^Claude plan \u2726 Ultra \u2500+$/);
    expect(text[from + 1]).toBe(`Weekly \u00b7 all models  ${percent}%`);
    expect(text[from + 3]).toStartWith(`${100 - percent}% left \u00b7 resets in 4d 16h (${day}`);
    expect(text[from + 3]).toEndWith("\u2502 33% of the time is gone");
    expect(text[from + 4]).toBe("Weekly \u00b7 Fable  0%");
    expect(text[from + 6]).toStartWith("100% left \u00b7 resets in 4d 16h");
    expect((await styleOf("% left"))!.fg).toEqual(color);
  }
});

test("has empty rows inside the sections only in a tall terminal, and fits in it", async () => {
  const context = prepare();
  context.server.contextUsage = async () => answer();
  for (const [height, below] of [
    [57, ""],
    [40, "Weekly \u00b7 all models"],
  ] as const) {
    const { lines } = await open(context, 120, true, limits(23), height);
    const text = (await lines()).map((line) => line.trim());
    expect(text[text.findIndex((line) => line.startsWith("Claude plan")) + 1]?.slice(0, 19)).toBe(below);
    expect(text.findLast(Boolean)).toStartWith("Claude Opus 5.6");
  }
});

test("a provider that doesn't tell its limits has no plan", async () => {
  const { lines } = await open(prepare());
  expect((await lines()).join("\n")).not.toContain("plan");
});

test("no value is cut, also in a narrow terminal", async () => {
  for (const terminal of [120, 80, 60, 50]) {
    const context = prepare();
    context.server.contextUsage = async () => answer();
    const { lines } = await open(context, terminal, true, limits(23));
    const text = await lines();
    // The margin at the right stays free.
    expect(Math.max(...text.map((line) => Bun.stringWidth(line)))).toBeLessThanOrEqual(Math.min(88, terminal - 2) - 2);
    for (const value of ["27.9%", "~77,000", "70.0%", "107,520", "98.3%", "1,467", "90,000", "\u2248 $0.07", "77% left", "33% of the time is gone"])
      expect([terminal, value, text.join("\n").includes(value)]).toEqual([terminal, value, true]);
  }
});

test("says so when OpenCode can't tell, and still shows the session", async () => {
  const { lines } = await open(prepare());
  const text = (await lines()).join("\n");
  expect(text).toContain("This version of OpenCode doesn't tell what fills the context");
  expect(text).not.toContain("Last request");
  expect(text).toMatch(/Total +6,800/);
});

test("follows the session while it is open, one question at a time", async () => {
  const context = prepare();
  let count = 0;
  let going = 0;
  let most = 0;
  context.server.contextUsage = async () => {
    most = Math.max(most, ++going);
    await Bun.sleep(2);
    going--;
    return answer(100_000 + ++count);
  };
  const { lines } = await open(context);
  await lines();
  for (let step = 0; step < 5; step++) context.emit("session.step.ended", { sessionID: "main" });
  context.emit("session.step.ended", { sessionID: "child" });
  await Bun.sleep(20);
  expect([count, most]).toEqual([3, 1]);
  expect((await lines()).join("\n")).toContain("100,003 / 400,000");
  // A question that fails later doesn't take away what is known.
  context.server.contextUsage = async () => Promise.reject(new Error("no"));
  context.emit("session.step.ended", { sessionID: "main" });
  expect((await lines()).join("\n")).toContain("100,003 / 400,000");
});

test("a click on the card opens it, and only then it says so", async () => {
  const context = prepare();
  let opened = 0;
  const { screen, rows } = await draw(context, () => (
    <SessionCard sessionID="main" prices={PRICES} fullTokens={false} onOpen={() => opened++} />
  ));
  await rows();
  await screen.mockMouse.moveTo(6, 2);
  // While the card loads, its rows are made again, and a click can fall between the old ones and the new ones.
  for (let hit = -1; hit !== (hit = screen.renderer.hitTest(6, 2)) || hit === 0; ) {
    await Bun.sleep(40);
    await screen.renderOnce();
  }
  await screen.renderOnce();
  expect(screen.captureCharFrame()).toContain("click for details");
  await screen.mockMouse.click(6, 2);
  expect(opened).toBe(1);
  await screen.mockMouse.moveTo(39, 30);
  await screen.renderOnce();
  expect(screen.captureCharFrame()).not.toContain("click for details");
});
