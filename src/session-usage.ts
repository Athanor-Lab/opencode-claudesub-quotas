import { usePlugin } from "@opencode/plugin/tui";
import type { createEarlierReader } from "./models-reader.js";
import { splitByModel } from "./models.js";
import type { SessionUsage } from "./session.js";

export type EarlierReader = ReturnType<typeof createEarlierReader>;

/** Tells what a session used by itself, without its subagents, by model. */
export function createSessionUsage(earlierOf: EarlierReader) {
  const { data, location } = usePlugin();

  function modelName(ref: { id: string; providerID: string }): string {
    const models = data.location.model.list(location) ?? [];
    return models.find((item) => item.id === ref.id && item.providerID === ref.providerID)?.name ?? ref.id;
  }

  /** The model that wrote the last reply. The session's own is the one chosen for the next. */
  const lastModel = (id: string) =>
    data.session.message.list(id).findLast((message) => message.type === "assistant")?.model ?? data.session.get(id)?.model;

  function usageOf(id: string): SessionUsage[] {
    const session = data.session.get(id);
    if (!session) return [];
    const last = lastModel(id);
    return splitByModel(session, last, last ? earlierOf(session, last) : []).map((used) => ({
      ...used,
      modelName: used.model ? modelName(used.model) : "",
    }));
  }

  return { modelName, usageOf };
}
