import { amount, get, isObject, list, number, text, title } from "./helpers.js";
import type { Connector, Credential, Outcome } from "./types.js";
import type { QuotaRow, QuotaState } from "../types.js";
import { parseUsage } from "../usage.js";

export interface MeridianProvider {
  connector: Connector;
  credential: Credential;
  url: string;
}

export function meridianProvider(settings: unknown): MeridianProvider | "meridian_url" | "meridian_key" {
  if (!isObject(settings)) return "meridian_url";
  const base = text(settings["baseURL"]);
  const key = text(settings["apiKey"]);
  if (!base || !URL.canParse(base)) return "meridian_url";
  const endpoint = new URL(base);
  // Meridian listens on http://127.0.0.1:3456 by default. Remote proxies require TLS.
  const { hostname, protocol } = endpoint;
  const loopback = hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
  if (protocol !== "https:" && !(protocol === "http:" && loopback)) return "meridian_url";
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return "meridian_url";
  if (!key) return "meridian_key";
  const path = endpoint.pathname.replace(/\/+$/, "");
  endpoint.pathname = `${path.endsWith("/v1") ? path : `${path}/v1`}/usage/quota`;
  const url = endpoint.href;
  return {
    url,
    credential: { type: "key", key },
    connector: {
      name: "Meridian",
      ids: [], // The user chooses the IDs; there is no public Meridian host.
      sources: [{ request: (credential) => get(url, credential), read: readQuota }],
    },
  };
}

/** Older Meridian versions (before 1.58.2) passed through SDK timestamps in seconds. */
function resetTime(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value < 1e11 ? value * 1000 : value).toJSON();
}

/** These weekly windows count usage in other applications. */
const APP_WINDOWS = new Set(["seven_day_oauth_apps", "seven_day_cowork", "seven_day_omelette"]);

function windowOf(type: string) {
  if (type === "five_hour") return { kind: "five_hour" };
  if (type === "seven_day") return { kind: "weekly_all" };
  if (APP_WINDOWS.has(type) || !/^seven_day_[a-z0-9][a-z0-9_]{0,63}$/.test(type)) return null;
  const model = title(type.slice("seven_day_".length).replace(/(\d)_(?=\d)/g, "$1."));
  return { kind: "weekly_scoped", group: "weekly", scope: { model } };
}

function isCurrent(row: QuotaRow, now: number, fetchedAtMs: number | null = now): boolean {
  if (row.resetsAt) return Date.parse(row.resetsAt) > now;
  if (!row.windowMs) return true;
  if (fetchedAtMs === null) return false;
  // Without a reset, a reading can be at most one window old and no newer than its fetch.
  const observedAtMs = Math.min(row.observedAtMs ?? fetchedAtMs, fetchedAtMs);
  return now - observedAtMs < row.windowMs;
}

/** A window can expire in the server cache or on an idle desktop. */
export function meridianState(state: QuotaState, now: number): QuotaState | null {
  const rows = state.rows.filter((row) => isCurrent(row, now, state.fetchedAtMs));
  if (!rows.length && state.fetchedAtMs !== null && !state.error) return null;
  return rows.length === state.rows.length ? state : { ...state, rows };
}

/**
 * What was paid beyond the plan. Claude can count the requests of a proxy there, and then the
 * plan's windows stand still. Without `exponent` an older Meridian counted in cents.
 */
function extraUsage(value: unknown): QuotaRow[] {
  if (!isObject(value) || value["isEnabled"] !== true || typeof value["exponent"] !== "number") return [];
  return amount("Extra usage", number(value["usedCredits"]), text(value["currency"]) ?? "USD", false);
}

function readQuota(body: unknown): Outcome {
  if (!isObject(body) || !Array.isArray(body["buckets"])) return null;
  // Right after it starts, or while Anthropic doesn't tell it the limits, it answers with an empty list.
  const sources = body["sources"];
  if (!body["buckets"].length && isObject(sources) && sources["oauth"] === null) return "unread";
  const buckets = list(body["buckets"]).filter(({ type, utilization }) =>
    text(type) && (utilization == null || (typeof utilization === "number" && Number.isFinite(utilization) && utilization >= 0)),
  );
  // An empty list is normal on cold start. A broken response shouldn't clear the last good reading.
  if (body["buckets"].length && !buckets.length) return null;
  const now = Date.now();
  const rows: QuotaRow[] = [];
  for (const { type, utilization, resetsAt, observedAt } of buckets) {
    if (typeof utilization !== "number" || typeof type !== "string") continue;
    const window = windowOf(type);
    if (!window) continue;
    // Keep 0.57 at 57% when the card rounds down to a whole percent.
    const percent = Number((Math.min(utilization, 1) * 100).toPrecision(14));
    const row = parseUsage({ limits: [{ ...window, percent, resets_at: resetTime(resetsAt) }] })?.[0];
    if (!row) continue;
    if (typeof observedAt === "number" && Number.isFinite(observedAt) && observedAt >= 0) row.observedAtMs = observedAt;
    if (!isCurrent(row, now)) continue;
    if (type === "five_hour") rows.unshift(row);
    else rows.push(row);
  }
  return { rows: [...rows, ...extraUsage(body["extraUsage"])] };
}
