#!/usr/bin/env bun
import { renderBoxedPanel, renderPanel } from "./format.js";
import { CLAUDE_ID, createLimits, type Limits } from "./limits.js";
import type { QuotaState } from "./types.js";

const DEFAULT_INTERVAL_MS = 90_000;

/** Claude's limits, again and again. Every round asks once, unless the service said to wait. */
export async function* watchLimits(limits: Limits, intervalMs: number): AsyncGenerator<QuotaState> {
  // The first round can use limits that are recent enough.
  let maxAgeMs = intervalMs;
  while (true) {
    const startMs = Date.now();
    // Claude always has a state, because its login is Claude Code's.
    yield (await limits.get(CLAUDE_ID, maxAgeMs, async () => undefined))!;
    await Bun.sleep(Math.max(0, startMs + intervalMs - Date.now()));
    // Their age counts from the answer, so a round later it is still less than the interval.
    maxAgeMs = 0;
  }
}

async function main(args: string[]): Promise<void> {
  const watch = args.includes("--watch");
  const render = args.includes("--desktop") ? renderBoxedPanel : renderPanel;
  const interval = Number(args[args.indexOf("--interval") + 1]);
  const intervalMs = args.includes("--interval") && interval >= 5_000 ? interval : DEFAULT_INTERVAL_MS;

  for await (const state of watchLimits(createLimits(), intervalMs)) {
    if (watch) process.stdout.write("\x1b[2J\x1b[H");
    console.log(render(state, Date.now()));
    if (watch) continue;
    if (state.error) process.exitCode = 1;
    break;
  }
}

if (import.meta.main) await main(process.argv.slice(2));
