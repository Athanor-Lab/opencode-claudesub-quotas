import { clampPercent } from "./format.js";
import type { QuotaRow, Severity, Share } from "./types.js";

type Json = Record<string, unknown>;

const WEEKLY_ALL = "Weekly \u00b7 all models";

/** Per-window fields, used when the response has no `limits` entry for them. */
const BUCKETS: ReadonlyArray<readonly [key: string, label: string]> = [
  ["five_hour", "5-hour limit"],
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
  } else if (!rows.some((row) => row.label === "5-hour limit")) {
    const session = fromBucket("five_hour", "5-hour limit", body["five_hour"]);
    if (session) rows.unshift(session);
  }

  const weekly = rows.find((row) => row.label === WEEKLY_ALL);
  if (weekly) weekly.shares = sharesOf(body["seven_day_breakdown"]);

  return rows.length > 0 ? rows : null;
}

function sharesOf(breakdown: unknown): Share[] {
  const rows = isObject(breakdown) && Array.isArray(breakdown["rows"]) ? breakdown["rows"] : [];
  return rows
    .flatMap((row): Share[] => {
      if (!isObject(row)) return [];
      const label = text(row["display_name"]);
      const percent = row["percent_of_limit"];
      return label && typeof percent === "number" && percent > 0 ? [{ label, percent }] : [];
    })
    .sort((left, right) => right.percent - left.percent);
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
    severity: isSeverity(limit["severity"]) ? limit["severity"] : severityOf(percent),
    shares: [],
  };
}

function fromBucket(key: string, label: string, bucket: unknown): QuotaRow | null {
  if (!isObject(bucket) || typeof bucket["utilization"] !== "number") return null;
  return {
    id: key,
    label,
    percent: clampPercent(bucket["utilization"]),
    resetsAt: text(bucket["resets_at"]),
    severity: severityOf(bucket["utilization"]),
    shares: [],
  };
}

function labelOf(kind: string, group: unknown, scope: unknown): string {
  if (group === "session" || kind === "session" || kind === "five_hour") return "5-hour limit";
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

function severityOf(percent: number): Severity {
  if (percent >= 90) return "critical";
  return percent >= 75 ? "warning" : "normal";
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
