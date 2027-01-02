import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorOf, planTitle, renderPanel } from "./format.js";
import { createLimits } from "./limits.js";
import { createLimitsReader, type Integrations } from "./reader.js";

const ROOT = join(import.meta.dir, "..");
const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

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

test("a Meridian provider has plan limits and never inherits Claude Agent's reply", async () => {
  const limits = createLimits({ file: null, fetchClaude: async () => ({ ok: false, error: "no_credentials" }) });
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "https://proxy.example.com/v1", apiKey: "x" } } }) },
  }, limits);
  globalThis.fetch = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch;
  await read.hear("local", { rateLimit: { unifiedWindows: { seven_day: { utilization: 0.28, resetsAt: 1_900_000_000 } } } });
  expect((await read("claude-agent", 0)).state).toMatchObject({ hasLimits: true, rows: [{ percent: 28 }] });
  expect((await read("claude-agent", 0, "work")).state).toMatchObject({
    name: "Meridian", hasLimits: true, rows: [], error: "expired",
  });
});

test("only listed providers use Meridian, with their own settings and no saved sign-in", async () => {
  const lookedUp: string[] = [];
  const context = {
    ...pretend({ work: { type: "oauth", access: "unrelated" } }),
    options: { meridian: ["work", "other", "gone"] },
    provider: {
      async get({ providerID }: { providerID: string }) {
        lookedUp.push(providerID);
        if (providerID === "gone") throw new Error("Provider not found");
        return { data: { settings: { baseURL: `https://${providerID}.example.com/v1`, apiKey: "x" } } };
      },
    },
  };
  const sent: string[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push(`${url} ${new Headers(init.headers).get("authorization")}`);
    return Response.json({ buckets: [{ type: "five_hour", utilization: 0.42 }] });
  }) as unknown as typeof fetch;
  const limits = createLimits({ file: null });
  const read = createLimitsReader(context, limits);
  expect((await read("work", 0)).state).toMatchObject({ name: "Meridian", hasLimits: true, rows: [{ percent: 42 }] });
  expect((await read("shared-login", 0, "other")).state?.rows[0]?.percent).toBe(42);
  expect(await read("work", 0, "unlisted")).toEqual({ state: null });
  expect((await read("gone", 0)).state).toMatchObject({ error: "meridian_provider", hasLimits: true });
  expect(await read("unrelated-meridian", 0)).toEqual({ state: null });
  for (const meridian of [undefined, "work", { work: true }]) {
    const disabled = createLimitsReader({ ...context, options: { meridian } }, limits);
    expect(await disabled("work", 0)).toEqual({ state: null });
  }
  expect(lookedUp).toEqual(["work", "other", "gone"]);
  expect(sent).toEqual([
    "https://work.example.com/v1/usage/quota Bearer x",
    "https://other.example.com/v1/usage/quota Bearer x",
  ]);
});

test("OpenCode's own anthropic provider, pointed at Meridian as its guide says, can be listed too", async () => {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    return Response.json({ buckets: [{ type: "seven_day", utilization: 0.31 }] });
  }) as unknown as typeof fetch;
  const read = createLimitsReader({
    ...pretend({ anthropic: { type: "key", key: "a real Anthropic key" } }),
    options: { meridian: ["anthropic"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "http://127.0.0.1:3456/v1", apiKey: "x" } } }) },
  }, createLimits({ file: null }));
  expect((await read("anthropic", 0)).state).toMatchObject({ name: "Meridian", rows: [{ percent: 31 }] });
  expect(urls).toEqual(["http://127.0.0.1:3456/v1/usage/quota"]);
});

test("a Meridian that couldn't read the limits keeps the last ones and says so", async () => {
  const unread = { buckets: [], extraUsage: null, sources: { oauth: null, sdk: { entryCount: 0 } }, asOf: null };
  let body: object = unread;
  globalThis.fetch = (async () => Response.json(body)) as unknown as typeof fetch;
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "https://proxy.example.com/v1", apiKey: "x" } } }) },
  }, createLimits({ file: null }));
  // Right after it starts there is nothing yet: the card says so, and asks again later.
  const first = (await read("work", 0)).state!;
  expect(first).toMatchObject({ rows: [], fetchedAtMs: null, error: "unread", hasLimits: true });
  expect(renderPanel(first, Date.now())).toContain("Meridian has no numbers yet");
  body = { buckets: [{ type: "seven_day", utilization: 0.31 }], sources: { oauth: { fetchedAt: 1 }, sdk: { entryCount: 0 } } };
  expect((await read("work", 0)).state).toMatchObject({ rows: [{ percent: 31 }], error: null });
  body = unread;
  const later = (await read("work", 0)).state!;
  expect(later).toMatchObject({ rows: [{ percent: 31 }], error: "unread" });
  // On the card it matters only when the numbers get old.
  expect([errorOf(later, Date.now()), errorOf(later, Date.now() + 3_600_000)]).toEqual([null, "unread"]);
  // An account that was read, and has no limits, has nothing to show.
  body = { buckets: [], sources: { oauth: { fetchedAt: 1 }, sdk: { entryCount: 0 } } };
  expect((await read("work", 0)).state?.error ?? null).toBeNull();
});

