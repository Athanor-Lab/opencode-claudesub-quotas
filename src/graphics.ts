import { clampPercent, truncateEnd } from "./format.js";

export const EMPTY = "\u2b1d";
const ROUND_START = "\ue0b6";
const ROUND_END = "\ue0b4";
const EIGHTHS = ["\u258f", "\u258e", "\u258d", "\u258c", "\u258b", "\u258a", "\u2589", "\u2588"];
const LEVELS = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
const SPINNER = "\u280b\u2819\u2839\u2838\u283c\u2834\u2826\u2827\u2807\u280f";
const SPINNER_FRAME_MS = 125;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/**
 * Draws a solid bar, one string per cell. The dots of OpenCode's own scanner fill the rest.
 * `rounded` rounds the start and, at 100%, the end. It needs a font with Powerline glyphs.
 */
export function barCells(percent: number, width: number, rounded = false): string[] {
  const value = clampPercent(percent);
  const eighths = value === 0 ? 0 : Math.max(1, Math.round((value / 100) * width * 8));
  const cells = Array.from({ length: width }, (_, cell) => EIGHTHS[Math.min(8, eighths - cell * 8) - 1] ?? EMPTY);
  if (rounded && eighths >= 8) cells[0] = ROUND_START;
  if (rounded && eighths === width * 8) cells[width - 1] = ROUND_END;
  return cells;
}

/** The top edge of a frame with a label on the left and a value on the right. */
export function frameTop(label: string, value: string, width: number) {
  // "\u256d\u2500 " + label + " " + line + " " + value + " \u2500\u256e"
  const room = width - 8 - value.length;
  const shown = truncateEnd(label, room);
  return { start: "\u256d\u2500 ", label: shown, line: ` ${"\u2500".repeat(room - shown.length)} `, value, end: " \u2500\u256e" };
}

/** The bottom edge of a frame, with an optional note on the right. */
export function frameBottom(note: string, width: number) {
  const shown = note ? ` ${note} ` : "";
  return { start: `\u2570${"\u2500".repeat(width - 3 - shown.length)}`, note: shown, end: "\u2500\u256f" };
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
