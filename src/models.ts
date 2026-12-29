import { isSameModel, modelKey, type ModelRef, type Tokens } from "./session.js";

/** The server gives up to 200 messages at a time. */
export const PAGE_SIZE = 100;

export interface Reply {
  model: ModelRef;
  time: { created: number };
  tokens?: Tokens;
  cost?: number;
}

export interface Page<T> {
  data: T[];
  cursor?: { next?: string | null };
}

/** What one model used in a session. */
export interface ModelUsage {
  model: ModelRef | undefined;
  tokens: Tokens;
  cost: number;
}

/**
 * Reads what a session used with other models than its last one. Null when it can't be read.
 * `readPage` gives the replies newest first.
 */
export async function readEarlierUsage(
  session: { time: { created: number } },
  last: ModelRef,
  readPage: (cursor?: string) => Promise<Page<Reply> | null>,
): Promise<ModelUsage[] | null> {
  const usage = new Map<string, ModelUsage>();
  let cursor: string | undefined;
  do {
    const page = await readPage(cursor);
    if (!page) return null;
    for (const { model, time, tokens, cost = 0 } of page.data) {
      // A fork has copies of the replies before it, but starts again from no tokens.
      if (time.created < session.time.created) return [...usage.values()];
      if (!tokens || isSameModel(model, last)) continue;
      const known = usage.get(modelKey(model)) ?? { model, tokens: NONE, cost: 0 };
      usage.set(modelKey(model), { model, tokens: combine(known.tokens, tokens, 1), cost: known.cost + cost });
    }
    cursor = page.cursor?.next ?? undefined;
  } while (cursor);
  return [...usage.values()];
}

/**
 * Splits what a session used by model. The last model gets what is left, also what isn't in any
 * reply, such as the title.
 */
export function splitByModel(
  session: { tokens: Tokens; cost: number },
  last: ModelRef | undefined,
  earlier: readonly ModelUsage[],
): ModelUsage[] {
  let { tokens, cost } = session;
  for (const usage of earlier) {
    tokens = combine(tokens, usage.tokens, -1);
    cost -= usage.cost;
  }
  const { input, output, reasoning, cache } = tokens;
  // More than the total: the replies aren't only of this session.
  if (Math.min(input, output, reasoning, cache.read, cache.write) < 0) return [{ model: last, ...pick(session) }];
  // Subtracting dollars can leave a trace.
  return [...earlier, { model: last, tokens, cost: cost < 1e-9 ? 0 : cost }];
}

const NONE: Tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };

const pick = ({ tokens, cost }: { tokens: Tokens; cost: number }) => ({ tokens, cost });

function combine(left: Tokens, right: Tokens, sign: 1 | -1): Tokens {
  return {
    input: left.input + sign * right.input,
    output: left.output + sign * right.output,
    reasoning: left.reasoning + sign * right.reasoning,
    cache: {
      read: left.cache.read + sign * right.cache.read,
      write: left.cache.write + sign * right.cache.write,
    },
  };
}
