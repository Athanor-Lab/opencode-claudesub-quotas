/** @jsxImportSource @opentui/solid */
import { describe, expect, test } from "bun:test";
import { createSignal } from "solid-js";
import { createContext, draw, FOOTER_WIDTH, THEME, tokens, watchTimers } from "./test-sidebar.js";
import { PlanCard, SessionCard } from "./cards.js";
import { parsePrices } from "./session.js";
import type { QuotaRow, QuotaState } from "./types.js";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const HOUR = 3_600_000;
const after = (ms: number) => new Date(NOW + ms).toISOString();
const PRICES = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7");

const row = (label: string, percent: number, resetsAt: string | null = null): QuotaRow => ({
  id: label,
  label,
  percent,
  resetsAt,
  severity: "normal",
});
const plan = (state: Partial<QuotaState> = {}): QuotaState => ({
  name: "Claude",
  rows: [row("5-hour limit", 34, after(2 * HOUR)), row("Weekly \u00b7 all models", 77, after(13 * HOUR))],
  plan: "Ultra",
  fetchedAtMs: NOW,
  error: null,
  ...state,
});
const drawPlan = (state: Partial<QuotaState> = {}, options = {}) =>
  draw(createContext(options), () => <PlanCard state={plan(state)} now={NOW} />, FOOTER_WIDTH);

