import type { QuotaRow } from "../types.js";

/** What OpenCode saved when the user connected the provider. */
export type Credential =
  | { type: "oauth"; access: string; refresh: string; metadata?: Record<string, unknown> }
  | { type: "key"; key: string; metadata?: Record<string, unknown> };

export interface Request {
  url: string;
  method?: "GET" | "POST";
  headers: Record<string, string>;
}

export interface Reading {
  plan?: string | null;
  rows: QuotaRow[];
}

/**
 * What an answer means: limits to show, a refused key (some services say so with HTTP 200),
 * "unread" from a service in between that doesn't know them now, or null when the shape isn't the
 * expected one. An empty list of rows means there is nothing to show for this account.
 */
export type Outcome = Reading | "refused" | "unread" | null;

export interface Source {
  /** Null when this kind of sign-in can't read it. */
  request: (credential: Credential, id: string) => Request | null;
  read: (body: unknown, id: string) => Outcome;
  /** Asked only when the sources before it had nothing to show. */
  isFallback?: boolean;
  /** Being refused means that the account or the key doesn't have this, not that the key is wrong. */
  mayRefuse?: boolean;
}

export interface Connector {
  /** IDs of the integrations in OpenCode. */
  ids: readonly string[];
  name: string;
  sources: Source[];
}
