export type Severity = "normal" | "warning" | "critical";

/** How much of a limit one product used, in points of that limit. */
export interface Share {
  label: string;
  percent: number;
}

/** One limit of the plan, ready to render. */
export interface QuotaRow {
  id: string;
  label: string;
  percent: number;
  resetsAt: string | null;
  severity: Severity;
  /** Which products used it, largest first. Empty when Anthropic doesn't say. */
  shares: Share[];
}

export type QuotaError =
  | "no_credentials"
  | "expired"
  | "rate_limited"
  | "network"
  | "format";

export interface QuotaState {
  /** Rows of the last successful fetch. Kept when a later fetch fails. */
  rows: QuotaRow[];
  plan: string | null;
  fetchedAtMs: number | null;
  /** Why the last fetch failed, or null when it succeeded. */
  error: QuotaError | null;
}

export type FetchResult =
  | { ok: true; rows: QuotaRow[]; plan: string | null }
  | { ok: false; error: QuotaError; retryAfterMs?: number };
