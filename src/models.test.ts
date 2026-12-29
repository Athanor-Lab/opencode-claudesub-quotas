import { expect, test } from "bun:test";
import { readEarlierUsage, splitByModel, type Reply } from "./models.js";
import type { ModelRef, Tokens } from "./session.js";

const model = (id: string): ModelRef => ({ id, providerID: "claude-agent" });
const tokens = (output: number, write = 0): Tokens => ({ input: 0, output, reasoning: 0, cache: { read: 0, write } });
const reply = (id: string, created: number, used?: Tokens, cost = 0): Reply => ({
  model: model(id),
  time: { created },
  cost,
  ...(used ? { tokens: used } : {}),
});

/** A server that gives two replies at a time, newest first. */
function serve(replies: Reply[]) {
  const cursors: Array<string | undefined> = [];
  const read = async (cursor?: string) => {
    cursors.push(cursor);
    const from = Number(cursor ?? 0);
    const next = from + 2 < replies.length ? String(from + 2) : null;
    return { data: replies.toReversed().slice(from, from + 2), cursor: { next } };
  };
  return { read, cursors };
}
const SESSION = { time: { created: 100 } };

test("each model keeps the tokens of its own replies", async () => {
  const { read } = serve([
    reply("opus", 110, tokens(500, 40)),
    reply("haiku", 120, tokens(30)),
    reply("opus", 130, tokens(1, 2), 0.5),
    reply("sonnet", 140, tokens(7)),
    // Still being written.
    reply("sonnet", 150),
  ]);
  const earlier = await readEarlierUsage(SESSION, model("sonnet"), read);
  expect(earlier).toEqual([
    { model: model("opus"), tokens: tokens(501, 42), cost: 0.5 },
    { model: model("haiku"), tokens: tokens(30), cost: 0 },
  ]);
  // The title was written by nobody in the list: it goes to the last model.
  expect(splitByModel({ tokens: tokens(541, 42), cost: 0.5 }, model("sonnet"), earlier!)).toEqual([
    ...earlier!,
    { model: model("sonnet"), tokens: tokens(10), cost: 0 },
  ]);
});

test("a fork doesn't pay for the replies it copied", async () => {
  const { read, cursors } = serve([
    reply("opus", 10, tokens(1)),
    reply("opus", 20, tokens(1)),
    reply("opus", 30, tokens(1)),
    reply("opus", 110, tokens(5)),
    reply("haiku", 120, tokens(6)),
  ]);
  expect(await readEarlierUsage(SESSION, model("haiku"), read)).toEqual([
    { model: model("opus"), tokens: tokens(5), cost: 0 },
  ]);
  // It stops at the first copied one.
  expect(cursors).toEqual([undefined, "2"]);
});

test("a session with one model stays whole", async () => {
  const { read } = serve([reply("opus", 110, tokens(5))]);
  expect(await readEarlierUsage(SESSION, model("opus"), read)).toEqual([]);
  const session = { tokens: tokens(9), cost: 0.1 };
  expect(splitByModel(session, model("opus"), [])).toEqual([{ model: model("opus"), ...session }]);
  expect(splitByModel(session, undefined, [])).toEqual([{ model: undefined, ...session }]);
});

test("replies that don't fit in the session's total are not trusted", () => {
  const session = { tokens: tokens(9), cost: 0 };
  const earlier = [{ model: model("opus"), tokens: tokens(10), cost: 0 }];
  expect(splitByModel(session, model("haiku"), earlier)).toEqual([{ model: model("haiku"), ...session }]);
});

test("is not known when the server doesn't answer", async () => {
  expect(await readEarlierUsage(SESSION, model("opus"), async () => null)).toBeNull();
});
