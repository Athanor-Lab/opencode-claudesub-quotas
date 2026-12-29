import { Plugin } from "@opencode/plugin";
import { createLimits } from "./limits.js";
import { loadPrices } from "./pricing.js";
import type { Credential } from "./providers/types.js";
import { Quotas, type LimitsInput } from "./rpc.js";

// Shared by every folder the server has open.
const limits = createLimits();

/** Runs in the server, where OpenCode can hand out the credentials it saved. */
export default Plugin.define({
  id: "opencode-claudesub-quotas",
  async setup(context) {
    async function credentialOf(id: string): Promise<Credential | undefined> {
      const { connection } = context.integration;
      const active = await connection.active(id);
      const value = active && (await connection.resolve(active));
      return value && value.type !== "external" ? (value as Credential) : undefined;
    }

    await context.rpc.register(Quotas, {
      limits: async (input) => {
        const { id, maxAgeMs } = input as LimitsInput;
        return { state: await limits.get(id, maxAgeMs, credentialOf) };
      },
      prices: async () => ({ prices: Object.fromEntries(await loadPrices()) }),
    });
  },
});
