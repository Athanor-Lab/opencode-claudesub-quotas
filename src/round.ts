import type { Tokens } from "./session.js";

/** The first message of a round comes some milliseconds before or after its start. */
const SLACK_MS = 250;

export interface Message {
  id: string;
  type: string;
  time: { created: number };
  tokens?: Tokens;
}

/** A stretch of work of a subagent: from when it was woken up until it stopped. */
export interface Round {
  startMs: number;
  endMs: number;
}

/**
 * The last round. Events tell first when it starts and ends, because the session's own
 * times are read again only afterwards.
 */
export function lastRound(
  time: { created: number; updated: number; busy?: number; idle?: number },
  seen: { startedMs: number | null; endedMs: number | null } | undefined,
  /** Null when it has stopped. */
  nowMs: number | null,
): Round {
  const startMs = Math.max(time.busy ?? time.created, seen?.startedMs ?? 0);
  const endMs = nowMs ?? Math.max(time.idle ?? time.updated, seen?.endedMs ?? 0);
  return { startMs, endMs: Math.max(startMs, endMs) };
}

/**
 * The tokens of each reply of a round. Null when its first messages aren't loaded, because
 * the plugin started later: part of the tokens would look like all of them.
 */
export function roundTokens(messages: readonly Message[], { startMs }: Round, isAll = false): Tokens[] | null {
  if (!isAll && !messages.some((message) => message.time.created <= startMs + SLACK_MS)) return null;
  return messages.flatMap(({ type, time, tokens }) =>
    type === "assistant" && tokens && time.created >= startMs ? [tokens] : [],
  );
}
