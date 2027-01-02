import { expect, test } from "bun:test";
import { createListener } from "./replies.js";

const LIMITS = { unifiedWindows: { seven_day: { utilization: 0.28, resetsAt: 1_900_000_000 } } };
const started = (sessionID: string, providerID: string) => ({ type: "session.step.started", data: { sessionID, model: { providerID, id: "a-model" } } });
const ended = (sessionID: string, native?: unknown) => ({ type: "session.step.ended", data: { sessionID, native } });

test("hears only the limits in Claude's replies, and nothing else of them", () => {
  const listen = createListener();
  expect(listen(started("one", "claude-agent"))).toBeNull();
  expect(listen(ended("one", { rateLimit: LIMITS, other: "kept out" }))).toEqual({ sessionID: "one", native: { rateLimit: LIMITS } });
  // Without limits nothing changed, which is worth knowing too.
  expect(listen(ended("one"))).toEqual({ sessionID: "one", native: {} });
});

test("the replies of another provider say nothing about Claude's limits, also in the same session", () => {
  const listen = createListener();
  listen(started("one", "claude-agent"));
  listen(started("two", "openai"));
  expect(listen(ended("two", { rateLimit: LIMITS }))).toBeNull();
  listen(started("one", "openai"));
  expect(listen(ended("one"))).toBeNull();
  listen(started("one", "claude-agent"));
  expect(listen(ended("one"))).not.toBeNull();
});

test("survives events of any shape, and steps whose start wasn't seen", () => {
  const listen = createListener();
  for (const event of [{ type: "session.step.started" }, { type: "session.step.started", data: {} }, { type: "session.step.ended", data: null }, ended("one", { rateLimit: LIMITS }), { type: "session.deleted", data: { sessionID: "one" } }])
    expect(listen(event)).toBeNull();
});
