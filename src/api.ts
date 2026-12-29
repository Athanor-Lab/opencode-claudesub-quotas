import { resolveToken } from "./auth.js";
import type { FetchResult } from "./types.js";
import { parseUsage } from "./usage.js";

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const API_TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_AFTER_MS = 5 * 60_000;

/** Fetches the plan limits. Never throws: every failure is in the result. */
export async function fetchUsage(): Promise<FetchResult> {
  const auth = await resolveToken();
  if (!auth.ok) return auth;

  try {
    const response = await fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": "opencode-claudesub-quotas/0.3.0",
      },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });

    if (response.status === 401) return { ok: false, error: "expired" };
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      return {
        ok: false,
        error: "rate_limited",
        retryAfterMs: seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS,
      };
    }
    if (!response.ok) return { ok: false, error: "network" };

    const rows = parseUsage(await response.json().catch(() => null));
    return rows ? { ok: true, rows, plan: auth.plan } : { ok: false, error: "format" };
  } catch {
    return { ok: false, error: "network" };
  }
}
