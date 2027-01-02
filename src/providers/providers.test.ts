import { afterEach, describe, expect, test } from "bun:test";
import { formatAmount } from "../format.js";
import { CONNECTORS, connectorOf, fetchLimits } from "./fetch.js";
import type { Credential } from "./types.js";

const KEY: Credential = { type: "key", key: "secret-key" };
const OAUTH: Credential = { type: "oauth", access: "secret-access", refresh: "secret-refresh", metadata: { accountID: "acc-1", orgID: "org-1" } };
const SOON = "2027-01-02T00:00:00.000Z";
const SOON_MS = Date.parse(SOON);

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

interface Sent {
  url: string;
  headers: Record<string, string>;
}

/** Answers each address with a status or a body. Addresses that aren't listed answer 404. */
function pretend(answers: Record<string, unknown>): Sent[] {
  const sent: Sent[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string> });
    const answer = Object.entries(answers).find(([part]) => url.includes(part))?.[1] ?? 404;
    return typeof answer === "number" ? new Response("{}", { status: answer }) : Response.json(answer);
  }) as unknown as typeof fetch;
  return sent;
}

/** What the card shows: "label value [reset]". */
async function show(id: string, answers: Record<string, unknown>, credential = KEY) {
  pretend(answers);
  const result = await fetchLimits(connectorOf(id)!, id, credential);
  if (!result.ok) return result.error;
  const rows = result.rows.map(({ label, percent, amount, resetsAt }) =>
    [label, percent === null ? formatAmount(amount!) : `${Math.round(percent * 10) / 10}%`, resetsAt === SOON ? "reset" : ""].join(" ").trim(),
  );
  return [...(result.plan ? [`plan ${result.plan}`] : []), ...rows];
}

/** What each limit counts. */
async function counts(id: string, answers: Record<string, unknown>, credential = KEY) {
  pretend(answers);
  const result = await fetchLimits(connectorOf(id)!, id, credential);
  if (!result.ok) throw new Error(result.error);
  return Object.fromEntries(result.rows.map(({ label, isSingleModel, isOtherUse }) => [label, isSingleModel ? "one model" : isOtherUse ? "other use" : "messages"]));
}

describe("what a limit counts", () => {
  test("ChatGPT's additional limits count one model each", async () => {
    const window = (percent: number, seconds: number) => ({ used_percent: percent, limit_window_seconds: seconds, reset_at: SOON_MS / 1000 });
    const body = {
      rate_limit: { primary_window: window(10, 18_000), secondary_window: window(10, 604_800) },
      additional_rate_limits: [{ limit_name: "GPT-5.3-Codex-Spark", rate_limit: { primary_window: window(99, 18_000), secondary_window: window(50, 604_800) } }],
    };
    expect(await counts("openai", { "wham/usage": body }, OAUTH)).toEqual({
      "5-hour limit": "messages",
      "Weekly limit": "messages",
      "5-hour \u00b7 GPT-5.3-Codex-Spark": "one model",
      "Weekly \u00b7 GPT-5.3-Codex-Spark": "one model",
    });
  });

  test("images, completions and tools are apart from the messages to a model", async () => {
    const left = (percent: number) => ({ entitlement: 100, remaining: percent, percent_remaining: percent });
    const snapshots = { premium_interactions: left(90), chat: left(90), completions: left(0) };
    expect(await counts("github-copilot", { copilot_internal: { quota_reset_date: "2027-01-02", quota_snapshots: snapshots } }, OAUTH)).toEqual({
      "Premium requests": "messages",
      Chat: "messages",
      Completions: "other use",
    });
    const entry = (type: string, unit: number, percentage: number) => ({ type, unit, number: 5, percentage, nextResetTime: SOON_MS });
    expect(await counts("zai-coding-plan", { "api.z.ai": { success: true, data: { limits: [entry("TOKENS_LIMIT", 3, 10), entry("TIME_LIMIT", 5, 100)] } } })).toEqual({
      "5-hour limit": "messages",
      "Tools, monthly": "other use",
    });
    const window = (percentUsed: number) => ({ percentUsed, resetAt: SOON_MS });
    const usage = { active: true, dailyInputTokens: window(0.1), weeklyInputTokens: window(0.1), dailyImages: window(1) };
    expect(await counts("nano-gpt", { "subscription/v1": usage })).toEqual({ "Daily tokens": "messages", "Weekly tokens": "messages", "Daily images": "other use" });
  });
});

