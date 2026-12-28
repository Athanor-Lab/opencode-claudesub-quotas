import { clampPercent } from "./format.js";

export const EMPTY = "\u2b1d";
const HALF = "\u25aa";
const FULL = "\u25a0";
const LEVELS = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
const SPINNER = "\u280b\u2819\u2839\u2838\u283c\u2834\u2826\u2827\u2807\u280f";
const SPINNER_FRAME_MS = 125;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** Draws a bar with the squares of OpenCode's own scanner, one string per cell. */
export function barCells(percent: number, width: number): string[] {
  const value = clampPercent(percent);
  const filled = value === 0 ? 0 : Math.max(0.5, (value / 100) * width);
  return Array.from({ length: width }, (_, cell) => {
    const part = filled - cell;
    if (part >= 0.75) return FULL;
    return part >= 0.25 ? HALF : EMPTY;
  });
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
  return SPINNER[Math.floor(nowMs / SPINNER_FRAME_MS) % SPINNER.length]!;
}
