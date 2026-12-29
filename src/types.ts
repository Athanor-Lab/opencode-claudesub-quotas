/** The server part's RPC, also named by windows that can't load its definition. */
export const RPC_ID = "opencode-claudesub-quotas";

export type Severity = "normal" | "warning" | "critical";

/** One limit or balance, ready to render. */
export interface QuotaRow {
  id: string;
  label: string;
  /** How much of the limit is used, or null for an amount that has no limit. */
  percent: number | null;
  /** Shown in place of the percentage. */
  amount?: Amount;
  resetsAt: string | null;
  severity: Severity;
}

export interface Amount {
  value: number;
  /** A currency code such as "USD", or a word such as "points". */
  unit: string;
}

export type QuotaError =
  | "no_credentials"
  | "expired"
  | "rate_limited"
  | "network"
  | "format"
  /** The part of the plugin that runs in the server isn't there. */
  | "no_server";

export interface QuotaState {
  /** The provider's name. */
  name: string;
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
