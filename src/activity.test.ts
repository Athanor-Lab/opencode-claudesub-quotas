import type { OpenCodeEvent } from "@opencode/client";
import { expect, test } from "bun:test";
import {
  agentState,
  createActivityTracker,
  createReplyWatcher,
  pathOf,
  SPEED_SAMPLES,
  speedOf,
  targetOf,
} from "./activity.js";
import { truncateEnd, truncateStart } from "./columns.js";
import { formatElapsed } from "./format.js";

const S = "ses_1";

function follow(...events: Array<[type: string, data?: object, atMs?: number]>) {
  const tracker = createActivityTracker();
  for (const [type, data, atMs] of events) {
    tracker.handle({ type, data: { sessionID: S, ...data } } as unknown as OpenCodeEvent, atMs ?? 0);
  }
  return tracker.get(S)!;
}

test("a reply ends once per prompt, and subagents don't count", () => {
  const sessions: Record<string, { parentID?: string }> = { main: {}, agent: { parentID: "main" } };
  let prompt = "first";
  const watch = createReplyWatcher(
    (id) => sessions[id],
    () => prompt,
  );
  const ends = (type: string, sessionID: string) => watch({ type, data: { sessionID } } as unknown as OpenCodeEvent);

  expect(ends("session.tool.success", "main")).toBe(false);
  expect(ends("session.execution.succeeded", "main")).toBe(true);
  expect(ends("session.execution.succeeded", "agent")).toBe(false);
  // The turn that answers the subagent's report.
  expect(ends("session.execution.succeeded", "main")).toBe(false);
  prompt = "second";
  expect(ends("session.execution.interrupted", "main")).toBe(true);
  expect(ends("session.execution.succeeded", "unknown")).toBe(false);
});

test("counts reasoning and reply while they stream", () => {
  const start: [string, object?][] = [
    ["session.execution.started"],
    ["session.reasoning.started"],
    ["session.reasoning.delta", { delta: "12345678" }],
  ];
  expect(follow(...start).stream).toEqual({ kind: "reasoning", chars: 8, sinceMs: 0 });
  expect(follow(...start, ["session.reasoning.ended"]).stream).toBeNull();
  expect(follow(...start, ["session.text.delta", { delta: "abc" }]).stream).toEqual({
    kind: "reply",
    chars: 3,
    sinceMs: 0,
  });
});

test("finds the file while its input is still streaming", () => {
  const { tools } = follow(
    ["session.tool.input.started", { id: "a", name: "write" }],
    ["session.tool.input.delta", { id: "a", delta: '{"path":"src/a' }],
    ["session.tool.input.delta", { id: "a", delta: '.ts","content":"hello' }],
  );
  expect(tools[0]!.input).toBeNull();
  expect(tools[0]!.chars).toBe(35);
  expect(pathOf(tools[0]!)).toBe("src/a.ts");
});

test("lists a written file once, with the size of the new text", () => {
  const write = (id: string, content: string): [string, object][] => [
    ["session.tool.input.started", { id, name: "write" }],
    ["session.tool.called", { id, input: { path: "a.ts", content } }],
    ["session.tool.success", { id }],
  ];
  const activity = follow(...write("a", "x".repeat(40)), ...write("b", "x".repeat(80)));
  expect(activity.tools).toEqual([]);
  expect(activity.files).toEqual([{ path: "a.ts", tokens: 20, failed: false, atMs: 0 }]);
});

test("a turn that starts or stops has no tools running", () => {
  const started: [string, object][] = [
    ["session.tool.input.started", { id: "a", name: "shell" }],
    ["session.tool.called", { id: "a", input: { command: "bun  test\n" } }],
  ];
  expect(targetOf(follow(...started).tools[0]!)).toBe("bun test");
  expect(follow(...started, ["session.execution.interrupted"]).tools).toEqual([]);
  expect(follow(...started, ["session.execution.started"]).tools).toEqual([]);
});

test("reads the file from a patch", () => {
  const { tools } = follow(
    ["session.tool.input.started", { id: "a", name: "patch" }],
    ["session.tool.called", { id: "a", input: { patchText: "*** Begin Patch\n*** Update File: b.ts\n@@" } }],
  );
  expect(pathOf(tools[0]!)).toBe("b.ts");
});