describe("plans", () => {
  test("ChatGPT names its windows by their length", async () => {
    const window = (percent: number, seconds: number) => ({ used_percent: percent, limit_window_seconds: seconds, reset_at: SOON_MS / 1000 });
    const body = {
      plan_type: "promax",
      rate_limit: { primary_window: window(12, 18_000), secondary_window: window(40, 604_800) },
      additional_rate_limits: [{ limit_name: "Spark", rate_limit: { primary_window: window(3, 18_000), secondary_window: null } }],
    };
    expect(await show("openai", { "wham/usage": body }, OAUTH)).toEqual(["plan Pro Max", "5-hour limit 12% reset", "Weekly limit 40% reset", "5-hour \u00b7 Spark 3% reset"]);
    expect(await show("openai", { "wham/usage": body }, KEY)).toEqual([]);
  });

  test("Copilot turns what is left into what is used, and skips unlimited ones", async () => {
    const snapshots = { premium_interactions: { entitlement: 300, remaining: 270, percent_remaining: "90" }, chat: { unlimited: true, percent_remaining: 100 }, completions: { entitlement: 0, remaining: 0, percent_remaining: 0 } };
    const body = { copilot_plan: "individual", quota_reset_date: "2027-01-02", quota_snapshots: snapshots };
    expect(await show("github-copilot", { "api.github.com/copilot_internal/user": body }, OAUTH)).toEqual(["plan Pro", "Premium requests 10% reset"]);
    const company: Credential = { ...OAUTH, metadata: { enterpriseUrl: "https://ghe.example.com/" } };
    expect(await show("github-copilot", { "https://api.ghe.example.com/copilot_internal/user": body }, company)).toHaveLength(2);
  });

  test("SuperGrok reads a missing value as 0 only during its period", async () => {
    const period = (start: number, end: number) => ({ config: { currentPeriod: { start: new Date(start).toISOString(), end: new Date(end).toISOString() } }, subscriptionTier: "SUPERGROK" });
    const [now, week] = [Date.now(), 7 * 86_400_000];
    expect(await show("xai", { billing: period(now - 1000, now - 1000 + week) }, OAUTH)).toEqual(["plan SuperGrok", "Weekly limit 0%"]);
    expect(await show("xai", { billing: period(now - 2 * week, now - week) }, OAUTH)).toEqual(["plan SuperGrok"]);
  });

  test("GLM tells its windows apart, and errors sent as a success", async () => {
    const entry = (type: string, unit: number, number: number, percentage: number) => ({ type, unit, number, percentage, nextResetTime: SOON_MS });
    const body = { code: 200, success: true, data: { level: "pro", limits: [entry("TOKENS_LIMIT", 3, 5, 12), entry("TOKENS_LIMIT", 6, 1, 40), entry("TIME_LIMIT", 5, 1, 3)] } };
    expect(await show("zai-coding-plan", { "api.z.ai": body })).toEqual(["plan Pro", "5-hour limit 12% reset", "Weekly limit 40% reset", "Tools, monthly 3% reset"]);
    expect(await show("zhipuai-coding-plan", { "open.bigmodel.cn": { code: 401, success: false } })).toBe("expired");
    expect(await show("zhipuai-coding-plan", { "open.bigmodel.cn": { code: 500, success: false } })).toEqual([]);
  });

  test("Kimi reads both shapes", async () => {
    const usages = { limit_5h: { used_ratio: 0.12, reset_time: SOON }, limit_7d: { used_ratio: "0.3", reset_time: SOON } };
    expect(await show("kimi-code-plan-global", { "api.kimi.ai": { usages } })).toEqual(["5-hour limit 12% reset", "Weekly limit 30% reset"]);
    const limits = [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "88", resetTime: SOON } }];
    expect(await show("kimi-code-plan-cn", { "api.kimi.com": { limits } })).toEqual(["5-hour limit 12% reset"]);
  });

  test("MiniMax skips other quotas, and keys that aren't of a plan", async () => {
    const main = { model_name: "general", current_interval_remaining_percent: 88, current_interval_status: 1, end_time: SOON_MS, current_weekly_remaining_percent: 60, current_weekly_status: 3 };
    const body = { model_remains: [{ model_name: "video" }, main], base_resp: { status_code: 0 } };
    expect(await show("minimax-coding-plan", { "api.minimax.io": body })).toEqual(["5-hour limit 12% reset"]);
    expect(await show("minimax-cn", { "api.minimaxi.com": { base_resp: { status_code: 1004 } } })).toEqual([]);
  });

  test("Mistral, Synthetic, ClinePass, OpenCode Go and Neuralwatt", async () => {
    const windows = [{ name: "month", usage_percentage: 42.5, resets_at: SOON }, { name: "5h", usage_percentage: 10, resets_at: null }];
    expect(await show("mistral", { budget: { vibe_budget: { included: true, windows }, api_budget: { included: false, usage_percentage: 5 } } })).toEqual(["5-hour limit 10%", "Monthly limit 42.5% reset"]);
    expect(await show("mistral", { budget: 403 })).toEqual([]);
    expect(await show("synthetic", { quotas: { rollingFiveHourLimit: { percentRemaining: 75 }, weeklyTokenLimit: { percentRemaining: 98, nextRegenAt: SOON } } })).toEqual(["5-hour limit 25%", "Weekly limit 2% reset"]);
    expect(await show("synthetic", { quotas: { subscription: { limit: 135, requests: 27, renewsAt: SOON } } })).toEqual(["Requests 20% reset"]);
    expect(await show("cline-pass", { "usage-limits": { success: true, data: { limits: [{ type: "five_hour", percentUsed: 12, resetsAt: SOON }] } } })).toEqual(["5-hour limit 12% reset"]);
    const meter = (percent: number) => ({ status: "ok", percent, resetsAt: SOON });
    expect(await show("opencode-go", { "zen/go": { usage: { rolling: meter(12), weekly: meter(30), monthly: meter(100) } } }, OAUTH)).toEqual(["5-hour limit 12% reset", "Weekly limit 30% reset", "Monthly limit 100% reset"]);
    expect(await show("neuralwatt", { quota: { balance: { credits_remaining_usd: 32.68 }, subscription: null } })).toEqual(["Credits left $32.68"]);
  });

  test("plans without an active subscription show the credits instead", async () => {
    const hours = { usage: 0.5, cap: 4, reset_at: SOON };
    expect(await show("chutes", { subscription_usage: { subscription: true, four_hour: hours, monthly: { uncapped: true } }, "users/me": { balance: 9 } })).toEqual(["4-hour limit 12.5% reset"]);
    expect(await show("chutes", { subscription_usage: { subscription: false }, "users/me": { balance: 12.4 } })).toEqual(["Credits left $12.40"]);
    expect(await show("nano-gpt", { "subscription/v1": { active: true, weeklyInputTokens: { percentUsed: 0.1, resetAt: SOON_MS }, dailyInputTokens: null } })).toEqual(["Weekly tokens 10% reset"]);
    expect(await show("nano-gpt", { "subscription/v1": { active: false }, "check-balance": { usd_balance: "129.46956" } })).toEqual(["Credits left $129.47"]);
    expect(await show("ollama-cloud", { balance: { included: { balance_usd: 72.5, allowance_usd: 100, period: { until: SOON } }, purchased: { balance_usd: 25 } } })).toEqual(["Included credits 27.5% reset", "Bought credits $25.00"]);
    expect(await show("llmgateway", { "v1/key": { data: { devPlan: "pro", devPlanCreditsUsed: "25", devPlanCreditsLimit: "250", devPlanPremiumCreditsUsed: "5", devPlanPremiumWeeklyLimit: "20", devPlanPremiumWeekResetsAt: SOON } } })).toEqual(["plan Pro", "Plan credits 10%", "Premium, weekly 25% reset"]);
  });
});

