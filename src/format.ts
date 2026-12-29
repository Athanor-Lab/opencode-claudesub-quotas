import type { Amount, QuotaRow, QuotaState } from "./types.js";

export interface Numbers {
  /** With thousands separators, however small the number. */
  integer(value: number): string;
  /** With exactly two decimals. */
  cents(value: number): string;
}

let numbers: Numbers | undefined;

/** For hosts without `Intl`, such as the desktop window. */
export function useNumbers(custom: Numbers): void {
  numbers = custom;
}

function intlNumbers(): Numbers {
  const locale = numberLocale();
  const integers = new Intl.NumberFormat(locale, { useGrouping: "always" });
  const cents = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { integer: (value) => integers.format(value), cents: (value) => cents.format(value) };
}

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
  return (numbers ??= intlNumbers()).integer(value);
}

export function formatDollars(value: number): string {
  return `$${formatCents(value)}`;
}

/** "$12.40", "¥110.00" or "1,500 points". */
export function formatAmount({ value, unit }: Amount): string {
  if (!/^[A-Z]{3}$/.test(unit)) return `${formatNumber(Math.round(value * 100) / 100)} ${unit}`;
  const symbol = ({ USD: "$", EUR: "€", GBP: "£", CNY: "¥" } as Record<string, string>)[unit] ?? `${unit} `;
  return `${value < 0 ? "-" : ""}${symbol}${formatCents(Math.abs(value))}`;
}

function formatCents(value: number): string {
  return (numbers ??= intlNumbers()).cents(value);
}

/** What went wrong, and how to fix it when the user can. */
export function errorText({ name, error }: Pick<QuotaState, "name" | "error">): string {
  const isClaude = name === "Claude";
  switch (error) {
    case "no_credentials":
      return isClaude ? "Not signed in: claude auth login" : "Not signed in: use /connect";
    case "expired":
      return isClaude ? "Login expired: run claude once" : `${name} refused the login`;
    case "rate_limited":
      return "Rate limited, retrying later";
    case "network":
      return `Can't reach ${isClaude ? "Anthropic" : name}`;
    case "format":
      return `Unknown response from ${isClaude ? "Anthropic" : name}`;
    case "no_server":
      return "Add the plugin to opencode.jsonc";
    case null:
      return "";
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

export function truncateEnd(text: string, width: number): string {
  return text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1))}\u2026`;
}

export function truncateStart(text: string, width: number): string {
  return text.length <= width ? text : `\u2026${text.slice(text.length - Math.max(0, width - 1))}`;
}

export function renderBar(percent: number, width: number): string {
  const filled = Math.round((clampPercent(percent) / 100) * width);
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
  const percent = `${Math.round(row.percent)}%`.padStart(4);
  const reset = formatResetCountdown(row.resetsAt, nowMs);
  return `${row.label.padEnd(labelWidth)}  ${renderBar(row.percent, 12)} ${percent}  resets ${reset}`;
}
