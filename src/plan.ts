const TIERS: Record<string, string> = {
  // Renamed on 2026-10-30. The saved login still has the old names.
  default_claude_max_20x: "Ultra",
  default_claude_max_5x: "Max",
};

const SUBSCRIPTIONS: Record<string, string> = {
  pro: "Pro",
  max: "Max",
  team: "Team",
  enterprise: "Enterprise",
};

/** The plan's public name. Unknown plans keep the name Claude Code saved. */
export function planName(subscriptionType: unknown, rateLimitTier: unknown): string | null {
  const tier = typeof rateLimitTier === "string" ? TIERS[rateLimitTier] : undefined;
  if (tier) return tier;
  if (typeof subscriptionType !== "string" || !subscriptionType) return null;
  return SUBSCRIPTIONS[subscriptionType] ?? subscriptionType;
}
