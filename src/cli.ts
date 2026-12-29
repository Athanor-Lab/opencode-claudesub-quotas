#!/usr/bin/env bun
import { renderBoxedPanel, renderPanel } from "./format.js";
import { CLAUDE_ID, createLimits, type Limits } from "./limits.js";
import type { QuotaState } from "./types.js";

const DEFAULT_INTERVAL_MS = 90_000;

const HELP = `Shows the limits of your Claude plan.

Usage: quota-panel [options]

  --watch          Keep refreshing
  --interval <ms>  Milliseconds between two refreshes (default ${DEFAULT_INTERVAL_MS})
  --desktop        Draw a box around the limits
  --help           Show this help`;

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

interface Options {
  watch: boolean;
  desktop: boolean;
  help: boolean;
  intervalMs: number;
}

/** Reads the options, or tells what is wrong with them. */
export function parseOptions(args: readonly string[]): Options | string {
  const options: Options = { watch: false, desktop: false, help: false, intervalMs: DEFAULT_INTERVAL_MS };
  const rest = [...args];
  while (rest.length > 0) {
    const name = rest.shift()!;
    switch (name) {
      case "--watch":
        options.watch = true;
        break;
      case "--desktop":
        options.desktop = true;
        break;
      case "--help":
        options.help = true;
        break;
      case "--interval": {
        const value = rest.shift();
        const needed = "--interval needs a positive number of milliseconds";
        if (value === undefined || value.startsWith("--")) return needed;
        const intervalMs = Number(value);
        if (!(intervalMs > 0 && Number.isFinite(intervalMs))) return `${needed}, not "${value}"`;
        options.intervalMs = intervalMs;
        break;
      }
      default:
        return `Unknown option: ${name}`;
    }
  }
  return options;
}

async function main(args: string[]): Promise<void> {
  const options = parseOptions(args);
  if (typeof options === "string") {
    console.error(`${options}\nSee quota-panel --help`);
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log(HELP);
    return;
  }

  const render = options.desktop ? renderBoxedPanel : renderPanel;
  for await (const state of watchLimits(createLimits(), options.intervalMs)) {
    if (options.watch) process.stdout.write("\x1b[2J\x1b[H");
    console.log(render(state, Date.now()));
    if (options.watch) continue;
    if (state.error) process.exitCode = 1;
    break;
  }
}

if (import.meta.main) await main(process.argv.slice(2));