test("lists the Meridian setting to check without echoing private values", async () => {
  const settings = { baseURL: "http://private.example.com", apiKey: "private-key" };
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work", "missing"] },
    provider: { get: async ({ providerID }) => {
      if (providerID === "missing") throw new Error("private lookup failure");
      return { data: { settings } };
    } },
  }, createLimits({ file: null }));
  const panel = async (id: string) => {
    const { state } = await read(id, 0);
    expect(state).not.toBeNull();
    expect(JSON.stringify(state)).not.toContain("private");
    return renderPanel(state!, Date.now());
  };
  expect(await panel("missing")).toContain("provider ID");
  expect(await panel("work")).toContain("baseURL");
  settings.baseURL = "https://private.example.com";
  settings.apiKey = "";
  expect(await panel("work")).toContain("apiKey");
});

test("a cached Meridian window disappears when its reset passes", async () => {
  const settings = { baseURL: "https://proxy.example.com", apiKey: "x" };
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work"] },
    provider: { get: async () => ({ data: { settings } }) },
  }, createLimits({ file: null }));
  const now = Date.now;
  const start = now();
  globalThis.fetch = (async () => Response.json({ buckets: [
    { type: "five_hour", utilization: 0.9, resetsAt: start + 10_000 },
    { type: "seven_day", utilization: 0.42, resetsAt: null },
  ] })) as unknown as typeof fetch;
  try {
    expect((await read("work", 0)).state?.rows).toHaveLength(2);
    Date.now = () => start + 11_000;
    expect((await read("work", null)).state?.rows).toMatchObject([{ percent: 42 }]);
  } finally {
    Date.now = now;
  }
});

test.each([undefined, "invalid", 1e30])("Meridian windows expire from the last fetch when observedAt is %p", async (observedAt) => {
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "https://proxy.example.com", apiKey: "x" } } }) },
  }, createLimits({ file: null }));
  const now = Date.now;
  const start = now();
  const hour = 3_600_000;
  globalThis.fetch = (async () => Response.json({ buckets: [
    { type: "five_hour", utilization: 0.93, resetsAt: null, observedAt },
    { type: "seven_day", utilization: 0.42, resetsAt: 1e30, observedAt },
  ] })) as unknown as typeof fetch;
  try {
    Date.now = () => start;
    await read("work", 0);
    Date.now = () => start + 5 * hour - 1;
    expect((await read("work", null)).state?.rows).toMatchObject([{ percent: 93 }, { percent: 42 }]);
    Date.now = () => start + 5 * hour;
    expect((await read("work", null)).state?.rows).toMatchObject([{ percent: 42 }]);
    globalThis.fetch = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch;
    Date.now = () => start + 7 * 24 * hour;
    expect((await read("work", 0)).state).toMatchObject({ error: "expired", rows: [] });
  } finally {
    Date.now = now;
  }
});

test("the card shows the age of Meridian's observations while the cache uses the time of the request", async () => {
  const read = createLimitsReader({
    ...pretend({}),
    options: { meridian: ["work"] },
    provider: { get: async () => ({ data: { settings: { baseURL: "https://proxy.example.com", apiKey: "x" } } }) },
  }, createLimits({ file: null }));
  const now = Date.now;
  const start = now();
  const minute = 60_000;
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return Response.json({ buckets: [
      { type: "seven_day", utilization: 0.42, observedAt: start - 9 * minute },
      { type: "five_hour", utilization: 0.9, observedAt: start - 299 * minute },
    ] });
  }) as unknown as typeof fetch;
  try {
    const first = await read("work", 0);
    expect(planTitle(first.state!, start).age).toContain("4h 59m ago");
    Date.now = () => start + 2 * minute;
    const cached = await read("work", 5 * minute);
    expect(requests).toBe(1);
    expect(cached.state?.rows).toMatchObject([{ percent: 42 }]);
    expect(planTitle(cached.state!, Date.now()).age).toContain("11m ago");
  } finally {
    Date.now = now;
  }
});

test("separates Meridian caches by URL and key and keeps both private", async () => {
  const folder = await mkdtemp(join(tmpdir(), "gauges-"));
  const file = join(folder, "limits.json");
  const settings = { baseURL: "https://first.example.com/v1", apiKey: "private-key" };
  const context = {
    ...pretend({}),
    options: { meridian: ["team-proxy"] },
    provider: { get: async () => ({ data: { settings } }) },
  };
  let count = 0;
  globalThis.fetch = (async () => {
    count++;
    if (count === 4) return new Response("private-key", { status: 401 });
    if (count === 5) return Response.json({ buckets: [null, {}] });
    return Response.json({ profile: "private-profile", buckets: [{ type: "seven_day", utilization: count / 10 }] });
  }) as unknown as typeof fetch;
  try {
    const read = createLimitsReader(context, createLimits({ file }));
    const cached = async () => (await read("team-proxy", 60_000)).state?.rows[0]?.percent;
    expect(await cached()).toBe(10);
    expect(await cached()).toBe(10);
    settings.baseURL = "https://second.example.com/v1";
    expect(await read("team-proxy", null)).toMatchObject({ state: { rows: [] } });
    expect(await cached()).toBe(20);
    settings.apiKey = "private-replacement";
    expect(await cached()).toBe(30);
    const refused = await read("team-proxy", 0);
    expect(refused.state).toMatchObject({ rows: [{ percent: 30 }], error: "expired" });
    expect((await read("team-proxy", 0)).state).toMatchObject({ rows: [{ percent: 30 }], error: "format" });
    expect((await read("team-proxy", 0)).state).toMatchObject({ rows: [{ percent: 60 }], error: null });
    expect(JSON.stringify(refused) + await readFile(file, "utf8")).not.toMatch(/private|example\.com/);
  } finally {
    await rm(folder, { recursive: true });
  }
});
