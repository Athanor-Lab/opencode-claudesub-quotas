import { expect, test } from "bun:test";
import { join } from "node:path";
import { createLimits } from "./limits.js";
import { createLimitsReader, type Integrations } from "./reader.js";

const ROOT = join(import.meta.dir, "..");

/** OpenCode with what it saved about some integrations. */
const pretend = (saved: Record<string, object>): Integrations => ({
  integration: {
    connection: {
      active: async (id) => (id in saved ? { id } : undefined),
      resolve: async (connection) => saved[(connection as { id: string }).id],
    },
  },
});

test("other plugins find it under its own name", async () => {
  const { exports } = await Bun.file(join(ROOT, "package.json")).json();
  expect(Object.keys(await import(join(ROOT, exports["./limits"])))).toEqual(["createLimitsReader"]);
});

test("takes what came with a reply, where the limits can't be read", async () => {
  const limits = createLimits({ file: null, fetchClaude: async () => ({ ok: false as const, error: "expired" as const }) });
  const read = createLimitsReader(pretend({}), limits);
  expect((await read("claude-agent", 0)).state?.error).toBe("expired");
  await Bun.sleep(2);
  await read.hear("main", { rateLimit: { unifiedWindows: { seven_day: { utilization: 0.28, resetsAt: 1_900_000_000 } } } });
  expect((await read("claude-agent", 0)).state).toMatchObject({ error: null, rows: [{ percent: 28 }] });
});

test("answers like the plugin, and never hands out a credential", async () => {
  let fetched = 0;
  const rows = [{ id: "week", label: "Weekly \u00b7 all models", percent: 24, resetsAt: null, severity: "normal" as const }];
  const limits = createLimits({ file: null, fetchClaude: async () => (fetched++, { ok: true as const, rows, plan: "Max" }) });
  const read = createLimitsReader(pretend({ "claude-agent": { type: "external" } }), limits);
  expect((await read("claude-agent", null)).state).toMatchObject({ rows: [], fetchedAtMs: null });
  expect(fetched).toBe(0);
  expect((await read("claude-agent", 60_000)).state).toMatchObject({ name: "Claude", rows, plan: "Max" });
  await read("claude-agent", 60_000);
  expect(fetched).toBe(1);
  // Nobody can tell the limits of these.
  expect(await read("something-else", 60_000)).toEqual({ state: null });
  expect(await read("openrouter", 60_000)).toEqual({ state: null });
});
