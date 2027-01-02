import { Plugin } from "@opencode/plugin";
import { loadPrices } from "./pricing.js";
import { createLimitsReader } from "./reader.js";
import { Quotas, type LimitsInput, type SettingsInput } from "./rpc.js";
import { createSettings } from "./settings.js";

// Shared by every folder the server has open.
const settings = createSettings();

/** Runs in the server, where OpenCode can hand out the credentials it saved. */
export default Plugin.define({
  id: "opencode-gauges",
  async setup(context) {
    const readLimits = createLimitsReader(context);

    const { events } = await context.rpc.register(Quotas, {
      limits: async (input) => {
        const { id, maxAgeMs } = input as LimitsInput;
        return { ...(await readLimits(id, maxAgeMs)) };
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

    const listening = new AbortController();
    void (async () => {
      for await (const { type, data } of context.event.subscribe({ signal: listening.signal })) {
        if (type === "session.step.ended") void readLimits.hear(data.sessionID, data.native).catch(() => {});
      }
    })().catch(() => {});
    return () => listening.abort();
  },
});
