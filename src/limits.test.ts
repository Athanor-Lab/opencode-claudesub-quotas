import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLimits } from "./limits.js";
import type { Credential } from "./providers/types.js";
import { CLAUDE_ID, type FetchResult } from "./types.js";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

let asked = 0;
/** DeepSeek's balance, or a status. */
function pretend(answer: number | string, headers: Record<string, string> = {}) {
  asked = 0;
  globalThis.fetch = (async () => {
    asked++;
    await Bun.sleep(1);
    if (typeof answer === "number") return new Response("{}", { status: answer, headers });
    return Response.json({ balance_infos: [{ currency: "USD", total_balance: answer }] });
  }) as unknown as typeof fetch;
}
const key = (value: string) => async (): Promise<Credential> => ({ type: "key", key: value });
const nobody = async () => undefined;

test("many windows asking together cost one request", async () => {
  pretend("5.00");
  const limits = createLimits({ file: null });
  const states = await Promise.all([1, 2, 3].map(() => limits.get("deepseek", 0, key("a"))));
  expect(asked).toBe(1);
  expect(states.map((state) => state?.rows[0]?.amount?.value)).toEqual([5, 5, 5]);
  expect((await limits.get("deepseek", 60_000, key("a")))?.name).toBe("DeepSeek");
  await limits.get("deepseek", null, key("a"));
  expect(asked).toBe(1);
});

test("another account doesn't see the limits of the first", async () => {
  pretend("5.00");
  const limits = createLimits({ file: null });
  await limits.get("deepseek", 0, key("a"));
  expect((await limits.get("deepseek", null, key("b")))?.rows).toEqual([]);
});

test("shows nothing for providers without limits, or that aren't connected", async () => {
  pretend("5.00");
  const limits = createLimits({ file: null });
  expect(await limits.get("perplexity-agent", 0, key("a"))).toBeNull();
  expect(await limits.get("deepseek", 0, nobody)).toBeNull();
  // An API key of OpenAI has no plan.
  expect(await limits.get("openai", 0, key("a"))).toBeNull();
  expect(asked).toBe(0);
});

test("waits as long as the service says, and keeps what it knew", async () => {
  pretend("5.00");
  const limits = createLimits({ file: null });
  await limits.get("deepseek", 0, key("a"));
  pretend(429, { "retry-after": "60" });
  const state = await limits.get("deepseek", 0, key("a"));
  expect([state?.error, state?.rows.length]).toEqual(["rate_limited", 1]);
  await limits.get("deepseek", 0, key("a"));
  expect(asked).toBe(1);
});

test("remembers the limits on disk, never the keys", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quota-"));
  const file = join(folder, "limits.json");
  try {
    pretend("5.00");
    await createLimits({ file }).get("deepseek", 0, key("very-secret-key"));
    expect(await readFile(file, "utf-8")).not.toContain("very-secret");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await createLimits({ file }).get("deepseek", null, key("very-secret-key")))?.rows).toHaveLength(1);
    expect(asked).toBe(1);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("what an older version saved isn't used, because it doesn't say what each limit counts", async () => {
  const home = await mkdtemp(join(tmpdir(), "quota-"));
  try {
    const folder = join(home, ".cache", "opencode-gauges");
    const rows = [{ id: "one", label: "5-hour \u00b7 GPT-5.3-Codex-Spark", percent: 99, resetsAt: null, severity: "critical" }];
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "limits-v4.json"), JSON.stringify({ [CLAUDE_ID]: { state: { name: "Claude", rows, plan: null, fetchedAtMs: 1 }, blockedUntilMs: 0 } }));
    const code = `const { createLimits } = await import(${JSON.stringify(join(import.meta.dir, "limits.ts"))});
      console.log((await createLimits().get("${CLAUDE_ID}", null, async () => undefined)).rows.length);`;
    const child = Bun.spawn([process.execPath, "-e", code], { env: { ...process.env, HOME: home, USERPROFILE: home }, stdout: "pipe" });
    expect((await new Response(child.stdout).text()).trim()).toBe("0");
  } finally {
    await rm(home, { recursive: true });
  }
});

test("says which providers can have limits, also when none was ever read", async () => {
  pretend(401);
  const limits = createLimits({ file: null, fetchClaude: async () => ({ ok: false, error: "expired" }) });
  const plan = async (): Promise<Credential> => ({ type: "oauth", access: "a", refresh: "r" });
  for (const id of [CLAUDE_ID, "openai", "github-copilot", "zai-coding-plan", "nano-gpt"])
    expect(await limits.get(id, 0, plan)).toMatchObject({ rows: [], fetchedAtMs: null, error: "expired", hasLimits: true });
  for (const id of ["deepseek", "moonshotai", "poe", "openrouter"])
    expect(await limits.get(id, 0, key("a"))).toMatchObject({ rows: [], fetchedAtMs: null, error: "expired", hasLimits: false });
});

