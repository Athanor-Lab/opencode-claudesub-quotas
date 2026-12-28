import { clampPercent } from "./format.js";

const EIGHTHS = [" ", "\u258f", "\u258e", "\u258d", "\u258c", "\u258b", "\u258a", "\u2589", "\u2588"];
const LEVELS = ["\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** One character per cell. The last filled cell is drawn in eighths. */
export function barCells(percent: number, width: number): string[] {
  const value = clampPercent(percent);
  const eighths = value === 0 ? 0 : Math.max(1, Math.round((value / 100) * width * 8));
  return Array.from({ length: width }, (_, cell) => EIGHTHS[Math.max(0, Math.min(8, eighths - cell * 8))]!);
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
