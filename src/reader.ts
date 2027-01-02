/**
 * The limits for another plugin's server part, which can use them also where this plugin isn't
 * loaded: `import { createLimitsReader } from "opencode-gauges/limits"`. Keep it compatible.
 */
import { createLimits, type Limits } from "./limits.js";
import type { Credential } from "./providers/types.js";
import type { LimitsOutput } from "./rpc.js";

/** The part of OpenCode's plugin context that hands out the credentials it saved. */
export interface Integrations {
  integration: {
    connection: {
      active(id: string): Promise<unknown>;
      resolve(connection: never): Promise<unknown>;
    };
  };
}

/** One for every folder that the server has open, so that each limit is fetched once. */
let shared: Limits | undefined;

export interface LimitsReader {
  /** Answers like this plugin's `limits` method: null never fetches, and 0 always does. */
  (id: string, maxAgeMs: number | null): Promise<LimitsOutput>;
  /** Takes the `native` data of a step of Claude Agent that ended, which can have limits for when they can't be read. */
  hear(sessionID: string, native: unknown): Promise<void>;
}

export function createLimitsReader(
  { integration: { connection } }: Integrations,
  limits: Limits = (shared ??= createLimits()),
): LimitsReader {
  async function credentialOf(id: string): Promise<Credential | undefined> {
    const active = await connection.active(id);
    const value = active ? ((await connection.resolve(active as never)) as { type: string } | undefined) : undefined;
    return value && value.type !== "external" ? (value as Credential) : undefined;
  }
  const read = async (id: string, maxAgeMs: number | null) => ({ state: await limits.get(id, maxAgeMs, credentialOf) });
  return Object.assign(read, { hear: limits.hear });
}
