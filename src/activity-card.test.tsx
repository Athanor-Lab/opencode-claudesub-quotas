/** @jsxImportSource @opentui/solid */
import type { OpenCodeEvent } from "@opencode/client";
import { expect, test } from "bun:test";
import { createContext, draw, tokens, type PretendedContext } from "./test-sidebar.js";
import { ActivityCard } from "./activity-card.js";
import { createActivityTracker } from "./activity.js";

const user = (created: number) => ({ type: "user", time: { created } });

/** A card with what its sessions did. */
async function show(context: PretendedContext, events: Array<[type: string, data: object]> = [], sessionID = "main") {
  const tracker = createActivityTracker();
  const emit = (type: string, data: object) =>
    tracker.handle({ type, data: { sessionID, ...data }, created: Date.now() } as unknown as OpenCodeEvent, Date.now());
  for (const [type, data] of events) emit(type, data);
  return { emit, ...(await draw(context, () => <ActivityCard sessionID={sessionID} tracker={tracker} />)) };
}

test("is not there while nothing happened", async () => {
  const context = createContext();
  context.addSession({ id: "main" });
  expect(await (await show(context)).rows()).toEqual([]);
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
  expect(texts[0]).toMatch(/^\u25b8 shell bun test --watch.*\u2026 . 0s$/);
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
    agent: "general",
    tokens: tokens(10),
    time,
  });
  const { rows, screen } = await show(context);
  const texts = await rows();
  expect(texts[0]).toMatch(/^\u2699 Review the change +\u2713 4s$/);
  expect(texts[1]).toMatch(/^  general \u00b7 done +\d+ tok$/);
  await screen.mockMouse.click(6, 1);
  expect(context.opened).toEqual([{ type: "session", sessionID: "child" }]);
});
