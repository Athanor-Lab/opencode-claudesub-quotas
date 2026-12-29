import { createSignal, onCleanup } from "solid-js";
import { PAGE_SIZE, readEarlierUsage, type ModelUsage, type Page, type Reply } from "./models.js";
import { modelKey, type ModelRef } from "./session.js";

type Query = { sessionID: string; type: "assistant"; limit: number; order?: "desc"; cursor?: string };

/**
 * Finds what sessions used before their last change of model. OpenCode loads only the newest
 * messages, so the replies are asked for, once for every change. Until then there is nothing.
 */
export function createEarlierReader(server: {
  list(input: Query): Promise<{ data: unknown[]; cursor: Page<Reply>["cursor"] }>;
}) {
  const [known, setKnown] = createSignal<Record<string, { lastKey: string; usage: ModelUsage[] }>>({});
  /** The last model each session was asked with. */
  const asked = new Map<string, string>();
  let queue = Promise.resolve();
  let isGone = false;
  onCleanup(() => (isGone = true));

  async function load(sessionID: string, createdMs: number, last: ModelRef): Promise<void> {
    if (isGone) return;
    const usage = await readEarlierUsage({ time: { created: createdMs } }, last, async (cursor) => {
      const query = { sessionID, type: "assistant", limit: PAGE_SIZE } as const;
      return (await server.list({ ...query, ...(cursor ? { cursor } : { order: "desc" }) })) as Page<Reply>;
    });
    if (usage && !isGone) setKnown((all) => ({ ...all, [sessionID]: { lastKey: modelKey(last), usage } }));
  }

  return (session: { id: string; time: { created: number } }, last: ModelRef): ModelUsage[] => {
    const lastKey = modelKey(last);
    if (asked.get(session.id) !== lastKey) {
      asked.set(session.id, lastKey);
      const { created } = session.time;
      // One session at a time. If it fails, the last model gets everything.
      queue = queue.then(() => load(session.id, created, last)).catch(() => {});
    }
    const found = known()[session.id];
    return found?.lastKey === lastKey ? found.usage : [];
  };
}
