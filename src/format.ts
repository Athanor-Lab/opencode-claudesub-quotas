import type { Amount, QuotaRow, QuotaState } from "./types.js";

const locale = numberLocale();
const integers = new Intl.NumberFormat(locale, { useGrouping: "always" });
const cents = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The terminal's locale. Bun always reports en-US. */
function numberLocale(): string {
  const { LC_ALL, LC_NUMERIC, LANG } = process.env;
  const name = (LC_ALL || LC_NUMERIC || LANG || "").split(".")[0]!.replace("_", "-");
  try {
    return Intl.getCanonicalLocales(name)[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

export function formatNumber(value: number): string {
  return integers.format(value);
}

export function formatDollars(value: number): string {
  return `$${cents.format(value)}`;
}

/** "$12.40", "¥110.00" or "1,500 points". */
export function formatAmount({ value, unit }: Amount): string {
  if (!/^[A-Z]{3}$/.test(unit)) return `${formatNumber(Math.round(value * 100) / 100)} ${unit}`;
  const symbol = ({ USD: "$", EUR: "€", GBP: "£", CNY: "¥" } as Record<string, string>)[unit] ?? `${unit} `;
  return `${value < 0 ? "-" : ""}${symbol}${cents.format(Math.abs(value))}`;
}

/** What went wrong, and how to fix it when the user can. */
export function errorText({ name, error }: Pick<QuotaState, "name" | "error">): string {
  const isClaude = name === "Claude";
  const service = isClaude ? "Anthropic" : name;
  switch (error) {
    case "no_credentials":
      return isClaude ? "Not signed in: claude auth login" : "Not signed in: use /connect";
    case "expired":
      return isClaude ? "Login expired: run claude once" : `${name} refused the login`;
    case "rate_limited":
      return "Rate limited, retrying later";
    case "network":
      return `Can't reach ${service}`;
    case "format":
      return `Unknown response from ${service}`;
    case "no_server":
      return "Add the plugin to opencode.jsonc";
    case null:
      return "";
    default:
      return `HTTP ${error.slice("http_".length)} from ${service}`;
  }
}

/** Clamps a value to 0-100. */
export function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

/** Formats a reset time as a short countdown: "5m", "15h", "2d", "now". */
export function formatResetCountdown(resetsAt: string | null, nowMs: number): string {
  const deltaMs = resetsAt === null ? NaN : new Date(resetsAt).getTime() - nowMs;
  if (!Number.isFinite(deltaMs)) return "--";
  if (deltaMs <= 0) return "now";

  const minutes = Math.max(1, Math.round(deltaMs / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/** Formats a duration: "8s", "1m 05s", "2h 10m". */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${pad(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** The columns a text takes in the terminal: two for an emoji or a Chinese character, none for a combining accent. */
export const columnsOf = (text: string): number => Bun.stringWidth(text);

/** Keeps the start of a text, in a width in columns. */
export function truncateEnd(text: string, width: number): string {
  return truncate(text, width, (kept) => `${kept.join("")}\u2026`);
}

/** Keeps the end of a text, for paths. */
export function truncateStart(text: string, width: number): string {
  return truncate(text, width, (kept) => `\u2026${kept.reverse().join("")}`, true);
}

const characters = new Intl.Segmenter();

function truncate(text: string, width: number, join: (kept: string[]) => string, fromEnd = false): string {
  const line = text.replace(/[\r\n\t]+/g, " ");
  if (columnsOf(line) <= width) return line;
  if (width < 1) return "";
  const all = Array.from(characters.segment(line), ({ segment }) => segment);
  if (fromEnd) all.reverse();
  // One column is for the dots.
  let room = width - 1;
  const end = all.findIndex((character) => (room -= columnsOf(character)) < 0);
  return join(all.slice(0, end));
}

export function renderBar(percent: number, width: number): string {
  const filled = Math.round((clampPercent(percent) / 100) * width);
  return "\u2588".repeat(filled) + "\u2591".repeat(width - filled);
}

const resetDay = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Formats a reset time in the local time zone: "Tue 12:00". */
export function formatResetDay(resetsAt: string): string {
  const time = new Date(resetsAt);
  return Number.isNaN(time.getTime()) ? "--" : resetDay.format(time);
}

/** Renders the limits as plain text, one line each. */
export function renderPanel(state: QuotaState, nowMs: number): string {
  const width = Math.max(0, ...state.rows.map((row) => row.label.length));
  const lines = state.rows.map((row) => renderLine(row, width, nowMs));
  if (state.plan) lines.unshift(`Plan: ${state.plan}`);
  if (state.error) lines.push(errorText(state));
  return lines.length > 0 ? lines.join("\n") : "Loading...";
}

/** Renders the limits in a box. */
export function renderBoxedPanel(state: QuotaState, nowMs: number): string {
  const lines = renderPanel(state, nowMs).split("\n");
  const width = Math.max(...lines.map((line) => line.length));
  const edge = "\u2500".repeat(width + 2);
  return [
    `\u250c${edge}\u2510`,
    ...lines.map((line) => `\u2502 ${line.padEnd(width)} \u2502`),
    `\u2514${edge}\u2518`,
  ].join("\n");
}

function renderLine(row: QuotaRow, labelWidth: number, nowMs: number): string {
  if (row.percent === null) return `${row.label.padEnd(labelWidth)}  ${row.amount ? formatAmount(row.amount) : "--"}`;
  const percent = `${Math.round(row.percent)}%`.padStart(4);
  const reset = formatResetCountdown(row.resetsAt, nowMs);
  return `${row.label.padEnd(labelWidth)}  ${renderBar(row.percent, 12)} ${percent}  resets ${reset}`;
}
