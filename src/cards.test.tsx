/** @jsxImportSource @opentui/solid */
import { describe, expect, test } from "bun:test";
import { createContext, draw, FOOTER_WIDTH, tokens, watchTimers } from "./test-sidebar.js";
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
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} />);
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

  test("counts the open session and what is below it, not its whole family", async () => {
    const context = createContext();
    context.addSession({ id: "main", tokens: tokens(1000) });
    context.addSession({ id: "agent", parentID: "main", tokens: tokens(200) });
    context.addSession({ id: "helper", parentID: "agent", tokens: tokens(30) });
    context.addSession({ id: "other", parentID: "main", tokens: tokens(4) });
    const inputOf = async (sessionID: string) => {
      const { rows } = await draw(context, () => <SessionCard sessionID={sessionID} prices={PRICES} />);
      return (await rows())[1]!.split(/\s+/).at(-1);
    };
    expect(await inputOf("agent")).toBe("230");
    expect(await inputOf("helper")).toBe("30");
    expect(await inputOf("main")).toMatch(/^1.?234$/);
  });

  test("a subagent without a price doesn't hide the cost of the others", async () => {
    const context = createContext();
    const model = { id: "mystery", providerID: "claude-agent" };
    context.addSession({ id: "main", tokens: tokens(1_000_000) });
    context.addSession({ id: "agent", parentID: "main", model, tokens: tokens(5) });
    const main = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} />);
    expect((await main.rows()).at(-1)).toMatch(/^\$ list price +\u2265 \$4.00$/);
    const agent = await draw(context, () => <SessionCard sessionID="agent" prices={PRICES} />);
    expect((await agent.rows()).at(-1)).toMatch(/cache read/);
  });

  test("draws the replies once there are two", async () => {
    const context = createContext();
    const reply = (output: number) => ({ type: "assistant", tokens: tokens(0, output), time: { created: 0 } });
    context.addSession({ id: "main", messages: [reply(10), reply(80)] });
    const { rows } = await draw(context, () => <SessionCard sessionID="main" prices={PRICES} />);
    expect((await rows()).at(-2)!.trimEnd()).toBe("\u2581\u2588");
    expect((await rows()).at(-1)).toStartWith("output per reply");
  });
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
