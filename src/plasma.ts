export type RGB = readonly [red: number, green: number, blue: number];

// Anthropic's brand colors.
const DARK: RGB = [20, 20, 19];
const LIGHT: RGB = [250, 249, 245];
const GRAY: RGB = [176, 174, 165];
const ORANGE: RGB = [217, 119, 87];
const BLUE: RGB = [106, 155, 204];
const GREEN: RGB = [120, 140, 93];

export interface PlanStyle {
  symbol: string;
  /** The plasma spends most of its time around the middle color. */
  palette: readonly RGB[];
}

/** How a plan's name looks. A single color stays still. */
export function planStyle(plan: string, mode: "dark" | "light"): PlanStyle {
  const shine = mode === "dark" ? LIGHT : DARK;
  switch (plan) {
    case "Pro":
      return { symbol: "\u25c7", palette: [BLUE, BLUE, shine] };
    case "Team":
      return { symbol: "\u25c7", palette: [GREEN, BLUE, shine] };
    case "Max":
      return { symbol: "\u25c6", palette: [ORANGE, ORANGE, shine] };
    case "Ultra":
    case "Enterprise":
      return { symbol: "\u2726", palette: [GREEN, BLUE, ORANGE, shine, ORANGE] };
    default:
      return { symbol: "\u25cb", palette: [GRAY] };
  }
}

/** The color of one letter at a moment in time. */
export function plasmaColor(palette: readonly RGB[], letter: number, timeMs: number): RGB {
  const position = plasma(letter, timeMs / 1000) * (palette.length - 1);
  const index = Math.min(Math.floor(position), palette.length - 1);
  const from = palette[index]!;
  const to = palette[index + 1] ?? from;
  const channel = (part: 0 | 1 | 2) => Math.round(from[part] + (to[part] - from[part]) * (position - index));
  return [channel(0), channel(1), channel(2)];
}

/** Three waves that move at different speeds, added up and scaled to 0-1. */
function plasma(x: number, seconds: number): number {
  const waves =
    Math.sin(x * 0.7 + seconds * 1.1) +
    Math.sin(x * 0.31 - seconds * 0.73 + 1.3) +
    Math.sin((x + 3 * Math.sin(seconds * 0.4)) * 0.5);
  return Math.max(0, Math.min(1, 0.5 + waves / 4.5));
}
