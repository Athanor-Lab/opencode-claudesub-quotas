import { findLogin, renewLogin, type Login } from "./auth.js";
import { askJson } from "./request.js";
import type { FetchResult } from "./types.js";
import { parseUsage } from "./usage.js";

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";

/** Fetches the plan limits. Never throws: every failure is in the result. */
export async function fetchUsage(): Promise<FetchResult> {
  let login = await findLogin();
  // A token given by hand isn't Claude Code's to renew.
  let canRenew = !process.env["CLAUDE_CODE_OAUTH_TOKEN"];
  if (login?.isExpired) {
    await renewLogin();
    canRenew = false;
    login = await findLogin();
  }
  if (!login) return { ok: false, error: "no_credentials" };

  // Also with a login that is still expired: the answer tells a refused one from no network.
  let answer = await ask(login);
  if (!answer.ok && answer.error === "expired" && canRenew) {
    // Refused before its time. Another Claude Code can have renewed it in the meantime.
    await renewLogin();
    const next = await findLogin();
    if (next && next.token !== login.token) {
      login = next;
      answer = await ask(login);
    }
  }
  if (!answer.ok) {
    const { error, retryAfterMs } = answer;
    return { ok: false, error, ...(retryAfterMs ? { retryAfterMs } : {}) };
  }
  const rows = parseUsage(answer.body);
  return rows ? { ok: true, rows, plan: login.plan } : { ok: false, error: "format" };
}

const ask = ({ token }: Login) => askJson(USAGE_URL, { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" });
