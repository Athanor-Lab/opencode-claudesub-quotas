import { findLogin, renewLogin } from "./auth.js";
import { askJson } from "./request.js";
import type { FetchResult } from "./types.js";
import { parseUsage } from "./usage.js";

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";

/** Fetches the plan limits. Never throws: every failure is in the result. */
export async function fetchUsage(): Promise<FetchResult> {
  let login = await findLogin();
  if (login?.isExpired) {
    await renewLogin();
    login = await findLogin();
  }
  if (!login) return { ok: false, error: "no_credentials" };

  // Also with a login that is still expired: the answer tells a refused one from no network.
  const answer = await askJson(USAGE_URL, {
    Authorization: `Bearer ${login.token}`,
    "anthropic-beta": "oauth-2025-04-20",
  });
  if (!answer.ok) {
    const { error, retryAfterMs } = answer;
    return { ok: false, error, ...(retryAfterMs ? { retryAfterMs } : {}) };
  }
  const rows = parseUsage(answer.body);
  return rows ? { ok: true, rows, plan: login.plan } : { ok: false, error: "format" };
}
