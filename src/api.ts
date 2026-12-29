import { resolveToken } from "./auth.js";
import { askJson } from "./request.js";
import type { FetchResult } from "./types.js";
import { parseUsage } from "./usage.js";

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";

/** Fetches the plan limits. Never throws: every failure is in the result. */
export async function fetchUsage(): Promise<FetchResult> {
  const auth = await resolveToken();
  if (!auth.ok) return auth;

  const answer = await askJson(USAGE_URL, {
    Authorization: `Bearer ${auth.token}`,
    "anthropic-beta": "oauth-2025-04-20",
  });
  if (!answer.ok) {
    const { error, retryAfterMs } = answer;
    return { ok: false, error, ...(retryAfterMs ? { retryAfterMs } : {}) };
  }
  const rows = parseUsage(answer.body);
  return rows ? { ok: true, rows, plan: auth.plan } : { ok: false, error: "format" };
}
