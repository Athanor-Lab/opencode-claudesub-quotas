import { Plugin } from "@opencode/plugin";
import { createLimits } from "./limits.js";
import { loadPrices } from "./pricing.js";
import type { Credential } from "./providers/types.js";
import { Quotas, type LimitsInput, type SettingsInput } from "./rpc.js";
import { createSettings } from "./settings.js";

// Shared by every folder the server has open.
const limits = createLimits();
const settings = createSettings();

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

    const { events } = await context.rpc.register(Quotas, {
      limits: async (input) => {
        const { id, maxAgeMs } = input as LimitsInput;
        return { state: await limits.get(id, maxAgeMs, credentialOf) };
      },
      settings: async (input) => {
        const { fullTokens } = input as SettingsInput;
        const known = await settings.get();
        if (fullTokens === undefined || fullTokens === known.fullTokens) return { ...known };
        const changed = await settings.set({ fullTokens });
        await events.emit("settings", { ...changed });
        return { ...changed };
      },
      prices: async () => ({ prices: Object.fromEntries(await loadPrices()) }),
    });
  },
});
