import { Rpc } from "@opencode/plugin/rpc";
import type { Totals } from "./session.js";
import { RPC_ID, type QuotaState } from "./types.js";

/** What the sidebar asks the server. Keys never leave the server: only names, percentages and amounts do. */
export const Quotas = Rpc.define({
  id: RPC_ID,
  methods: {
    limits: {
      input: {
        type: "object",
        properties: {
          /** The integration that signs in to the provider. */
          id: { type: "string" },
          /** Fetches again when the known limits are older. Null never fetches. */
          maxAgeMs: { type: ["number", "null"] },
        },
        required: ["id", "maxAgeMs"],
        additionalProperties: false,
      },
      output: { type: "object", properties: { state: { type: ["object", "null"] } }, required: ["state"] },
    },
    /** The list prices of ~/.claude/pricing.tsv, for windows that can't read files. */
    prices: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object", properties: { prices: { type: "object" } }, required: ["prices"] },
    },
  },
  events: {},
});

export interface LimitsInput {
  id: string;
  maxAgeMs: number | null;
}

export interface LimitsOutput {
  state: QuotaState | null;
}

export interface PricesOutput {
  /** Dollars per token, by model. */
  prices: Record<string, Totals>;
}
