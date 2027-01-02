import { clampPercent } from "./format.js";
import { severityOf } from "./providers/helpers.js";
import type { QuotaRow, Severity } from "./types.js";

type Json = Record<string, unknown>;

const FIVE_HOUR = "5-hour limit";
const WEEKLY_ALL = "Weekly \u00b7 all models";

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;

/** Per-window fields, used when the response has no `limits` entry for them. */
const BUCKETS: ReadonlyArray<readonly [key: string, label: string]> = [
  ["five_hour", FIVE_HOUR],
  ["seven_day", WEEKLY_ALL],
  ["seven_day_opus", "Weekly \u00b7 Opus"],
  ["seven_day_sonnet", "Weekly \u00b7 Sonnet"],
  ["seven_day_omelette", "Weekly \u00b7 Claude Design"],
];

/**
 * Turns the response of GET /api/oauth/usage into rows.
 *
 * Limits that don't apply to the plan are null or missing, so only the ones
 * present become rows. Returns null when the response has no known limit.
 */
export function parseUsage(body: unknown): QuotaRow[] | null {
  if (!isObject(body)) return null;

  const limits = Array.isArray(body["limits"]) ? body["limits"] : [];
  const rows = limits.flatMap((limit) => fromLimit(limit) ?? []);

  if (rows.length === 0) {
    rows.push(...BUCKETS.flatMap(([key, label]) => fromBucket(key, label, body[key]) ?? []));
  } else if (!rows.some((row) => row.label === FIVE_HOUR)) {
    const session = fromBucket("five_hour", FIVE_HOUR, body["five_hour"]);
    if (session) rows.push(session);
  }

  // The 5-hour limit runs out first, so it always comes first.
  rows.sort((left, right) => Number(right.label === FIVE_HOUR) - Number(left.label === FIVE_HOUR));
  return rows.length > 0 ? rows : null;
}

/**
 * Turns the limits that Claude Code hears with a reply into rows, named as the others. They come
 * without asking for them, and only for the limits that count every model. Empty when there are none.
 */
export function parseReply(rateLimit: unknown): QuotaRow[] {
  if (!isObject(rateLimit)) return [];
  const { unifiedWindows, rateLimitType, utilization, resetsAt } = rateLimit;
  // An older Claude Code tells only the limit that is nearest to its end.
  const windows = isObject(unifiedWindows) ? unifiedWindows : { [String(rateLimitType)]: { utilization, resetsAt } };
  return BUCKETS.flatMap(([key, label]) => {
    const window = windows[key];
    if (!isObject(window) || typeof window["utilization"] !== "number") return [];
    const seconds = window["resetsAt"];
    const resets_at = typeof seconds === "number" ? new Date(seconds * 1000).toISOString() : null;
    return fromBucket(key, label, { utilization: Math.round(window["utilization"] * 1000) / 10, resets_at }) ?? [];
  });
}

function fromLimit(limit: unknown): QuotaRow | null {
  if (!isObject(limit) || typeof limit["kind"] !== "string") return null;
  const percent = limit["percent"];
  if (typeof percent !== "number") return null;

  const label = labelOf(limit["kind"], limit["group"], limit["scope"]);
  return {
    id: `${limit["kind"]}:${label}`,
    label,
    percent: clampPercent(percent),
    resetsAt: text(limit["resets_at"]),
    ...windowOf(label, limit["group"] === "weekly" || limit["kind"] === "weekly_all"),
    severity: isSeverity(limit["severity"]) ? limit["severity"] : severityOf(percent),
  };
}

function fromBucket(key: string, label: string, bucket: unknown): QuotaRow | null {
  if (!isObject(bucket) || typeof bucket["utilization"] !== "number") return null;
  return {
    id: key,
    label,
    percent: clampPercent(bucket["utilization"]),
    resetsAt: text(bucket["resets_at"]),
    ...windowOf(label, key.startsWith("seven_day")),
    severity: severityOf(bucket["utilization"]),
  };
}

function windowOf(label: string, isWeekly: boolean): Pick<QuotaRow, "windowMs" | "isSingleModel"> {
  if (label === FIVE_HOUR) return { windowMs: 5 * HOUR_MS };
  if (!isWeekly) return {};
  return label === WEEKLY_ALL ? { windowMs: WEEK_MS } : { windowMs: WEEK_MS, isSingleModel: true };
}

function labelOf(kind: string, group: unknown, scope: unknown): string {
  if (group === "session" || kind === "session" || kind === "five_hour") return FIVE_HOUR;
  if (kind === "weekly_all") return WEEKLY_ALL;

  const name = isObject(scope) ? (nameOf(scope["model"]) ?? nameOf(scope["surface"])) : null;
  const window = group === "weekly" ? "Weekly" : humanize(typeof group === "string" ? group : kind);
  return name ? `${window} \u00b7 ${name}` : humanize(kind);
}

function nameOf(value: unknown): string | null {
  return isObject(value) ? text(value["display_name"]) : text(value);
}

function humanize(value: string): string {
  const words = value.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isSeverity(value: unknown): value is Severity {
  return value === "normal" || value === "warning" || value === "critical";
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
