/** @jsxImportSource @opentui/solid */
import type { OpenCodeEvent } from "@opencode/client";
import { describe, expect, test } from "bun:test";
import { createContext, draw, THEME, tokens, watchTimers, type PretendedContext } from "./test-sidebar.js";
import { ActivityCard } from "./activity-card.js";
import { createSignal } from "solid-js";
import { createActivityTracker } from "./activity.js";
import type { Pause } from "./pause.js";

const user = (created: number) => ({ id: `user-${created}`, type: "user", time: { created } });

const step = (created: number, output: number) => ({
  id: `step-${created}`,
  type: "assistant",
  time: { created, completed: created + 1 },
  content: [],
  tokens: tokens(0, output),
});

/** A card with what its sessions did. */
async function show(context: PretendedContext, events: Array<[type: string, data: object]> = [], sessionID = "main") {
  const tracker = createActivityTracker();
  const emit = (type: string, data: object) =>
    tracker.handle({ type, data: { sessionID, ...data }, created: Date.now() } as unknown as OpenCodeEvent, Date.now());
  for (const [type, data] of events) emit(type, data);
  return {
    emit,
    ...(await draw(context, () => <ActivityCard sessionID={sessionID} tracker={tracker} fullTokens={false} />)),
  };
}

const IDLE = /^\u25cc Idle +$/;

test("says that it is idle while nothing works, above what is left of the last prompt", async () => {
  const context = createContext();
  context.addSession({ id: "main", messages: [user(0)] });
  const { rows, emit } = await show(context);
  expect(await rows()).toEqual([expect.stringMatching(IDLE)]);

  context.setStore("active", "main", true);
  expect((await rows())[0]).toStartWith("\u25cc working");
  expect(await rows()).toHaveLength(1);
  emit("session.tool.input.started", { id: "a", name: "write" });
  emit("session.tool.called", { id: "a", input: { path: "/project/a.txt", content: "" } });
  emit("session.tool.success", { id: "a" });
  context.setStore("active", "main", false);
  expect(await rows()).toEqual([expect.stringMatching(IDLE), expect.stringMatching(/^\u2713 a\.txt/)]);
  // The session waits, but its subagent works.
  context.addSession({ id: "child", parentID: "main", running: true });
  expect((await rows()).join("\n")).not.toContain("Idle");
});

test("says that a session waits for the user, and stands still", async () => {
  for (const kind of ["forms", "permissions"] as const) {
    const context = createContext();
    context.addSession({ id: "main", running: true, messages: [user(0)] });
    context.addSession({ id: "child", parentID: "main", title: "Read the files", agent: "general", running: true });
    const timers = watchTimers(125);
    const { rows } = await show(context, [["session.tool.input.started", { id: "a", name: "question" }]]);
    expect((await rows())[0]).toStartWith("\u25b8 question");
    expect(timers()).toBe(1);

    context.setStore(kind, "main", [{ id: "q" }]);
    expect((await rows())[0]!.trimEnd()).toBe("? waiting for you");
    // Its subagent still works.
    expect(timers()).toBe(1);
    context.setStore(kind, "child", [{ id: "r" }]);
    await Bun.sleep(150);
    expect((await rows()).map((row) => row.trimEnd())).toEqual([
      "? waiting for you",
      expect.stringMatching(/^\u2699 Read the files +\?$/),
      "  general \u00b7 waiting for you",
    ]);
    expect(timers()).toBe(0);
    context.setStore(kind, { main: [], child: [] });
    expect((await rows())[0]).toStartWith("\u25b8 question");
    expect(timers()).toBe(1);
  }
});

test("says when a stopped session and its subagents resume, and stands still", async () => {
  const context = createContext();
  context.addSession({ id: "main", running: true, messages: [user(0)] });
  context.addSession({ id: "child", parentID: "main", title: "Read the files", agent: "general", running: true });
  const [pauses, setPauses] = createSignal<Pause[]>([]);
  const tracker = createActivityTracker();
  const emit = (type: string, data: object) =>
    tracker.handle({ type, data: { sessionID: "main", ...data }, created: Date.now() } as unknown as OpenCodeEvent, Date.now());
  emit("session.tool.input.started", { id: "a", name: "subagent" });
  const timers = watchTimers(125);
  const { rows } = await draw(context, () => <ActivityCard sessionID="main" tracker={tracker} fullTokens={false} pauses={pauses()} />);
  const plain = async () => (await rows()).map((row) => row.trimEnd().replace(/ {2,}(?=\S)/g, "  "));
  expect(await plain()).toEqual([expect.stringMatching(/^\u25cc working/), expect.stringMatching(/^\u2699 Read the files/), "  general \u00b7 working"]);
  expect(timers()).toBe(1);

  // Only the subagent makes requests now, and the main session waits for it.
  const pause: Pause = { limit: { label: "5-hour limit", percent: 98 }, sinceMs: Date.now(), untilMs: Date.now() + 7_830_000, sessions: ["child"] };
  setPauses([pause]);
  await Bun.sleep(150);
  expect(await plain()).toEqual([
    "\u2016 stopped  5-hour 98%",
    expect.stringMatching(/^ {2}resumes at .*\d\d:\d\d {2}in 2h 10m$/),
    expect.stringMatching(/^\u2699 Read the files {2}\u2016$/),
    "  general \u00b7 stopped",
  ]);
  expect(timers()).toBe(0);

  setPauses([{ ...pause, limit: null, untilMs: null, sessions: ["main", "child"] }]);
  expect((await plain()).slice(0, 3)).toEqual([expect.stringMatching(/^\u2016 stopped by you {2}since /), "  until you let it go on", "  2 agents wait"]);
  setPauses([]);
  expect((await plain())[0]).toStartWith("\u25cc working");
  expect(timers()).toBe(1);
});