describe("Session", () => {
  test("shows the model and one row for each kind of token", async () => {
    const context = createContext();
    const model = { id: "opus", providerID: "claude-agent", variant: "high" };
    context.addSession({ id: "main", model, tokens: tokens(212, 345, 678, 900) });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    const labels = (await rows()).map((text) => text.trim().split(/\s{2,}/)[0]);
    expect(labels).toEqual([
      "Claude Opus 5.6",
      "\u2191 input",
      "\u2193 output",
      "\u25c6 cache write",
      "\u03a3 total",
      "\u25c7 cache read",
      "$ list price",
    ]);
    expect((await rows())[1]).toEndWith(" 212");
    expect((await rows())[0]).toEndWith("\u25cf\u25cf\u25cf\u25cb\u25cb high");
  });

  test("doesn't tell an effort that is only the model's own", async () => {
    const context = createContext();
    context.addSession({ id: "main", model: { id: "opus", providerID: "claude-agent", variant: "default" } });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await rows())[0]!.trimEnd()).toBe("Claude Opus 5.6");
  });

  test("has no cost before the first token", async () => {
    const context = createContext();
    context.addSession({ id: "main" });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await rows()).join("\n")).not.toContain("$");
    context.setStore("info", "main", "tokens", tokens(500_000));
    expect((await rows()).at(-1)).toMatch(/^\$ list price +\u2248 \$2\.00$/);
  });

  test("prices a subagent that works in a folder OpenCode didn't load", async () => {
    const context = createContext();
    context.addSession({ id: "main", tokens: tokens(500_000) });
    const location = { directory: "/project/.worktrees/one" };
    context.addSession({ id: "sub", parentID: "main", tokens: tokens(500_000), location } as never);
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await rows()).at(-1)).toMatch(/^\$ list price +\u2248 \$4\.00$/);
  });

  test("writes all the digits when asked", async () => {
    const context = createContext();
    context.addSession({ id: "main", tokens: tokens(524_454, 0, 0, 18_751_654) });
    const [isFull, setFull] = createSignal(false);
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={isFull()} />);
    expect((await rows())[1]).toEndWith(" 524K");
    setFull(true);
    expect((await rows())[1]).toEndWith(" 524,454");
    expect((await rows())[5]).toEndWith(" 18,751,654");
  });

  test("counts the open session and what is below it, not its whole family", async () => {
    const context = createContext();
    context.addSession({ id: "main", tokens: tokens(1000) });
    context.addSession({ id: "agent", parentID: "main", tokens: tokens(200) });
    context.addSession({ id: "helper", parentID: "agent", tokens: tokens(30) });
    context.addSession({ id: "other", parentID: "main", tokens: tokens(4) });
    const inputOf = async (sessionID: string) => {
      const { rows } = await draw(context, () => (
        <SessionCard sessionID={sessionID} prices={PRICES} fullTokens={false} />
      ));
      return (await rows())[1]!.split(/\s+/).at(-1);
    };
    expect(await inputOf("agent")).toBe("230");
    expect(await inputOf("helper")).toBe("30");
    expect(await inputOf("main")).toBe("1.2K");
  });

  test("a subagent without a price doesn't hide the cost of the others", async () => {
    const context = createContext();
    const model = { id: "mystery", providerID: "claude-agent" };
    context.addSession({ id: "main", tokens: tokens(1_000_000) });
    context.addSession({ id: "agent", parentID: "main", model, tokens: tokens(5) });
    const main = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await main.rows()).at(-1)).toMatch(/^\$ list price +\u2265 \$4\.00$/);
    const agent = await draw(context, () => <SessionCard sessionID="agent" prices={PRICES} fullTokens={false} />);
    expect((await agent.rows()).at(-1)).toMatch(/cache read/);
  });

  test("counts the other models that its subagents used", async () => {
    const context = createContext();
    const model = (id: string, variant?: string) => ({ id, providerID: "claude-agent", variant });
    context.addSession({ id: "main", model: model("opus", "max"), tokens: tokens(1) });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    context.addSession({ id: "same", parentID: "main", model: model("opus", "low"), tokens: tokens(1) });
    context.addSession({ id: "unused", parentID: "main", model: model("sonnet") });
    expect((await rows())[0]).toMatch(/^Claude Opus 5\.6 +\u25cf{5} max$/);
    context.addSession({ id: "a", parentID: "main", model: model("haiku"), tokens: tokens(0, 0, 0, 5) });
    context.addSession({ id: "b", parentID: "a", model: model("haiku"), tokens: tokens(5) });
    expect((await rows())[0]).toMatch(/^Claude Opus 5\.6 \+1 +\u25cf{5} max$/);
    context.addSession({ id: "c", parentID: "main", model: model("sonnet"), tokens: tokens(5) });
    context.setStore("models", 0, "name" as never, "A model with a very long name" as never);
    expect((await rows())[0]).toMatch(/^A model with a v\S*\u2026 \+2 +\u25cf{5} max$/);
  });

  test("tells the longest of the replies in the chart", async () => {
    const context = createContext();
    const reply = (output: number) => ({ type: "assistant", tokens: tokens(0, output), time: { created: 0 } });
    // The first one is too old for the chart.
    const messages = [reply(900_000), ...Array.from({ length: 32 }, () => reply(10)), reply(42_400)];
    context.addSession({ id: "main", messages });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await rows()).at(-1)).toMatch(/^output per reply +max 42K$/);
  });

  test("red is only for what goes wrong", async () => {
    const context = createContext();
    const reply = { type: "assistant", tokens: tokens(0, 10), time: { created: 0 } };
    context.addSession({ id: "main", tokens: tokens(1, 2, 3, 4), messages: [reply, reply] });
    const { screen, styleOf } = await draw(context, () => (
      <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />
    ));
    const colorOf = async (words: string) => (await styleOf(words))!.fg.toInts();
    const { text, hue } = THEME;
    expect(await colorOf("\u2193")).toEqual(hue.accent[200].toInts());
    expect(await colorOf("\u2588")).toEqual(hue.accent[200].toInts());
    expect(await colorOf("\u25c7")).toEqual(await colorOf("cache read"));
    expect(await colorOf("$0.00")).toEqual(text.base.toInts());
    expect((await styleOf("$0.00"))!.attributes & 1).toBe(1);
    const used = screen.captureSpans().lines.flatMap((line) => line.spans.map((span) => span.fg.toInts().join()));
    expect(used).not.toContain(text.feedback.error.base.toInts().join());
    expect(used).not.toContain(text.feedback.success.base.toInts().join());
  });

  test("after a change of model, tokens keep the price of the model that used them", async () => {
    const context = createContext();
    const prices = parsePrices("claude-opus-5-6\t0.000004\t0.00002\t0.000005\t2E-7\nhaiku\t1E-7\t5E-7\t1.25E-7\t1E-8");
    const reply = (id: string, created: number, used: object) => ({
      id: `${created}`,
      type: "assistant",
      model: { id, providerID: "claude-agent" },
      time: { created },
      tokens: used,
    });
    const written = [reply("opus", 1, tokens(0, 1_000_000)), reply("haiku", 2, tokens(0, 1_000_000))];
    context.stored["main"] = written.slice(0, 1) as never;
    // Another model was chosen, and Opus still wrote everything.
    const haiku = { id: "haiku", providerID: "claude-agent" };
    context.addSession({ id: "main", model: haiku, tokens: tokens(0, 1_000_000), messages: written.slice(0, 1) });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={prices} fullTokens={false} />);
    const cost = async () =>
      (await rows())
        .find((text) => text.startsWith("$"))!
        .split(" ")
        .at(-1);
    await Bun.sleep(20);
    expect(await cost()).toBe("$20.00");

    context.stored["main"] = written as never;
    context.addSession({ id: "main", model: haiku, tokens: tokens(0, 2_000_000), messages: written });
    await rows();
    await Bun.sleep(20);
    expect(await cost()).toBe("$20.50");
  });

  test("draws the replies once there are two", async () => {
    const context = createContext();
    const reply = (output: number) => ({ type: "assistant", tokens: tokens(0, output), time: { created: 0 } });
    context.addSession({ id: "main", messages: [reply(10), reply(80)] });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    expect((await rows()).at(-2)!.trimEnd()).toBe("\u2581\u2588");
    expect((await rows()).at(-1)).toStartWith("output per reply");
  });
});

