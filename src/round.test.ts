import { expect, test } from "bun:test";
import { lastRound, roundTokens } from "./round.js";

const TIME = { created: 1_000, updated: 9_000, busy: 5_000, idle: 9_000 };

test("a round goes from when the subagent was woken up until it stopped", () => {
  expect(lastRound(TIME, undefined, null)).toEqual({ startMs: 5_000, endMs: 9_000 });
  expect(lastRound(TIME, undefined, 7_000)).toEqual({ startMs: 5_000, endMs: 7_000 });
  expect(lastRound({ created: 1_000, updated: 3_000 }, undefined, null)).toEqual({ startMs: 1_000, endMs: 3_000 });
});

test("events come before the session's own times", () => {
  expect(lastRound(TIME, { startedMs: 20_000, endedMs: 9_000 }, 21_000)).toEqual({ startMs: 20_000, endMs: 21_000 });
  expect(lastRound(TIME, { startedMs: 20_000, endedMs: 26_000 }, null)).toEqual({ startMs: 20_000, endMs: 26_000 });
  // It stopped, and nothing says when yet.
  expect(lastRound(TIME, { startedMs: 20_000, endedMs: 9_000 }, null)).toEqual({ startMs: 20_000, endMs: 20_000 });
});

test("counts the replies of the round, and nothing when its start isn't loaded", () => {
  const tokens = (output: number) => ({ input: 0, output, reasoning: 0, cache: { read: 0, write: 0 } });
  const reply = (created: number, output: number) => ({
    id: "",
    type: "assistant",
    time: { created },
    tokens: tokens(output),
  });
  const round = { startMs: 5_000, endMs: 9_000 };
  const prompt = { id: "", type: "user", time: { created: 4_990 } };
  expect(roundTokens([reply(1_100, 900), prompt, reply(5_010, 3), reply(7_000, 4)], round)).toEqual([
    tokens(3),
    tokens(4),
  ]);
  // The first message can also be a few milliseconds late.
  expect(roundTokens([{ id: "", type: "user", time: { created: 5_018 } }, reply(5_030, 3)], round)).toEqual([
    tokens(3),
  ]);
  expect(roundTokens([prompt], round)).toEqual([]);
  expect(roundTokens([prompt, { id: "", type: "assistant", time: { created: 5_010 } }], round)).toEqual([]);
  expect(roundTokens([reply(7_000, 4)], round)).toBeNull();
  expect(roundTokens([reply(7_000, 4)], round, true)).toEqual([tokens(4)]);
  expect(roundTokens([], round)).toBeNull();
});