test("has no timer of any pace while it is idle, and one color", async () => {
  const context = createContext();
  context.addSession({ id: "main" });
  const timers = watchTimers();
  // The screen of a test may have its own.
  await draw(context, () => <box />);
  const ofScreen = timers();
  const { styleOf } = await show(context);
  expect(timers()).toBe(2 * ofScreen);
  expect(context.listeners.focus.size + context.listeners.blur.size).toBe(0);
  const idle = (await styleOf("Idle"))!;
  expect(idle.text).toStartWith("\u25cc Idle");
  // Drawn again with the other labels' color.
  context.setStore("active", "main", true);
  expect((await styleOf("working"))!.fg.toInts()).toEqual(idle.fg.toInts());
});

test("shows the reply, the tools and the files", async () => {
  const context = createContext();
  context.addSession({ id: "main", running: true, messages: [user(0)] });
  const { rows } = await show(context, [
    ["session.tool.input.started", { id: "a", name: "write" }],
    ["session.tool.called", { id: "a", input: { path: "/project/notes/a.txt", content: "x".repeat(24) } }],
    ["session.tool.success", { id: "a" }],
    ["session.tool.input.started", { id: "b", name: "shell" }],
    ["session.tool.called", { id: "b", input: { command: "bun test --watch --with-a-very-long-option" } }],
    ["session.text.delta", { delta: "x".repeat(400) }],
  ]);
  const texts = await rows();
  expect(texts).toHaveLength(4);
  expect(texts[0]).toMatch(/^\u25b8 shell bun test --watch.*\u2026 {2}. 0s$/);
  expect(texts[1]).toMatch(/^\u00b6 reply +. 0s$/);
  expect(texts[2]).toMatch(/~100 tok$/);
  expect(texts[3]).toMatch(/^\u2713 notes\/a\.txt +~6 tok$/);
});

test("shows a subagent, which opens on click", async () => {
  const context = createContext();
  context.addSession({ id: "main", messages: [user(0)] });
  const time = { created: 0, updated: 5_000, busy: 1_000, idle: 5_000 };
  context.addSession({
    id: "child",
    parentID: "main",
    title: "Review the change",
    outcome: "failed",
    agent: "general",
    time,
    messages: [user(990), step(1_005, 12)],
  });
  const { rows, screen } = await show(context);
  const [, ...texts] = await rows();
  expect(texts[0]).toMatch(/^\u2699 Review the change +\u2717 4s$/);
  expect(texts[1]).toMatch(/^  general \u00b7 failed +12 tok$/);
  await screen.mockMouse.click(6, 2);
  expect(context.opened).toEqual([{ type: "session", sessionID: "child" }]);
});

test("leaves two columns between a text that is cut and the value beside it", async () => {
  const context = createContext();
  context.addSession({ id: "main", messages: [user(0)] });
  const busy = Date.now() - 8_000;
  const time = { created: busy, updated: busy, busy };
  const messages = [user(busy), step(busy + 5, 7_663)];
  context.addSession({
    id: "child",
    parentID: "main",
    title: "x".repeat(40),
    agent: "general",
    running: true,
    time,
    messages,
  });
  const { rows } = await show(context, [
    ["session.tool.input.started", { sessionID: "child", id: "a", name: "shell" }],
    [
      "session.tool.called",
      { sessionID: "child", id: "a", input: { command: "sleep 20 && echo a very long command" } },
    ],
  ]);
  const texts = await rows();
  expect(texts[0]).toMatch(/^\u2699 x+\u2026 {2}. 8s$/);
  expect(texts[1]).toMatch(/^ {2}general \u00b7 shell \S*\u2026 {2}7\.7K tok$/);
});

test("writing a file isn't an error", async () => {
  const context = createContext();
  context.addSession({ id: "main", running: true });
  const { styleOf } = await show(context, [
    ["session.tool.input.started", { id: "a", name: "write" }],
    ["session.tool.called", { id: "a", input: { path: "/project/a.txt", content: "" } }],
  ]);
  expect((await styleOf("\u270e"))!.fg.toInts()).toEqual(THEME.text.feedback.info.base.toInts());
});