const CODER = "\u{1f469}\u200d\u{1f4bb}";
const LONG_NAMES = [
  "A model with a name that is far too long",
  "\u65e5\u672c\u8a9e\u306e\u3068\u3066\u3082\u9577\u3044\u30e2\u30c7\u30eb\u306e\u540d\u524d\u3067\u3059\u3088\u306d",
  CODER.repeat(25),
  "e\u0301".repeat(60),
];

test.each(LONG_NAMES)("a long name stays on its row: %s", async (name) => {
  const context = createContext();
  context.setStore("models", [{ id: "opus", providerID: "claude-agent", name }]);
  context.addSession({
    id: "main",
    model: { id: "opus", providerID: "claude-agent", variant: "xhigh" },
    tokens: tokens(1),
  });
  const session = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
  expect((await session.rows())[0]).toMatch(/\u2026 +\u25cf\u25cf\u25cf\u25cf\u25cb xhigh$/);
  expect(await session.rows()).toHaveLength(6);
  context.setStore("info", "main", "model", { id: "opus", providerID: "claude-agent", variant: undefined });
  expect((await session.rows())[0]).toMatch(/\u2026 *$/);
  expect(await session.rows()).toHaveLength(6);

  const at = [after(2 * HOUR), after(150 * HOUR)] as const;
  const money = { ...row(name, 0), percent: null, amount: { value: 1234.5, unit: "points" } };
  const texts = await (
    await drawPlan({ plan: null, rows: [row(name, 100, at[0]), row(name, 3, at[1]), money] })
  ).rows();
  expect(texts).toHaveLength(5);
  expect(texts[0]).toMatch(/\u2026 \u21bb 2h +100%$/);
  expect(texts[2]).toMatch(/\u2026 \u21bb 6d 6h +3%$/);
  expect(texts[4]).toMatch(/\u2026 +1,234\.5 points$/);

  const failed = await drawPlan({ name, plan: name, rows: [], fetchedAtMs: null, error: "format" });
  expect(await failed.rows()).toHaveLength(3);
});

test("a long error stays on its row", async () => {
  const card = await drawPlan({ name: "Vercel AI Gateway", plan: null, rows: [], fetchedAtMs: null, error: "format" });
  expect(await card.rows()).toEqual(["Unknown response from Vercel AI \u2026"]);
});

