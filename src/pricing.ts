import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parsePrices, type Prices } from "./session.js";

const PRICING_FILE = join(homedir(), ".claude", "pricing.tsv");

/** Reads ~/.claude/pricing.tsv: model, input, output, cache write, cache read. */
export async function loadPrices(): Promise<Prices> {
  return parsePrices(await readFile(PRICING_FILE, "utf-8").catch(() => ""));
}