test.each(["\u65e5\u672c\u8a9e\u306e\u8a71".repeat(8), "\u{1f469}\u200d\u{1f4bb}".repeat(30), "e\u0301".repeat(70)])(
  "a long name stays on its row: %s",
  async (name) => {
    const context = createContext();
    context.addSession({ id: "main", running: true, messages: [user(0)] });
    context.addSession({ id: "child", parentID: "main", title: name, agent: name, running: true });
    const { rows } = await show(context, [
      ["session.tool.input.started", { id: "a", name: "write" }],
      ["session.tool.called", { id: "a", input: { path: `/project/${name}`, content: "x" } }],
      ["session.tool.success", { id: "a" }],
      ["session.tool.input.started", { id: "b", name: "shell" }],
      ["session.tool.called", { id: "b", input: { command: name } }],
    ]);
    const texts = await rows();
    expect(texts).toHaveLength(4);
    expect(texts[0]).toMatch(/\u2026 +. 0s$/);
    expect(texts[1]).toMatch(/^\u2713 \u2026.* ~1 tok$/);
    expect(texts[2]).toMatch(/^\u2699 .*\u2026 +. \d+\w \d+\w$/);
  },
);

test("has a timer only while something works, and draws once more at the end", async () => {
  const timers = watchTimers(125);
  const context = createContext();
  context.addSession({ id: "main", messages: [user(0)] });
  const { rows, emit } = await show(context);
  expect(timers()).toBe(0);

  context.addSession({ id: "child", parentID: "main", running: true });
  expect(timers()).toBe(1);
  context.setStore("active", "main", true);
  expect(timers()).toBe(1);
  context.setStore("active", { main: false, child: false });
  // Comes right after the end, so only the last drawing shows it.
  emit("session.tool.input.started", { id: "a", name: "write" });
  emit("session.tool.called", { id: "a", input: { path: "/project/last.txt", content: "" } });
  emit("session.tool.success", { id: "a" });
  await Bun.sleep(300);
  expect(timers()).toBe(0);
  expect((await rows())[1]).toStartWith("\u2713 last.txt");
});

describe("a subagent's last round", () => {
  /** Woken up twice: it worked for a minute, then again from `busy`. */
  // A subagent that finishes leaves the card, and one that failed stays.
  function wokenTwice(busy: number, messages: object[], info: object = {}) {
    const context = createContext();
    context.addSession({ id: "main", messages: [user(0)] });
    const time = { created: 1_000, updated: busy + 4_000, busy, idle: busy + 4_000 };
    const total = tokens(0, 1_827_048);
    context.addSession({
      id: "child",
      parentID: "main",
      agent: "general",
      tokens: total,
      time,
      messages,
      outcome: "failed",
      ...info,
    });
    return context;
  }
  const round = (busy: number) => [user(busy - 5), step(busy + 5, 300), step(busy + 2_000, 45)];
  const BEFORE = [user(995), step(1_005, 1_000_000), { type: "idle", time: { created: 60_000 } }];

  test("time and tokens are of the same round, once finished", async () => {
    const { rows } = await show(wokenTwice(100_000, [...BEFORE, ...round(100_000)]));
    const [, ...texts] = await rows();
    expect(texts[0]).toEndWith("\u2717 4s");
    expect(texts[1]).toMatch(/^  general \u00b7 failed +345 tok$/);
  });

  test("and while it works", async () => {
    const busy = Date.now() - 7_000;
    const { rows } = await show(wokenTwice(busy, [...BEFORE, ...round(busy)], { running: true }));
    const texts = await rows();
    // A busy computer can take a while to draw it.
    expect(texts[0]).toMatch(/ [7-9]s$/);
    expect(texts[1]).toMatch(/ 345 tok$/);
  });

  test("a round that just started counts from its own start, before the session is read again", async () => {
    const context = wokenTwice(1_000, BEFORE, { running: true });
    const { rows, emit } = await show(context);
    emit("session.execution.started", { sessionID: "child" });
    await Bun.sleep(150);
    const texts = await rows();
    expect(texts[0]).toEndWith(" 0s");
    // Its first step tells the tokens when it ends.
    expect(texts[1]!.trimEnd()).toBe("  general \u00b7 working");
  });

  test("asks for the messages it missed, and shows no number until it has them", async () => {
    const messages = [user(99_995), step(100_005, 300), step(101_000, 7), step(102_000, 30), step(103_000, 8)];
    const context = wokenTwice(100_000, messages.slice(-1));
    context.stored["child"] = [...BEFORE, ...messages] as never;
    const { rows } = await show(context);
    expect((await rows())[2]!.trimEnd()).toBe("  general \u00b7 failed");
    await Bun.sleep(30);
    expect((await rows())[2]).toMatch(/ 345 tok$/);
    // Only as far back as the round's start.
    expect(context.reads).toEqual(["sync child", "list child", "list child", "list child"]);
  });

  test("never shows part of a round when the rest can't be read", async () => {
    const context = wokenTwice(100_000, [step(102_000, 45)]);
    const { rows } = await show(context);
    await Bun.sleep(30);
    expect((await rows())[2]!.trimEnd()).toBe("  general \u00b7 failed");
    expect(context.reads).toEqual(["sync child", "list child"]);
  });
});
