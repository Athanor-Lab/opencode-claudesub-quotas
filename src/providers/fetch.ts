import { askJson } from "../request.js";
import type { FetchResult, QuotaRow } from "../types.js";
import { KEYS } from "./keys.js";
import { PLANS } from "./plans.js";
import type { Connector, Credential } from "./types.js";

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
    const answer = await askJson(request.url, request.headers, request.method);
    if (!answer.ok) {
      const { status = 0, retryAfterMs } = answer;
      const isRefused = status === 401 || status === 403;
      const isAbsent = status === 404 || status === 402;
      if (source.mayRefuse && (isRefused || isAbsent)) continue;
      const error = isRefused ? "expired" : answer.error;
      return { ok: false, error, ...(retryAfterMs ? { retryAfterMs } : {}) };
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
