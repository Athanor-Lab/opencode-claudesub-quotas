#!/usr/bin/env bun
import { refresh } from "./cache.js";
import { renderBoxedPanel, renderPanel } from "./format.js";

const DEFAULT_INTERVAL_MS = 90_000;

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const render = args.includes("--desktop") ? renderBoxedPanel : renderPanel;
const interval = Number(args[args.indexOf("--interval") + 1]);
const intervalMs = args.includes("--interval") && interval >= 5_000 ? interval : DEFAULT_INTERVAL_MS;

async function print() {
  const state = await refresh(intervalMs);
  if (watch) process.stdout.write("\x1b[2J\x1b[H");
  console.log(render(state, Date.now()));
  return state;
}

const state = await print();
if (watch) setInterval(print, intervalMs);
else if (state.error) process.exitCode = 1;
