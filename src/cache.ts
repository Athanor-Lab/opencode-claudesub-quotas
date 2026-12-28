import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fetchUsage } from "./api.js";
import type { QuotaState } from "./types.js";

const CACHE_FILE = join(homedir(), ".cache", "opencode-claudesub-quotas", "usage-v3.json");
const RETRY_AFTER_ERROR_MS = 60_000;

interface SavedState extends QuotaState {
  /** When Anthropic allows the next request, for every terminal. */
  blockedUntilMs?: number;
}

let state: QuotaState = { rows: [], plan: null, fetchedAtMs: null, error: null };
let lastAttemptMs = 0;
let blockedUntilMs = 0;
let inflight: Promise<QuotaState> | null = null;

/**
 * Returns the plan limits, fetching them only when the known ones are older
 * than `maxAgeMs`. Pass 0 to force a fetch. Concurrent calls share one fetch.
 */
export function refresh(maxAgeMs: number): Promise<QuotaState> {
  inflight ??= update(maxAgeMs).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Returns the last known limits, also from other terminals, without fetching. */
export async function readShared(): Promise<QuotaState> {
  await loadFromDisk();
  return state;
}

async function update(maxAgeMs: number): Promise<QuotaState> {
  const now = Date.now();
  if (isFresh(maxAgeMs, now) || now < blockedUntilMs) return state;
  if (now - lastAttemptMs < Math.min(maxAgeMs, RETRY_AFTER_ERROR_MS)) return state;

  // Another terminal may have fetched already, or been told to wait.
  await loadFromDisk();
  if (isFresh(maxAgeMs, now) || now < blockedUntilMs) return state;

  lastAttemptMs = now;
  const result = await fetchUsage();
  if (result.ok) {
    state = { rows: result.rows, plan: result.plan, fetchedAtMs: Date.now(), error: null };
    await saveToDisk();
  } else {
    state = { ...state, error: result.error };
    if (result.retryAfterMs) {
      blockedUntilMs = Date.now() + result.retryAfterMs;
      await saveToDisk();
    }
  }
  return state;
}

function isFresh(maxAgeMs: number, now: number): boolean {
  return state.fetchedAtMs !== null && now - state.fetchedAtMs < maxAgeMs;
}

async function loadFromDisk(): Promise<void> {
  try {
    const saved = JSON.parse(await readFile(CACHE_FILE, "utf-8")) as SavedState;
    if (typeof saved.blockedUntilMs === "number") blockedUntilMs = Math.max(blockedUntilMs, saved.blockedUntilMs);
    if (!Array.isArray(saved.rows) || typeof saved.fetchedAtMs !== "number") return;
    if (saved.fetchedAtMs > (state.fetchedAtMs ?? 0)) {
      state = { rows: saved.rows, plan: saved.plan, fetchedAtMs: saved.fetchedAtMs, error: null };
    }
  } catch {
    // No usable cache yet.
  }
}

async function saveToDisk(): Promise<void> {
  try {
    await mkdir(dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify({ ...state, blockedUntilMs } satisfies SavedState), { mode: 0o600 });
  } catch {
    // The cache only saves requests, so the panel works without it.
  }
}
