import { createSignal, onCleanup } from "solid-js";
import type { Tokens } from "./session.js";

/** The first message of a round comes some milliseconds before or after its start. */
const SLACK_MS = 250;
const PAGE_SIZE = 100;
/** Enough for ten times the longest round seen. Beyond that the tokens stay unknown. */
const MAX_PAGES = 15;

interface Message {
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

interface Page {
  data: Message[];
  cursor: { next?: string | null };
}

/**
 * Finds the tokens of rounds. OpenCode loads a subagent's messages only from the events it
 * sees, so the ones of a round that started before are asked for, once.
 */
export function createRoundReader(
  loaded: { list(sessionID: string): readonly Message[]; sync(sessionID: string): Promise<void> },
  server: {
    list(input: { sessionID: string; limit: number; order?: "desc"; cursor?: string }): Promise<Page>;
  },
) {
  /** Messages that come right before one that OpenCode has loaded, by session. */
  const [older, setOlder] = createSignal<Record<string, { beforeID: string; messages: Message[]; isAll: boolean }>>({});
  const asked = new Set<string>();
  let queue = Promise.resolve();
  let isGone = false;
  onCleanup(() => (isGone = true));

  function read(sessionID: string, round: Round): Tokens[] | null {
    const messages = loaded.list(sessionID);
    const known = older()[sessionID];
    const index = known ? messages.findIndex((message) => message.id === known.beforeID) : -1;
    if (index === -1) return roundTokens(messages, round);
    return roundTokens([...known!.messages, ...messages.slice(index)], round, known!.isAll);
  }

  async function load(sessionID: string, round: Round): Promise<void> {
    const isMissing = () => !isGone && read(sessionID, round) === null;
    // OpenCode keeps what it reads here up to date, but it is only the newest page.
    if (isMissing()) await loaded.sync(sessionID);
    const beforeID = loaded.list(sessionID)[0]?.id;
    if (!beforeID || !isMissing()) return;

    const found: Message[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, cursor: next } = await server.list({
        sessionID,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : { order: "desc" }),
      });
      found.push(...data);
      const start = found.findIndex((message) => message.time.created <= round.startMs);
      if (start !== -1) found.length = start + 1;
      cursor = next.next ?? undefined;
      if (start !== -1 || !cursor) break;
    }
    const index = found.findIndex((message) => message.id === beforeID);
    const messages = found.slice(index + 1).reverse();
    if (index !== -1 && !isGone) setOlder((all) => ({ ...all, [sessionID]: { beforeID, messages, isAll: !cursor } }));
  }

  return (sessionID: string, round: Round): Tokens[] | null => {
    const tokens = read(sessionID, round);
    const key = `${sessionID} ${round.startMs}`;
    if (tokens === null && !asked.has(key)) {
      asked.add(key);
      // One subagent at a time. If it fails, the number stays unknown.
      queue = queue.then(() => load(sessionID, round)).catch(() => {});
    }
    return tokens;
  };
}
