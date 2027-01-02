import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fetchUsage } from "./api.js";
import { connectorOf, fetchLimits } from "./providers/fetch.js";
import { meridianState, type MeridianProvider } from "./providers/meridian.js";
import { PLANS } from "./providers/plans.js";
import type { Credential } from "./providers/types.js";
import { CLAUDE_ID, type FetchResult, type QuotaRow, type QuotaState } from "./types.js";
import { parseReply } from "./usage.js";

/** Count up when `QuotaRow` says something new that older rows would get wrong. */
const CACHE_FILE = join(homedir(), ".cache", "opencode-gauges", "limits-v5.json");
const RETRY_AFTER_ERROR_MS = 60_000;

interface Entry {
  state: QuotaState;
  /** When the service allows the next request. */
  blockedUntilMs: number;
  lastAttemptMs: number;
  inflight: Promise<QuotaState> | null;
  heard?: Heard;
}

/** Limits that came with a reply. */
interface Heard {
  sessionID: string;
  rows: QuotaRow[];
  atMs: number;
}

type Saved = Record<string, { state: QuotaState; blockedUntilMs: number; heard?: Heard }>;

interface Options {
  /** Where the last known limits are kept, or null to keep them in memory only. */
  file?: string | null;
  fetchClaude?: () => Promise<FetchResult>;
}

/**
 * Knows the limits of every provider that can tell them. All the windows ask the same one,
 * so each limit is fetched once.
 */
