import { afterEach, expect, test } from "bun:test";
import { fetchLimits } from "./fetch.js";
import { meridianProvider } from "./meridian.js";
import type { QuotaRow } from "../types.js";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

const settings = { baseURL: "https://example.com/team/v1/", apiKey: "proxy-key" };

function configured(baseURL = settings.baseURL) {
  const result = meridianProvider({ ...settings, baseURL });
  if (!result || typeof result === "string") throw new Error("Expected a configured provider");
  return result;
}

test("supports Meridian's default HTTP address and other loopback hosts only", async () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]", "127.0.0.2"]) {
    const url = `http://${host}:3456/v1`;
    expect(configured(url).url).toBe(`${url}/usage/quota`);
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname !== "/v1/usage/quota" || request.headers.get("authorization") !== "Bearer proxy-key") {
        return new Response(null, { status: 401 });
      }
      return Response.json({ buckets: [{ type: "five_hour", utilization: 0.42 }] });
    },
  });
  try {
    const { connector, credential } = configured(server.url.href);
    expect(await fetchLimits(connector, "work", credential)).toMatchObject({ ok: true, rows: [{ percent: 42 }] });
  } finally {
    server.stop(true);
  }
});

test("asks only the configured Meridian for the active profile, keeping its key in the header", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Response.json({ profile: "private", buckets: [] });
  }) as unknown as typeof fetch;
  const { connector, credential } = configured();
  expect(await fetchLimits(connector, "work", credential)).toEqual({ ok: true, rows: [], plan: null });
  expect(sent).toMatchObject([{
    url: "https://example.com/team/v1/usage/quota",
    init: { method: "GET", headers: { Authorization: "Bearer proxy-key" }, redirect: "error" },
  }]);
  expect(configured("https://example.com").url).toBe("https://example.com/v1/usage/quota");
});

test("rejects unsafe or incomplete Meridian settings before making a request", () => {
  for (const baseURL of [
    "bad", "http://example.com/v1", "http://localhost.example.com", "http://127.0.0.1.example.com",
    "http://192.168.1.1", "http://[::]", "http://0.0.0.0", "ftp://localhost", "http://me:pass@localhost",
    "https://me:pass@example.com/v1", "https://example.com/v1?a=b", "https://example.com/v1#fragment",
  ]) {
    expect(meridianProvider({ ...settings, baseURL })).toBe("meridian_url");
  }
  for (const apiKey of [null, 1, "", "   ", undefined]) {
    expect(meridianProvider({ ...settings, apiKey })).toBe("meridian_key");
  }
});

test("converts Meridian fractions and epoch milliseconds, keeping model limits separate", () => {
  const source = configured().connector.sources[0]!;
  const result = source.read({
    profile: "private",
    buckets: [
      { type: "seven_day", utilization: 0.91, resetsAt: null },
      { type: "five_hour", utilization: 0.42, resetsAt: 4_102_444_800_000 },
      { type: "seven_day_opus", utilization: 0, resetsAt: null },
      { type: "seven_day_fable", utilization: 0.8, resetsAt: 1e30 },
      { type: "seven_day_sonnet", utilization: null, resetsAt: 1_798_848_000_000 },
    ],
  }, "work");
  expect(result).toMatchObject({ rows: [
    { label: "5-hour limit", percent: 42, windowMs: 18_000_000, resetsAt: "2100-01-01T00:00:00.000Z" },
    { label: "Weekly · all models", percent: 91, windowMs: 604_800_000, severity: "critical", resetsAt: null },
    { label: "Weekly · Opus", percent: 0, isSingleModel: true },
    { label: "Weekly · Fable", percent: 80, isSingleModel: true, severity: "warning", resetsAt: null },
  ] });
  expect(JSON.stringify(result)).not.toContain("private");
});

test("keeps app quotas out of the model limits and preserves model version numbers", () => {
  const source = configured().connector.sources[0]!;
  expect(source.read({ buckets: [
    { type: "seven_day_oauth_apps", utilization: 0.75 },
    { type: "seven_day_cowork", utilization: 0.8 },
    { type: "seven_day_omelette", utilization: 0.7 },
    { type: "seven_day_opus_4_5", utilization: 0.29 },
    { type: "seven_day_fable_5_2", utilization: 0.57 },
  ] }, "work")).toMatchObject({ rows: [
    { label: "Weekly · Opus 4.5", percent: 29, isSingleModel: true },
    { label: "Weekly · Fable 5.2", percent: 57, isSingleModel: true },
  ] });
});

test("reads older SDK reset times in seconds and keeps fractional percentages", () => {
  expect(configured().connector.sources[0]!.read({ buckets: [
    { type: "five_hour", utilization: 0.573, resetsAt: 4_102_444_800 },
  ] }, "work")).toMatchObject({ rows: [{ percent: 57.3, resetsAt: "2100-01-01T00:00:00.000Z" }] });
});

test("ignores expired readings and observations older than their whole window", () => {
  const hour = 3_600_000;
  const now = Date.now();
  expect(configured().connector.sources[0]!.read({ buckets: [
    { type: "five_hour", utilization: 0.9, observedAt: now - 3 * hour, resetsAt: now - hour },
    { type: "seven_day", utilization: 0.8, observedAt: now - 8 * 24 * hour, resetsAt: null },
    { type: "seven_day_opus", utilization: 0, observedAt: now - hour, resetsAt: null },
  ] }, "work")).toMatchObject({ rows: [{ label: "Weekly · Opus", percent: 0 }] });
});

test("distinguishes malformed answers from missing readings and never invents usage", () => {
  const source = configured().connector.sources[0]!;
  for (const body of [null, {}, "text", { buckets: {} }, { buckets: [null, {}] }, { buckets: [{ type: "five_hour", utilization: "bad" }] }]) {
    expect(source.read(body, "work")).toBeNull();
  }
  expect(source.read({ buckets: [{ type: "five_hour", utilization: null }] }, "work")).toEqual({ rows: [] });
  expect(source.read({ buckets: [
    null, {}, { type: "five_hour", utilization: -1 }, { type: "seven_day", utilization: "unknown" },
    { type: "seven_day", utilization: null }, { type: "unknown", utilization: 0.5 },
  ] }, "work")).toEqual({ rows: [] });
});

test("shows what was spent on extra usage, because Claude can count a proxy's requests there", () => {
  const source = configured().connector.sources[0]!;
  const read = (extraUsage: unknown) => {
    const { rows } = source.read({ buckets: [{ type: "seven_day", utilization: 0.31 }], extraUsage }, "work") as { rows: QuotaRow[] };
    return rows.map(({ label, percent, amount }) => ({ label, percent, amount }));
  };
  const weekly = { label: "Weekly \u00b7 all models", percent: 31, amount: undefined };
  const spent = { isEnabled: true, monthlyLimit: 50, usedCredits: 12.4, utilization: 24.8, currency: "EUR", exponent: 2 };
  expect(read(spent)).toEqual([weekly, { label: "Extra usage", percent: null, amount: { value: 12.4, unit: "EUR" } }]);
  expect(read({ ...spent, usedCredits: 0 })).toEqual([weekly, { label: "Extra usage", percent: null, amount: { value: 0, unit: "EUR" } }]);
  // Turned off, or from a Meridian that still counted in cents and doesn't say so.
  for (const other of [{ ...spent, isEnabled: false }, { ...spent, exponent: undefined }, { ...spent, usedCredits: null }, null, undefined, "no"]) {
    expect(read(other)).toEqual([weekly]);
  }
});
