import { formatDollars } from "./format.js";
import { CLAUDE_ID } from "./types.js";

export interface Tokens {
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number };
}

export interface Totals {
  input: number;
  /** Includes reasoning, which is billed as output. */
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

/** Dollars per token. */
export type Prices = ReadonlyMap<string, Totals>;

export interface ModelRef {
  id: string;
  providerID: string;
}

/** Providers can share a sign-in, and two folders can give the same provider ID to different servers. */
export function quotaTarget(directory: string, providerID: string, id = providerID) {
  return {
    key: JSON.stringify([directory, providerID, id]),
    directory,
    ids: id === providerID ? { id } : { id, providerID },
  };
}

export type QuotaTarget = ReturnType<typeof quotaTarget>;

/** What OpenCode answers about a folder that was deleted. Its sessions are still there. */
export function isFolderGone(answer: unknown): boolean {
  return (answer as { _tag?: unknown } | null | undefined)?._tag === "LocationNotFoundError";
}

export interface SessionUsage {
  model: ModelRef | undefined;
  modelName: string;
  tokens: Tokens;
  cost: number;
}

export function sumTokens(sessions: ReadonlyArray<{ tokens: Tokens }>): Totals {
  const totals: Totals = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  for (const { tokens } of sessions) {
    totals.input += tokens.input;
    totals.output += tokens.output + tokens.reasoning;
    totals.cacheWrite += tokens.cache.write;
    totals.cacheRead += tokens.cache.read;
  }
  return totals;
}

/**
 * Tokens read or written for the first time. Cache reads are left out: every step
 * reads the whole conversation again, so they add up to many times its size.
 */
export function newTokens(totals: Totals): number {
  return totals.input + totals.output + totals.cacheWrite;
}

/** How many other models the subagents used, not counting the ones that did nothing. */
export function countOtherModels(
  own: ModelRef | undefined,
  subagents: ReadonlyArray<{ model?: ModelRef | undefined; tokens: Tokens }>,
): number {
  const others = subagents.flatMap(({ model, tokens }) => {
    const used = sumTokens([{ tokens }]);
    return model && !isSameModel(model, own) && newTokens(used) + used.cacheRead > 0 ? [modelKey(model)] : [];
  });
  return new Set(others).size;
}

export const modelKey = ({ providerID, id }: ModelRef): string => `${providerID}/${id}`;

export const isSameModel = (one: ModelRef, other: ModelRef | undefined): boolean =>
  other !== undefined && modelKey(one) === modelKey(other);

export interface Cost {
  dollars: number;
  /** Some of it comes from list prices. */
  estimated: boolean;
  /** Some session has no known price, so the real cost is higher. */
  isPartial: boolean;
}

/**
 * Adds up what the sessions cost. OpenCode reports 0 on a Claude plan, so those
 * are estimated from list prices. Returns null when no price is known, or nothing was used.
 */
export function costOf(sessions: readonly SessionUsage[], prices: Prices): Cost | null {
  let dollars = 0;
  let known = 0;
  let unknown = 0;
  let estimated = false;
  for (const session of sessions) {
    if (session.cost > 0) {
      dollars += session.cost;
      known++;
      continue;
    }
    const used = sumTokens([session]);
    if (used.input + used.output + used.cacheWrite + used.cacheRead === 0) continue;
    const price = prices.get(session.model?.id ?? "") ?? prices.get(priceKey(session.modelName));
    if (!price) {
      unknown++;
      continue;
    }
    known++;
    estimated = true;
    dollars +=
      used.input * price.input +
      used.output * price.output +
      used.cacheWrite * cacheWritePrice(session.model, price) +
      used.cacheRead * price.cacheRead;
  }
  return known === 0 ? null : { dollars, estimated, isPartial: unknown > 0 };
}

/**
 * What Claude Code caches for OpenCode is kept for an hour, and Anthropic's price for that is
 * twice the input. The price list only has the one for five minutes.
 *
 * OpenCode doesn't tell the two apart, so this was checked on 2026-12-29 in Claude Code's own
 * records (`cache_creation` in ~/.claude/projects, version 2.1.358): 4,579 replies to OpenCode
 * wrote 55,635,180 tokens for an hour and none for five minutes, 3,011 of them in subagents.
 * Claude Code's own subagents do use five minutes, but OpenCode opens a session for each of its.
 */
function cacheWritePrice(model: ModelRef | undefined, price: Totals): number {
  return model?.providerID === CLAUDE_ID ? 2 * price.input : price.cacheWrite;
}

/** "$8.95", "≈ $8.95" from list prices, or "≥ $8.95" when some price is missing. */
export function costText({ dollars, estimated, isPartial }: Cost): string {
  return `${isPartial ? "\u2265 " : estimated ? "\u2248 " : ""}${formatDollars(dollars)}`;
}

export function parsePrices(tsv: string): Prices {
  const prices = new Map<string, Totals>();
  for (const line of tsv.split("\n")) {
    const [model, ...columns] = line.trim().split("\t");
    const [input, output, cacheWrite, cacheRead] = columns.map(Number);
    if (!model || !(input! >= 0 && output! >= 0 && cacheWrite! >= 0 && cacheRead! >= 0)) continue;
    prices.set(model, { input: input!, output: output!, cacheWrite: cacheWrite!, cacheRead: cacheRead! });
  }
  return prices;
}

/** "Opus 5.6" and "Claude Opus 5.6" become "claude-opus-5-6". */
function priceKey(modelName: string): string {
  const name = modelName.toLowerCase().replace(/^claude\s+/, "");
  return `claude-${name.replace(/[\s.]+/g, "-")}`;
}