export function createLimits({ file = CACHE_FILE, fetchClaude = fetchUsage }: Options = {}) {
  const entries = new Map<string, Entry>();
  let loading: Promise<void> | null = null;

  /**
   * The limits of a provider, fetched when the known ones are older than `maxAgeMs`: 0 always
   * fetches and null never does. Null when the provider has no limits to show.
   */
  async function get(
    id: string,
    maxAgeMs: number | null,
    credentialOf: (id: string) => Promise<Credential | undefined>,
    proxy?: MeridianProvider,
  ): Promise<QuotaState | null> {
    const connector = proxy?.connector ?? connectorOf(id);
    if (id !== CLAUDE_ID && !connector) return null;
    await (loading ??= load());

    let key = CLAUDE_ID;
    let run = fetchClaude;
    if (connector) {
      const credential = proxy?.credential ?? await credentialOf(id);
      if (!credential) return null;
      key = keyOf(id, credential, proxy?.url);
      run = () => fetchLimits(connector, id, credential);
    }
    const entry = entryOf(key, connector?.name ?? "Claude");
    if (maxAgeMs !== null) await update(entry, maxAgeMs, run);

    // An account without limits has nothing to show. While nothing is known yet, the card says so.
    if (proxy) return meridianState({ ...entry.state, hasLimits: true }, Date.now());
    const state = bestOf(entry);
    if (state.rows.length === 0 && state.fetchedAtMs !== null && !state.error) return null;
    return { ...state, hasLimits: !connector || PLANS.includes(connector) };
  }

  function entryOf(key: string, name: string): Entry {
    const entry = entries.get(key) ?? {
      state: { name, rows: [], plan: null, fetchedAtMs: null, error: null },
      blockedUntilMs: 0,
      lastAttemptMs: 0,
      inflight: null,
    };
    entries.set(key, entry);
    return entry;
  }

  /**
   * Takes what the provider told with a reply of Claude, for when its limits can't be read. A reply
   * without limits means that they didn't change: Claude Code tells each session only the new ones.
   */
  async function hear(sessionID: string, native: unknown): Promise<void> {
    const rows = parseReply((native as { rateLimit?: unknown } | null | undefined)?.rateLimit);
    await (loading ??= load());
    const entry = entryOf(CLAUDE_ID, "Claude");
    if (rows.length > 0) {
      entry.heard = { sessionID, rows, atMs: Date.now() };
      await save();
    } else if (entry.heard?.sessionID === sessionID) entry.heard.atMs = Date.now();
  }

  async function update(entry: Entry, maxAgeMs: number, run: () => Promise<FetchResult>): Promise<void> {
    const now = Date.now();
    const age = entry.state.fetchedAtMs === null ? Infinity : now - entry.state.fetchedAtMs;
    if (!entry.inflight) {
      if (age < maxAgeMs || now < entry.blockedUntilMs) return;
      if (now - entry.lastAttemptMs < Math.min(maxAgeMs, RETRY_AFTER_ERROR_MS)) return;
      entry.lastAttemptMs = now;
      entry.inflight = settle(entry, run).finally(() => {
        entry.inflight = null;
      });
    }
    await entry.inflight;
  }

  async function settle(entry: Entry, run: () => Promise<FetchResult>): Promise<QuotaState> {
    const answer = await run();
    // With rows from before, the account does have limits: what is wrong is the key.
    const isOver = answer.ok && answer.isRefused && entry.state.rows.length > 0;
    const result: FetchResult = isOver ? { ok: false, error: "expired" } : answer;
    if (result.ok) {
      entry.state = { ...entry.state, rows: result.rows, plan: result.plan, fetchedAtMs: Date.now(), error: null };
    } else {
      entry.state = { ...entry.state, error: result.error };
      if (result.retryAfterMs) entry.blockedUntilMs = Date.now() + result.retryAfterMs;
    }
    if (result.ok || result.retryAfterMs) await save();
    return entry.state;
  }

  async function load(): Promise<void> {
    if (!file) return;
    try {
      const saved = JSON.parse(await readFile(file, "utf-8")) as Saved;
      for (const [key, { state, blockedUntilMs, heard }] of Object.entries(saved)) {
        if (!Array.isArray(state.rows) || typeof state.name !== "string") continue;
        entries.set(key, { state: { ...state, error: null }, blockedUntilMs, lastAttemptMs: 0, inflight: null, ...(heard ? { heard } : {}) });
      }
    } catch {
      // No usable cache yet.
    }
  }

  async function save(): Promise<void> {
    if (!file) return;
    const saved: Saved = {};
    for (const [key, { state, blockedUntilMs, heard }] of entries) saved[key] = { state, blockedUntilMs, ...(heard ? { heard } : {}) };
    const partial = `${file}.${process.pid}.partial`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(partial, JSON.stringify(saved), { mode: 0o600 });
      await rename(partial, file);
    } catch {
      // The cache only saves requests, so the card works without it.
    }
  }

  return { get, hear };
}

/** What was read has every limit. When that fails, what came later with a reply is better than an error. */
function bestOf({ state, heard }: Entry): QuotaState {
  if (!state.error || !heard || heard.atMs <= (state.fetchedAtMs ?? 0)) return state;
  const labels = heard.rows.map(({ label }) => label);
  const isNew = ({ label }: QuotaRow) => !state.rows.some((row) => row.label === label);
  const known = state.rows.map((row) => {
    const fresh = heard.rows[labels.indexOf(row.label)];
    return fresh ? { ...row, percent: fresh.percent, resetsAt: fresh.resetsAt, severity: fresh.severity } : row;
  });
  return { ...state, rows: [...heard.rows.filter(isNew), ...known], fetchedAtMs: heard.atMs, error: null };
}

export type Limits = ReturnType<typeof createLimits>;

/** Tells accounts apart without keeping anything of the key. OAuth tokens change, their account doesn't. */
function keyOf(id: string, credential: Credential, url?: string): string {
  const account = credential.type === "key" ? credential.key : JSON.stringify(credential.metadata?.["accountID"] ?? credential.metadata?.["orgID"] ?? "");
  // Two folders can give the same provider ID and placeholder key to different servers.
  const identity = url ? JSON.stringify([id, url, account]) : `${id} ${account}`;
  return `${id}:${createHash("sha256").update(identity).digest("hex").slice(0, 16)}`;
}