test("balances keep their currency and their scale", async () => {
  const key = { limit: 500, limit_remaining: 400, limit_reset: "weekly", usage_monthly: 420 };
  expect(await show("openrouter", { "v1/credits": { data: { total_credits: 100, total_usage: 87.6 } }, "v1/key": { data: key } })).toEqual(["Credits left $12.40", "Key limit, weekly 20%", "Spent this month $420.00"]);
  expect(await show("openrouter", { "v1/credits": 403, "v1/key": { data: { ...key, limit: null, limit_remaining: null } } })).toEqual(["Spent this month $420.00"]);
  expect(await show("vercel", { credits: { balance: "95.50", total_used: "4.50", token_pass: null } })).toEqual(["Credits left $95.50", "Spent so far $4.50"]);
  expect(await show("deepseek", { balance: { balance_infos: [{ currency: "CNY", total_balance: "110.00" }] } })).toEqual(["Credits left \u00a5110.00"]);
  expect(await show("moonshotai", { "api.moonshot.ai": { data: { available_balance: -1.5 } } })).toEqual(["Credits left -$1.50"]);
  expect(await show("moonshotai-cn", { "api.moonshot.cn": { data: { available_balance: 49.58894 } } })).toEqual(["Credits left \u00a549.59"]);
  expect(await show("siliconflow-cn", { "user/info": { data: { totalBalance: "88.88" } } })).toEqual(["Credits left \u00a588.88"]);
  expect(await show("novita-ai", { detail: { availableBalance: "1000000" } })).toEqual(["Credits left $100.00"]);
  expect(await show("venice", { rate_limits: { data: { apiTier: { id: "paid" }, balances: { USD: 50.23, DIEM: 0 } } } })).toEqual(["plan Paid", "Credits left $50.23"]);
  expect(await show("poe", { current_balance: { current_point_balance: 900 } }, OAUTH)).toEqual(["Points left 900 points"]);
});

