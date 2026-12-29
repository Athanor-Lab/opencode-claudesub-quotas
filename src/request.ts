import pkg from "../package.json" with { type: "json" };
import type { QuotaError } from "./types.js";

const TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_AFTER_MS = 5 * 60_000;

export type Answer =
  | { ok: true; body: unknown }
  /** Without a status when no answer arrived, or one that can't be read. */
  | { ok: false; error: QuotaError; status?: number; retryAfterMs?: number };

/** Asks a service for some JSON. Never throws: every failure is in the answer. */
export async function askJson(url: string, headers: Record<string, string>, method = "GET"): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { Accept: "application/json", "User-Agent": `${pkg.name}/${pkg.version}`, ...headers },
      // A redirect could take the key to another site.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // A redirect is an answer too, although fetch throws it like a broken connection.
    return { ok: false, error: /redirect/i.test(String(error)) ? "format" : "network" };
  }

  const { status } = response;
  if (response.ok) {
    const body: unknown = await response.json().catch(() => undefined);
    return body === undefined ? { ok: false, error: "format" } : { ok: true, body };
  }
  void response.body?.cancel().catch(() => {});
  if (status === 401) return { ok: false, error: "expired", status };
  if (status === 429) {
    const seconds = Number(response.headers.get("retry-after"));
    const retryAfterMs = seconds > 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS;
    return { ok: false, error: "rate_limited", status, retryAfterMs };
  }
  return { ok: false, error: `http_${status}`, status };
}
