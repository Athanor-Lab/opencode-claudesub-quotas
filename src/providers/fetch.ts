import type { FetchResult, QuotaRow } from "../types.js";
import { KEYS } from "./keys.js";
import { PLANS } from "./plans.js";
import type { Connector, Credential, Request } from "./types.js";

const TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_AFTER_MS = 5 * 60_000;

export const CONNECTORS: readonly Connector[] = [...PLANS, ...KEYS];

export const connectorOf = (id: string): Connector | undefined => CONNECTORS.find((connector) => connector.ids.includes(id));

/** Asks a provider for its limits. Never throws: every failure is in the result. */
export async function fetchLimits(connector: Connector, id: string, credential: Credential): Promise<FetchResult> {
  const rows: QuotaRow[] = [];
  let plan: string | null = null;
  for (const source of connector.sources) {
    if (source.isFallback && rows.length > 0) continue;
    const request = source.request(credential, id);
    if (!request) continue;
    const answer = await ask(request);
    if (!answer.ok) {
      if (source.mayRefuse && (answer.error === "expired" || answer.error === "absent")) continue;
      if (answer.error === "absent") return { ok: false, error: "network" };
      return { ok: false, error: answer.error, ...(answer.retryAfterMs ? { retryAfterMs: answer.retryAfterMs } : {}) };
    }
    const outcome = source.read(answer.body, id);
    if (outcome === "refused" && source.mayRefuse) continue;
    if (outcome === "refused") return { ok: false, error: "expired" };
    if (!outcome) return { ok: false, error: "format" };
    rows.push(...outcome.rows);
    plan ??= outcome.plan ?? null;
  }
  return { ok: true, rows, plan };
}

type Answer =
  | { ok: true; body: unknown }
  | { ok: false; error: "expired" | "rate_limited" | "network" | "format" | "absent"; retryAfterMs?: number };

async function ask({ url, method = "GET", headers }: Request): Promise<Answer> {
  try {
    const response = await fetch(url, {
      method,
      headers: { Accept: "application/json", "User-Agent": "opencode-claudesub-quotas/0.3.0", ...headers },
      // A redirect could take the key to another site.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) {
      const body: unknown = await response.json().catch(() => undefined);
      return body === undefined ? { ok: false, error: "format" } : { ok: true, body };
    }
    void response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) return { ok: false, error: "expired" };
    if (response.status === 404 || response.status === 402) return { ok: false, error: "absent" };
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      return { ok: false, error: "rate_limited", retryAfterMs: seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS };
    }
    return { ok: false, error: "network" };
  } catch {
    return { ok: false, error: "network" };
  }
}
