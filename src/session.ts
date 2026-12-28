import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const PRICING_FILE = join(homedir(), ".claude", "pricing.tsv");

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

export interface SessionUsage {
  modelName: string;
  tokens: Tokens;
  cost: number;
}

export function sumTokens(sessions: readonly SessionUsage[]): Totals {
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

/**
 * Adds up what the sessions cost. OpenCode reports 0 on a Claude plan, so those
 * are estimated from list prices. Returns null when a price is missing.
 */
export function costOf(
  sessions: readonly SessionUsage[],
  prices: Prices,
): { dollars: number; estimated: boolean } | null {
  let dollars = 0;
  let estimated = false;
  for (const session of sessions) {
    if (session.cost > 0) {
      dollars += session.cost;
      continue;
    }
    const used = sumTokens([session]);
    if (used.input + used.output + used.cacheWrite + used.cacheRead === 0) continue;
    const price = prices.get(priceKey(session.modelName));
    if (!price) return null;
    estimated = true;
    dollars +=
      used.input * price.input +
      used.output * price.output +
      used.cacheWrite * price.cacheWrite +
      used.cacheRead * price.cacheRead;
  }
  return { dollars, estimated };
}

/** Reads ~/.claude/pricing.tsv: model, input, output, cache write, cache read. */
export async function loadPrices(): Promise<Prices> {
  return parsePrices(await readFile(PRICING_FILE, "utf-8").catch(() => ""));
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