test("speedOf fills the gaps with zeros", () => {
  const activity = follow(
    ["session.text.delta", { delta: "ab" }, 1_000],
    ["session.text.delta", { delta: "c" }, 1_200],
    ["session.text.delta", { delta: "defg" }, 2_100],
  );
  expect(speedOf(activity, 4, 2_100)).toEqual([0, 3, 0, 4]);
});

test("formats times and long names", () => {
  expect([-5, 900, 61_000, 3_700_000].map(formatElapsed)).toEqual(["0s", "0s", "1m 01s", "1h 01m"]);
  expect(truncateStart("src/very/long.ts", 8)).toBe("\u2026long.ts");
  expect(truncateEnd("shell bun test", 8)).toBe("shell b\u2026");
});

test("a path with a broken escape is not known, and doesn't throw", () => {
  const call = (raw: string) => pathOf({ id: "a", name: "write", input: null, raw, chars: raw.length, sinceMs: 0 });
  expect(call(String.raw`{"path":"C:\users\nico.txt"`)).toBeNull();
  expect(call(String.raw`{"path":"C:\\users\\nico.txt"`)).toBe(String.raw`C:\users\nico.txt`);
});

test("cuts names by their columns, and never inside a character", () => {
  expect(truncateEnd("\u65e5\u672c\u8a9e\u306e\u8a71", 6)).toBe("\u65e5\u672c\u2026");
  expect(truncateStart("\u65e5\u672c\u8a9e\u306e\u8a71", 6)).toBe("\u2026\u306e\u8a71");
  const coder = "\u{1f469}\u200d\u{1f4bb}";
  expect(truncateEnd(`fix ${coder}${coder}`, 7)).toBe(`fix ${coder}\u2026`);
  expect(truncateEnd(`fix ${coder}${coder}`, 6)).toBe("fix \u2026");
  expect(truncateStart(`${coder}${coder} fix`, 7)).toBe(`\u2026${coder} fix`);
  const accents = "e\u0301".repeat(5);
  expect(truncateEnd(accents, 5)).toBe(accents);
  expect(truncateEnd(accents, 3)).toBe("e\u0301e\u0301\u2026");
  expect(truncateStart(accents, 3)).toBe("\u2026e\u0301e\u0301");
  expect([truncateEnd("name", 1), truncateEnd("name", 0), truncateStart("name", -3)]).toEqual(["\u2026", "", ""]);
  expect(truncateEnd("two\nlines\there", 20)).toBe("two lines here");
});

test("keeps as many samples of the speed as the card draws", () => {
  const tracker = createActivityTracker();
  const HALF_SECOND = 500;
  for (let slot = 0; slot < 60; slot++) {
    const event = { type: "session.text.delta", data: { sessionID: "main", delta: "x".repeat(slot + 1) } };
    tracker.handle(event as unknown as OpenCodeEvent, slot * HALF_SECOND);
  }
  const activity = tracker.get("main")!;
  expect(activity.samples).toHaveLength(SPEED_SAMPLES);
  const speed = speedOf(activity, SPEED_SAMPLES, 59 * HALF_SECOND);
  expect([speed[0], speed.at(-1)]).toEqual([60 - SPEED_SAMPLES + 1, 60]);
});

test("a subagent leaves the card when it finishes, and one that failed stays until the next prompt", () => {
  const agent = (outcome?: string) => ({ ...(outcome ? { outcome } : {}), time: { idle: 100, updated: 50 } });
  expect(agentState(agent(), true, false, 0)).toBe("running");
  expect(agentState(agent("succeeded"), false, false, 0)).toBeNull();
  // Read from the server after a restart, without how it ended.
  expect(agentState(agent(), false, false, 0)).toBeNull();
  // Its own subagents still work, so it will go on.
  expect(agentState(agent("succeeded"), false, true, 0)).toBe("waiting");
  expect([agentState(agent("failed"), false, false, 90), agentState(agent("interrupted"), false, false, 90)]).toEqual([
    "failed",
    "failed",
  ]);
  expect(agentState(agent("failed"), false, false, 110)).toBeNull();
  expect(agentState(agent("failed"), true, false, 110)).toBe("running");
});