test("a key that worked and is refused now isn't taken for an account without a plan", async () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const answers: Record<string, object> = {
    "opencode-go": { usage: { rolling: { percent: 20, resetsAt: soon } } },
    mistral: { vibe_budget: { usage_percentage: 20, reset_at: soon } },
    minimax: { base_resp: { status_code: 0 }, model_remains: [{ model_name: "general", current_interval_remaining_percent: 80, end_time: soon }] },
  };
  for (const [id, answer] of Object.entries(answers)) {
    const limits = createLimits({ file: null });
    const say = (body: object, status = 200) => void (globalThis.fetch = (async () => Response.json(body, { status })) as unknown as typeof fetch);
    const now = async () => {
      const state = await limits.get(id, 0, key("a"));
      return state && [state.error, state.rows.map((row) => row.percent)];
    };
    const refuse = () => (id === "minimax" ? say({ base_resp: { status_code: 1004 } }) : say({}, 401));
    // Never read, it can just as well be an account that pays by use.
    refuse();
    expect([id, await now()]).toEqual([id, null]);
    say(answer);
    expect([id, await now()]).toEqual([id, [null, [20]]]);
    refuse();
    expect([id, await now()]).toEqual([id, ["expired", [20]]]);
    // The plan is over, or the key lost a permission: the key itself is good.
    say({}, 403);
    if (id !== "minimax") expect([id, await now()]).toEqual([id, null]);
  }
});

test("while Claude's limits can't be read, the ones in its replies take their place", async () => {
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const rows = [
    { id: "weekly_all:x", label: "Weekly \u00b7 all models", percent: 20, resetsAt: at(50), severity: "normal" as const },
    { id: "fable", label: "Weekly \u00b7 Fable", percent: 7, resetsAt: at(50), isSingleModel: true, severity: "normal" as const },
  ];
  const reply = (week: number) => ({ rateLimit: { unifiedWindows: { five_hour: { utilization: 0.6, resetsAt: 1_900_000_000 }, seven_day: { utilization: week, resetsAt: 1_900_000_000 } } } });
  let answer: FetchResult = { ok: true, rows, plan: "Max" };
  const limits = createLimits({ file: null, fetchClaude: async () => answer });
  const now = async (maxAgeMs: number | null = null) => (await limits.get(CLAUDE_ID, maxAgeMs, nobody))!;
  const percents = (state: { rows: Array<{ label: string; percent: number | null }> }) => state.rows.map(({ label, percent }) => [label, percent]);

  // What is read is better, because it has every limit.
  await limits.hear("one", reply(0.3));
  expect(percents(await now(0))).toEqual([["Weekly \u00b7 all models", 20], ["Weekly \u00b7 Fable", 7]]);

  answer = { ok: false, error: "expired" };
  expect((await now(0)).error).toBe("expired");
  await Bun.sleep(2);
  await limits.hear("one", reply(0.31));
  const heard = await now(0);
  expect(heard).toMatchObject({ error: null, plan: "Max", hasLimits: true });
  expect(percents(heard)).toEqual([["5-hour limit", 60], ["Weekly \u00b7 all models", 31], ["Weekly \u00b7 Fable", 7]]);
  // The same limit goes on with its name, also for who waits for it.
  expect(heard.rows[1]!.id).toBe("weekly_all:x");

  // Claude Code tells only what changes, so another reply in the same session means that nothing did.
  await Bun.sleep(5);
  await limits.hear("other", undefined);
  expect((await now()).fetchedAtMs).toBe(heard.fetchedAtMs);
  await limits.hear("one", undefined);
  expect((await now()).fetchedAtMs).toBeGreaterThan(heard.fetchedAtMs!);

  answer = { ok: true, rows, plan: "Max" };
  expect(percents(await now(0))).toEqual([["Weekly \u00b7 all models", 20], ["Weekly \u00b7 Fable", 7]]);
});

test("the limits heard in a reply are enough without any login, also after a restart", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quota-"));
  const options = { file: join(folder, "limits.json"), fetchClaude: async (): Promise<FetchResult> => ({ ok: false, error: "no_credentials" }) };
  try {
    const limits = createLimits(options);
    await limits.hear("one", { rateLimit: { unifiedWindows: { seven_day: { utilization: 0.97, resetsAt: 1_900_000_000 } } } });
    for (const each of [limits, createLimits(options)])
      expect(await each.get(CLAUDE_ID, 0, nobody)).toMatchObject({ error: null, rows: [{ label: "Weekly \u00b7 all models", percent: 97 }] });
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("Claude's limits come from Claude Code's login", async () => {
  const fetchClaude = async (): Promise<FetchResult> => ({ ok: false, error: "no_credentials" });
  const state = await createLimits({ file: null, fetchClaude }).get(CLAUDE_ID, 0, nobody);
  expect([state?.name, state?.error]).toEqual(["Claude", "no_credentials"]);
});
