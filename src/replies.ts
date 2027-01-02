import { CLAUDE_ID } from "./types.js";

interface Heard {
  sessionID: string;
  native: { rateLimit?: unknown };
}

/**
 * Picks the limits out of OpenCode's events, when a reply of Claude ends. Null for everything else:
 * in the same session another provider can reply, and that says nothing about Claude.
 */
export function createListener(): (event: { type: string; data?: unknown }) => Heard | null {
  /** Who replies now, by session. */
  const providers = new Map<string, unknown>();
  return ({ type, data }) => {
    const { sessionID, model, native } = (data ?? {}) as { sessionID?: string; model?: { providerID?: unknown }; native?: { rateLimit?: unknown } };
    if (typeof sessionID !== "string") return null;
    if (type === "session.step.started") providers.set(sessionID, model?.providerID);
    if (type === "session.deleted") providers.delete(sessionID);
    if (type !== "session.step.ended" || providers.get(sessionID) !== CLAUDE_ID) return null;
    return { sessionID, native: native?.rateLimit === undefined ? {} : { rateLimit: native.rateLimit } };
  };
}
