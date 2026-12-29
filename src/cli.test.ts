import { expect, test } from "bun:test";
import { watchLimits } from "./cli.js";
import { createLimits } from "./limits.js";
import type { FetchResult } from "./types.js";

/** Watches for some rounds and counts the requests. */
async function countRequests(rounds: number, answer: FetchResult): Promise<number> {
  let requests = 0;
  const fetchClaude = async () => {
    requests++;
    await Bun.sleep(5);
    return answer;
  };
  let seen = 0;
  for await (const _state of watchLimits(createLimits({ file: null, fetchClaude }), 20)) {
    if (++seen === rounds) break;
  }
  return requests;
}

test("--watch asks once in every round", async () => {
  const row = { id: "week", label: "Weekly", percent: 1, resetsAt: null, severity: "normal" } as const;
  expect(await countRequests(4, { ok: true, rows: [row], plan: null })).toBe(4);
});

test("--watch waits as long as the service says", async () => {
  expect(await countRequests(4, { ok: false, error: "rate_limited", retryAfterMs: 60_000 })).toBe(1);
});
