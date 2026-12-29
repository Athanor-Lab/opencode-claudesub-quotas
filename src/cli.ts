#!/usr/bin/env bun
import { renderBoxedPanel, renderPanel } from "./format.js";
import { CLAUDE_ID, createLimits } from "./limits.js";

const DEFAULT_INTERVAL_MS = 90_000;

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const render = args.includes("--desktop") ? renderBoxedPanel : renderPanel;
const interval = Number(args[args.indexOf("--interval") + 1]);
const intervalMs = args.includes("--interval") && interval >= 5_000 ? interval : DEFAULT_INTERVAL_MS;

const limits = createLimits();

async function print() {
  // Claude always has a state, because its login is Claude Code's.
  const state = (await limits.get(CLAUDE_ID, intervalMs, async () => undefined))!;
  if (watch) process.stdout.write("\x1b[2J\x1b[H");
  console.log(render(state, Date.now()));
  return state;
}

const state = await print();
if (watch) setInterval(print, intervalMs);
else if (state.error) process.exitCode = 1;
