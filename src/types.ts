/** The server part's RPC, also named by windows that can't load its definition. */
export const RPC_ID = "opencode-gauges";

/** The provider that signs in through Claude Code. Its limits come with Claude Code's own login. */
export const CLAUDE_ID = "claude-agent";

/** The event the server part sends when a setting changes. */
export const SETTINGS_EVENT = `rpc.${RPC_ID}.settings`;

export interface Settings {
  /** Writes tokens with all their digits, "524,454", and not as "524K". */
  fullTokens: boolean;
}

export const DEFAULT_SETTINGS: Settings = { fullTokens: false };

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
  /** When the provider measured this window, if it served a cached reading. */
  observedAtMs?: number;
  /** How long the limit's window is, when the service has a fixed one. */
  windowMs?: number;
  /** Counts one model only. opencode-pitstop stops only that model for it. */
  isSingleModel?: boolean;
  /** Doesn't count the messages to a model, but images or completions for example. opencode-pitstop never stops for it. */
  isOtherUse?: boolean;
  severity: Severity;
}

export interface Amount {
  value: number;
  /** A currency code such as "USD", or a word such as "points". */
  unit: string;
}

export type QuotaError =
  | "meridian_provider"
  | "meridian_url"
  | "meridian_key"
  | "unread"
  | "no_credentials"
  | "expired"
  | "rate_limited"
  /** No answer arrived. */
  | "network"
  /** The service answered with this HTTP status. */
  | `http_${number}`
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
  /** The provider sells plans with limits, and not only credits. opencode-pitstop needs it while there are no rows. */
  hasLimits?: boolean;
}

export type FetchResult =
  | {
      ok: true;
      rows: QuotaRow[];
      plan: string | null;
      /** There are no rows because the key was refused. Some services do that to who has no plan. */
      isRefused?: boolean;
    }
  | { ok: false; error: QuotaError; retryAfterMs?: number };
