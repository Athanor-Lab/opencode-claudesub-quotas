import type { Amount, QuotaRow, QuotaState } from "./types.js";

/** From when a card tells the age of its numbers. */
const OLD_MS = 5 * 60_000;
const RECENT_MS = 10 * 60_000;

/** "1,234,567" or "1,234.5". By hand, because the desktop window has no `Intl`. */
export function formatNumber(value: number): string {
  return group(String(value));
}

function group(digits: string): string {
  const [whole, fraction] = digits.split(".") as [string, string?];
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (fraction ? `.${fraction}` : "");
}

/** "999", "7.7K", "107K", "6.4M" or "790M", or all the digits. */
export function formatTokens(value: number, isFull: boolean): string {
  if (isFull || value < 1_000) return formatNumber(value);
  // What rounds up to the next step is written like it: "10K" and "1.0M", not "10.0K" and "1000K".
  if (value < 9_950) return `${(Math.round(value / 100) / 10).toFixed(1)}K`;
  if (value < 999_500) return `${Math.round(value / 1_000)}K`;
  if (value < 99_950_000) return `${(Math.round(value / 100_000) / 10).toFixed(1)}M`;
  return `${Math.round(value / 1_000_000)}M`;
}

export function formatDollars(value: number): string {
  return `$${formatCents(value)}`;
}

/** Whole percentages. Only a limit that isn't used says 0%, and only one that is used up says 100%. */
export function formatPercent(percent: number): string {
  if (percent > 0 && percent < 1) return "<1%";
  return `${percent < 100 ? Math.min(99, Math.round(percent)) : 100}%`;
}

/** "$12.40", "¥110.00" or "1,500 points". */
export function formatAmount({ value, unit }: Amount): string {
  if (!/^[A-Z]{3}$/.test(unit)) return `${formatNumber(Math.round(value * 100) / 100)} ${unit}`;
  const symbol = ({ USD: "$", EUR: "€", GBP: "£", CNY: "¥" } as Record<string, string>)[unit] ?? `${unit} `;
  return `${value < 0 ? "-" : ""}${symbol}${formatCents(Math.abs(value))}`;
}

function formatCents(value: number): string {
  return group(value.toFixed(2));
}

/** What went wrong, and how to fix it when the user can. */
export function errorText({ name, error }: Pick<QuotaState, "name" | "error">): string {
  const isClaude = name === "Claude";
  const service = isClaude ? "Anthropic" : name;
  switch (error) {
    case "meridian_provider":
      return "Check the Meridian provider ID";
    case "meridian_url":
      return "Check baseURL (HTTPS or loopback)";
    case "meridian_key":
      return "Set the Meridian provider's apiKey";
    case "no_credentials":
      return isClaude ? "Not signed in: claude auth login" : "Not signed in: use /connect";
    case "expired":
      return isClaude ? "Signed out: claude auth login" : `${name} refused the login`;
    case "rate_limited":
      return "Rate limited, retrying later";
    case "unread":
      return `${name} has no numbers yet`;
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

/** What went wrong and still matters. What passes by itself doesn't while the numbers are recent. */
export function errorOf({ error, fetchedAtMs }: QuotaState, nowMs: number): QuotaState["error"] {
  const isRecent = fetchedAtMs !== null && nowMs - fetchedAtMs < RECENT_MS;
  return (error === "rate_limited" || error === "unread") && isRecent ? null : error;
}

/** The title of a plan's card, with the age of its numbers when they are old. */
export function planTitle({ name, fetchedAtMs, rows }: QuotaState, nowMs: number): { name: string; age: string } {
  // Only the windows still on screen count towards the age. Keep the request time for caching.
  if (name === "Meridian" && fetchedAtMs !== null) {
    for (const row of rows) fetchedAtMs = Math.min(fetchedAtMs, row.observedAtMs ?? fetchedAtMs);
  }
  const ageMs = fetchedAtMs === null ? 0 : nowMs - fetchedAtMs;
  return {
    name: name === "Claude" ? "Claude plan" : name,
    age: ageMs > OLD_MS ? ` \u00b7 ${formatSpan(ageMs)} ago` : "",
  };
}

/** Clamps a value to 0-100. */
export function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

/** Formats a reset time as a countdown: "5m", "2h 10m", "6d 16h", "now". */
export function formatResetCountdown(resetsAt: string | null, nowMs: number): string {
  const deltaMs = resetsAt === null ? NaN : new Date(resetsAt).getTime() - nowMs;
  if (!Number.isFinite(deltaMs)) return "--";
  if (deltaMs <= 0) return "now";

  return formatSpan(deltaMs);
}

/** The two biggest units of a duration, rounded down, without the ones at zero. */
function formatSpan(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const [big, small] =
    hours >= 24
      ? [`${Math.floor(hours / 24)}d`, hours % 24 && `${hours % 24}h`]
      : [hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`];
  return [big, small].filter(Boolean).join(" ");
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

export function renderBar(percent: number, width: number): string {
  const value = clampPercent(percent);
  const filled = Math.min(Math.round((value / 100) * width), value < 100 ? width - 1 : width);
  return "\u2588".repeat(filled) + "\u2591".repeat(width - filled);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Formats a reset time in the local time zone: "Tue 12:00". */
export function formatResetDay(resetsAt: string): string {
  const time = new Date(resetsAt);
  if (Number.isNaN(time.getTime())) return "--";
  return `${WEEKDAYS[time.getDay()]} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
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
  const percent = formatPercent(row.percent).padStart(4);
  const reset = formatResetCountdown(row.resetsAt, nowMs);
  return `${row.label.padEnd(labelWidth)}  ${renderBar(row.percent, 12)} ${percent}  resets ${reset}`;
}