test("smaller services", async () => {
  expect(await show("huggingface", { credits: { balanceUsd: 12.4, balances: [] } })).toEqual(["Credits left $12.40"]);
  expect(await show("huggingface", { credits: 403 })).toEqual([]);
  expect(await show("helicone", { balance: { data: { balance: 12.4 }, error: null } })).toEqual(["Credits left $12.40"]);
  expect(await show("edenai", { credits: { credits: -1, available: 9 } })).toEqual(["Credits left $9.00"]);
  expect(await show("aimlapi", { billing: { current_balance: 12.4, currency: "USD" } })).toEqual(["Credits left $12.40"]);
  expect(await show("kilo", { balance: { balance: 0 } })).toEqual(["Credits left $0.00"]);
  expect(await show("ofox", { balance: { balance: 42.1357, currency: "USD" } })).toEqual(["Credits left $42.14"]);
  expect(await show("aiand", { balance: { balance: "42.75000000", currency: "usd" } })).toEqual(["Credits left $42.75"]);
  expect(await show("abliteration-ai", { credits: { data: { total_credits: 100, total_usage: 57.8 } } })).toEqual(["Credits left $42.20"]);
  expect(await show("abliteratedllm", { balance: { available_usd: "12.34", key_daily_cap_usd: "10", key_daily_spent_usd: "5.0" } })).toEqual(["Credits left $12.34", "Key limit, daily 50%"]);
  expect(await show("hopper", { balance: { credits_remaining_usd: 24.813205 } })).toEqual(["Credits left $24.81"]);
  expect(await show("kenari", { balance: { available_micro_idr: 24_500_000 } })).toEqual(["Credits left IDR 24.50"]);
  expect(await show("kunavo", { balance: { available_usd: 9.44, api_key: { monthly_limit: { limit_usd: 50, spent_usd: 12.5, resets_at: SOON } } } })).toEqual(["Credits left $9.44", "Key limit, monthly 25% reset"]);
  expect(await show("pareto", { balance: { currency: "USD", balance: "-1.5", spend_month: "3.98" } })).toEqual(["Credits left -$1.50", "Spent this month $3.98"]);
  expect(await show("primalabs", { credits: { cap_usd: 25, spent_usd: 7.5, balance_usd: 17.5 } })).toEqual(["Credits left $17.50", "Spending limit 30%"]);
  expect(await show("primalabs", { credits: { cap_usd: null, spent_usd: 7.5, balance_usd: null } })).toEqual(["Spent $7.50"]);
  expect(await show("stepfun", { "api.stepfun.com": { balance: 12.5 } })).toEqual(["Credits left 12.5 credits"]);
});

test("Cloudflare needs the account, and answers in cents", async () => {
  const account: Credential = { type: "key", key: "secret-key", metadata: { accountId: "acc/1" } };
  expect(await show("cloudflare-ai-gateway", { "accounts/acc%2F1/": { result: { balance: 1250.5 } } }, account)).toEqual(["Credits left $12.51"]);
  delete process.env["CLOUDFLARE_ACCOUNT_ID"];
  expect(await show("cloudflare-ai-gateway", {})).toEqual([]);
});

test("a refused key, an unknown answer and a broken service are told apart", async () => {
  expect(await show("deepseek", { balance: 401 })).toBe("expired");
  expect(await show("deepseek", { balance: { hello: 1 } })).toBe("format");
  expect(await show("deepseek", { balance: 500 })).toBe("http_500");
  expect(await show("deepseek", { balance: 429 })).toBe("rate_limited");
});

test("every provider survives answers of any shape", async () => {
  for (const { ids } of CONNECTORS) {
    for (const body of [null, [], "text", 7, {}, { data: null }, { data: [] }, { data: { limits: [null, 3] } }]) {
      for (const credential of [KEY, OAUTH]) {
        const shown = await show(ids[0]!, { "http": body }, credential);
        expect(Array.isArray(shown) ? shown.filter((row) => /NaN|undefined|null/.test(row)) : [], ids[0]).toEqual([]);
      }
    }
  }
});

test("sends the credential only over HTTPS, and only in a header", async () => {
  const all = CONNECTORS.flatMap(({ ids }) => ids);
  expect(all.filter((id, index) => all.indexOf(id) !== index)).toEqual([]);
  for (const id of all) {
    for (const credential of [KEY, OAUTH]) {
      const sent = pretend({ http: 401 });
      await fetchLimits(connectorOf(id)!, id, credential);
      for (const { url, headers } of sent) {
        expect(url, id).toStartWith("https://");
        expect(url, id).not.toContain("secret");
        expect(Object.values(headers).filter((value) => value.includes("secret")), id).toHaveLength(1);
      }
    }
  }
});
