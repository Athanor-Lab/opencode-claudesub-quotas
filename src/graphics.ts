import { clampPercent } from "./format.js";

export const EMPTY = "\u2b1d";
/** Half circles that round the ends of a bar. They need a font with Powerline glyphs. */
export const ROUND_START = "\ue0b6";
export const ROUND_END = "\ue0b4";
export const FULL = "\u2588";
/** Marks how much of the time is gone. */
export const PACE = "\u2502";
const EIGHTHS = ["\u258f", "\u258e", "\u258d", "\u258c", "\u258b", "\u258a", "\u2589", "\u2588"];
const LEVELS = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
const SPINNER = "\u280b\u2819\u2839\u2838\u283c\u2834\u2826\u2827\u2807\u280f";
/** How long the spinner stays still, so also how often the card that has it is drawn. */
export const FRAME_MS = 125;
/** How many replies the chart shows, in the terminal one for each column of a card. */
export const MAX_REPLIES = 33;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** Draws a solid bar, one string per cell. The dots of OpenCode's own scanner fill the rest. */
export function barCells(percent: number, width: number): string[] {
  const value = clampPercent(percent);
  const full = width * 8;
  // Only 0 is empty, and only 100 is full.
  const eighths =
    value % 100 === 0 ? (value / 100) * full : Math.min(full - 1, Math.max(1, Math.round((value / 100) * full)));
  return Array.from({ length: width }, (_, cell) => EIGHTHS[Math.min(8, eighths - cell * 8) - 1] ?? EMPTY);
}

/** Shares a bar's cells among some percentages that add up to 100, so that together they fill it. */
export function splitCells(percents: readonly number[], width: number): number[] {
  const exact = percents.map((percent) => (clampPercent(percent) / 100) * width);
  const cells = exact.map(Math.floor);
  const missing = Math.max(0, Math.round(exact.reduce((sum, value) => sum + value, 0)) - cells.reduce((sum, value) => sum + value, 0));
  const byRest = exact.map((value, index) => ({ index, rest: value % 1 })).sort((left, right) => right.rest - left.rest);
  for (const { index } of byRest.slice(0, missing)) cells[index]!++;
  return cells;
}

/** How much of a limit's window is gone, from 0 to 1. Null when it isn't known. */
export function goneShare(resetsAt: string | null, windowMs: number | undefined, nowMs: number): number | null {
  const leftMs = resetsAt === null || !windowMs ? NaN : new Date(resetsAt).getTime() - nowMs;
  return Number.isFinite(leftMs) ? Math.max(0, Math.min(1, 1 - leftMs / windowMs!)) : null;
}

/**
 * The cell of a bar that tells how much of a limit's window is gone, so a bar beyond it is
 * going too fast. Never the first or the last one, which are round. Null when it isn't known.
 */
export function paceCell(
  resetsAt: string | null,
  windowMs: number | undefined,
  nowMs: number,
  width: number,
): number | null {
  const gone = goneShare(resetsAt, windowMs, nowMs);
  if (gone === null) return null;
  return Math.max(1, Math.min(width - 2, Math.floor(gone * width)));
}

/** Draws the last `width` values as columns, scaled to the highest one. */
export function sparkline(values: readonly number[], width: number): string {
  const shown = values.slice(-width);
  const highest = Math.max(...shown, 1);
  return shown.map((value) => LEVELS[Math.max(0, Math.ceil((value / highest) * 8) - 1)]).join("");
}

/** Draws an effort level as dots, or returns null for an unknown one. */
export function effortDots(effort: string): string | null {
  const level = EFFORTS.indexOf(effort) + 1;
  return level === 0 ? null : "\u25cf".repeat(level) + "\u25cb".repeat(EFFORTS.length - level);
}

export function spinner(nowMs: number): string {
  return SPINNER[Math.floor(nowMs / FRAME_MS) % SPINNER.length]!;
}