describe("plan", () => {
  test("shows each limit with its bar", async () => {
    const { rows, title } = await drawPlan();
    expect(await title()).toBe("Claude plan");
    const texts = await rows();
    expect(texts).toHaveLength(6);
    expect(texts[0]).toMatch(/^Plan +\u2726 Ultra$/);
    expect(texts[2]).toMatch(/^5-hour limit \u21bb 2h +34%$/);
    expect(texts[4]).toMatch(/^Weekly \u00b7 all models \u21bb 13h +77%$/);
  });

  test("a limit that is almost used up doesn't look used up", async () => {
    const card = await drawPlan({ plan: null, rows: [row("Almost", 99.8), row("Barely", 0.2)] });
    const texts = await card.rows();
    expect(texts[0]).toMatch(/ 99%$/);
    expect(texts[2]).toMatch(/ <1%$/);
    const { lines } = card.screen.captureSpans();
    const end = lines[2]!.spans.find((span) => span.text === "\ue0b4");
    expect(end!.fg.toInts()).not.toEqual(THEME.text.feedback.error.base.toInts());
  });

  test("marks how much of the window is gone, over the bar's own colors", async () => {
    const windowMs = 5 * HOUR;
    const used = { ...row("Used", 80, after(2.5 * HOUR)), windowMs };
    const unused = { ...row("Unused", 10, after(1.25 * HOUR)), windowMs };
    const card = await drawPlan({ plan: null, rows: [used, unused, row("Unknown", 50, after(HOUR))] });
    const texts = await card.rows();
    expect(texts[1]!.indexOf("\u2502")).toBe(16);
    expect(texts[3]!.indexOf("\u2502")).toBe(24);
    expect(texts[5]).not.toContain("\u2502");
    // The line at the sides of the card is the same character.
    const mark = (line: number) =>
      card.screen.captureSpans().lines[line]!.spans.filter((span) => span.text === "\u2502")[1]!;
    expect(mark(2).fg.toInts()).toEqual(THEME.text.base.toInts());
    const { bg } = card.screen.captureSpans().lines[2]!.spans.find((span) => span.text.startsWith("\u2588"))!;
    expect(mark(2).bg.toInts()[3]).toBe(255);
    expect(mark(2).bg.toInts()).not.toEqual(mark(4).bg.toInts());
    expect(mark(4).bg.toInts()).toEqual(bg.toInts());
    expect(mark(2).bg.toInts()).not.toEqual(bg.toInts());
  });

  test("is as wide as the cards above it", async () => {
    const context = createContext();
    context.addSession({ id: "main" });
    const session = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} fullTokens={false} />);
    const widthOf = (rows: string[]) => Bun.stringWidth(rows[0]!);
    const planRows = await (await drawPlan()).rows();
    expect(widthOf(planRows)).toBe(widthOf(await session.rows()));
    expect(planRows[3]!.trimEnd()).toHaveLength(33);
  });

  test("every limit has a bar, also one that wasn't used yet", async () => {
    const model = (percent: number) => ({ ...row("Weekly \u00b7 Fable", percent), isSingleModel: true });
    const lineCount = async (...rows: QuotaRow[]) => (await (await drawPlan({ plan: null, rows })).rows()).length;
    expect(await lineCount(model(0))).toBe(2);
    expect(await lineCount(model(0.3))).toBe(2);
    expect(await lineCount(row("5-hour limit", 0), row("Weekly \u00b7 all models", 0), model(0))).toBe(6);
  });

  test("a limit that doesn't count messages is shown like the others", async () => {
    const limits = [row("Chat", 10, after(HOUR)), row("Completions", 100, after(HOUR))];
    const drawn = async (rows: QuotaRow[]) => (await drawPlan({ plan: null, rows })).rows();
    expect(await drawn([limits[0]!, { ...limits[1]!, isOtherUse: true }])).toEqual(await drawn(limits));
  });

  test("its title says how old the numbers are, after five minutes", async () => {
    const titleAt = async (minutes: number, name = "Claude") =>
      (await drawPlan({ name, fetchedAtMs: NOW - minutes * 60_000 })).title();
    expect(await titleAt(4.9)).toBe("Claude plan");
    expect(await titleAt(5)).toBe("Claude plan");
    expect(await titleAt(14.5)).toBe("Claude plan \u00b7 14m ago");
    expect(await titleAt(130)).toBe("Claude plan \u00b7 2h 10m ago");
    expect(await titleAt(14, "A provider with quite a long name")).toBe("A provider with quit\u2026 \u00b7 14m ago");
    expect(await (await drawPlan({ fetchedAtMs: null, error: "network" })).title()).toBe("Claude plan");
  });

  test("limits that reset together share one line", async () => {
    const at = after(13 * HOUR);
    const { rows } = await drawPlan({ plan: null, rows: [row("One", 1, at), row("Two", 2, at)] });
    const texts = await rows();
    expect(texts[0]).toMatch(/^One +1%$/);
    expect(texts.at(-1)).toMatch(/^\u21bb resets in 13h +\w{3} \d\d:\d\d$/);
  });

  test("has a timer only while the plan's name moves", async () => {
    const timers = watchTimers(100);
    await drawPlan({}, { animate: false });
    await drawPlan({ plan: "Free" });
    await drawPlan({ plan: null });
    expect(timers()).toBe(0);
    const pretended = createContext();
    const { screen } = await draw(pretended, () => <PlanCard state={plan()} now={NOW} />, FOOTER_WIDTH);
    expect(timers()).toBe(1);
    // Nor while nobody looks.
    pretended.listeners.blur.forEach((run) => run());
    expect(timers()).toBe(0);
    pretended.listeners.focus.forEach((run) => run());
    expect(timers()).toBe(1);
    await screen.dispose();
    expect(timers()).toBe(0);
    expect(pretended.listeners.focus.size + pretended.listeners.blur.size).toBe(0);
  });

  test("says that it is loading, and what went wrong", async () => {
    expect((await (await drawPlan({ plan: null, rows: [], fetchedAtMs: null })).rows())[0]).toStartWith("Loading...");
    const failed = await drawPlan({ plan: null, rows: [], fetchedAtMs: null, error: "no_credentials" });
    expect((await failed.rows())[0]).toStartWith("Not signed in: claude auth login");
  });
});
