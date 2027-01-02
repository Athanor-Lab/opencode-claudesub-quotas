import { amount, get, isObject, limit, list, number, object, secretOf, share, text, title, usedFrom, windowLabel } from "./helpers.js";
import type { Connector, Outcome } from "./types.js";

const CHATGPT_PLANS: Record<string, string> = { prolite: "Pro Lite", promax: "Pro Max", k12: "K-12" };
const COPILOT_PLANS: Record<string, string> = { individual: "Pro", individual_pro: "Pro+" };

/** Subscriptions. Checked on 2026-12-29 against the services' documentation or their own open-source clients. */
export const PLANS: Connector[] = [
  {
    ids: ["openai"],
    name: "ChatGPT",
    sources: [
      {
        // Only a ChatGPT sign-in has these limits, not an API key.
        request: (credential) => {
          if (credential.type !== "oauth") return null;
          const account = text(credential.metadata?.["accountID"]);
          return get("https://chatgpt.com/backend-api/wham/usage", credential, account ? { "chatgpt-account-id": account } : {});
        },
        read: (body) => {
          if (!isObject(body) || !("rate_limit" in body)) return null;
          const windows = (value: unknown, name?: string) =>
            ["primary_window", "secondary_window"].flatMap((key) => {
              const window = object(object(value)[key]);
              const label = windowLabel(number(window["limit_window_seconds"]) ?? 0);
              const [percent, reset] = [number(window["used_percent"]), window["reset_at"]];
              return name ? limit(`${label.replace(" limit", "")} \u00b7 ${name}`, percent, reset, { isSingleModel: true }) : limit(label, percent, reset);
            });
          const spend = object(object(body["spend_control"])["individual_limit"]);
          const plan = text(body["plan_type"]);
          return {
            plan: plan ? (CHATGPT_PLANS[plan] ?? title(plan)) : null,
            rows: [
              ...windows(body["rate_limit"]),
              ...list(body["additional_rate_limits"]).flatMap((item) => windows(item["rate_limit"], text(item["limit_name"]) ?? "extra")),
              ...limit("Spend limit", number(spend["used_percent"]), spend["reset_at"]),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["github-copilot"],
    name: "GitHub Copilot",
    sources: [
      {
        request: (credential) => {
          const token = credential.type === "oauth" ? credential.refresh : credential.key;
          const enterprise = text(credential.metadata?.["enterpriseUrl"])?.replace(/^https?:\/\/|\/+$/g, "");
          return {
            url: `https://${enterprise ? `api.${enterprise}` : "api.github.com"}/copilot_internal/user`,
            headers: { Authorization: `token ${token}`, "X-GitHub-Api-Version": "2025-04-01" },
          };
        },
        read: (body) => {
          if (!isObject(body) || !isObject(body["quota_snapshots"])) return null;
          const reset = body["quota_reset_date_utc"] ?? body["quota_reset_date"] ?? body["limited_user_reset_date"];
          const row = (label: string, value: unknown, isOtherUse = false) => {
            const quota = object(value);
            const isPlaceholder = number(quota["entitlement"]) === 0 && !number(quota["remaining"]);
            if (quota["unlimited"] === true || isPlaceholder) return [];
            // Seats billed by token can report a full allowance next to what they went over by.
            if (body["token_based_billing"] === true && (number(quota["overage_count"]) ?? 0) > 0) return [];
            return limit(label, usedFrom(number(quota["percent_remaining"])), reset, isOtherUse ? { isOtherUse } : {});
          };
          const snapshots = body["quota_snapshots"];
          const plan = text(body["copilot_plan"]);
          return {
            plan: plan ? (COPILOT_PLANS[plan] ?? title(plan)) : null,
            rows: [
              ...row("Premium requests", snapshots["premium_interactions"]),
              ...row("Chat", snapshots["chat"]),
              // What an editor writes ahead of the cursor.
              ...row("Completions", snapshots["completions"], true),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["xai"],
    name: "SuperGrok",
    sources: [
      {
        request: (credential) =>
          credential.type === "oauth"
            ? get("https://cli-chat-proxy.grok.com/v1/billing?format=credits", credential, { "x-xai-token-auth": "xai-grok-cli" })
            : null,
        read: (body) => {
          if (!isObject(body) || !isObject(body["config"])) return null;
          const config = body["config"];
          const period = object(config["currentPeriod"]);
          const [start, end] = [Date.parse(String(period["start"])), Date.parse(String(period["end"]))];
          const spent = share(number(object(config["onDemandUsed"])["val"]), number(object(config["onDemandCap"])["val"]));
          // Zeros are left out of the answer, so a missing value is 0 only during the period it talks about.
          const isNow = start <= Date.now() && Date.now() < end;
          const used = number(config["creditUsagePercent"]) ?? spent ?? (isNow ? 0 : null);
          return {
            plan: title(body["subscriptionTier"])?.replace(/^Supergrok/, "SuperGrok") ?? null,
            rows: limit(Number.isFinite(end - start) ? windowLabel((end - start) / 1000) : "Credits used", used, period["end"] ?? config["billingPeriodEnd"]),
          };
        },
      },
    ],
  },
  {
    ids: ["zai-coding-plan", "zhipuai-coding-plan"],
    name: "GLM Coding Plan",
    sources: [
      {
        request: (credential, id) => ({
          url: `https://${id === "zai-coding-plan" ? "api.z.ai" : "open.bigmodel.cn"}/api/monitor/usage/quota/limit`,
          // The key goes without "Bearer", as their own plugin does.
          headers: { Authorization: secretOf(credential), "Accept-Language": "en-US,en" },
        }),
        read: (body) => {
          if (!isObject(body)) return null;
          // Errors come with HTTP 200.
          if (body["success"] === false) return body["code"] === 401 ? "refused" : { rows: [] };
          const data = object(body["data"]);
          if (!Array.isArray(data["limits"])) return null;
          const labels: Record<string, string> = { 1: "Daily limit", 6: "Weekly limit" };
          return {
            plan: title(data["level"]),
            rows: list(data["limits"]).flatMap((item) => {
              const unit = number(item["unit"]);
              // Web searches and the like, by their own servers.
              if (item["type"] === "TIME_LIMIT") return limit("Tools, monthly", number(item["percentage"]), item["nextResetTime"], { isOtherUse: true });
              const label = unit === 3 ? `${number(item["number"]) ?? 5}-hour limit` : (labels[String(unit)] ?? "Limit");
              return limit(label, number(item["percentage"]), item["nextResetTime"]);
            }),
          };
        },
      },
    ],
  },
  {
    ids: ["kimi-code-plan-global", "kimi-code-plan-cn"],
    name: "Kimi Code",
    sources: [
      {
        request: (credential, id) => get(`https://api.kimi.${id === "kimi-code-plan-cn" ? "com" : "ai"}/coding/v1/usages`, credential),
        read: (body) => {
          const data = object(isObject(body) && isObject(body["data"]) ? body["data"] : body);
          const usages = object(data["usages"]);
          const rows = (
            [
              ["limit_5h", "5-hour limit"],
              ["limit_7d", "Weekly limit"],
              ["limit_month_total", "Monthly limit"],
            ] as const
          ).flatMap(([key, label]) => {
            const window = object(usages[key]);
            return limit(label, share(number(window["used_ratio"]), 1), window["reset_time"]);
          });
          if (rows.length > 0) return { rows };
          // The older shape counts requests.
          if (!Array.isArray(data["limits"])) return null;
          const seconds: Record<string, number> = { TIME_UNIT_MINUTE: 60, TIME_UNIT_HOUR: 3600, TIME_UNIT_DAY: 86_400 };
          return {
            rows: list(data["limits"]).flatMap((item) => {
              const [window, detail] = [object(item["window"]), object(item["detail"])];
              const total = number(detail["limit"]);
              const left = number(detail["remaining"]);
              const length = (number(window["duration"]) ?? 0) * (seconds[String(window["timeUnit"])] ?? 60);
              return limit(windowLabel(length), share(total === null || left === null ? null : total - left, total), detail["resetTime"] ?? detail["reset_time"]);
            }),
          };
        },
      },
    ],
  },
  {
    ids: ["minimax-coding-plan", "minimax-cn-coding-plan", "minimax", "minimax-cn"],
    name: "MiniMax",
    sources: [
      {
        request: (credential, id) => get(`https://api.${id.includes("-cn") ? "minimaxi.com" : "minimax.io"}/v1/token_plan/remains`, credential),
        read: (body) => {
          if (!isObject(body)) return null;
          // Errors come with HTTP 200. Keys that aren't of a plan are refused too.
          const status = number(object(body["base_resp"])["status_code"]);
          if (status !== 0) return status === 1004 ? "refused" : { rows: [] };
          const models = list(body["model_remains"]);
          const main = models.find((item) => item["model_name"] === "general") ?? models.find((item) => /^minimax-m/i.test(String(item["model_name"])));
          if (!main) return { rows: [] };
          const row = (label: string, window: string, end: string) =>
            main[`current_${window}_status`] === 3 ? [] : limit(label, usedFrom(number(main[`current_${window}_remaining_percent`])), main[end]);
          return { rows: [...row("5-hour limit", "interval", "end_time"), ...row("Weekly limit", "weekly", "weekly_end_time")] };
        },
        mayRefuse: true,
      },
    ],
  },
  {
    ids: ["mistral"],
    name: "Mistral",
    sources: [
      {
        request: (credential) => get("https://api.mistral.ai/v1/billing/budget", credential),
        read: (body) => {
          if (!isObject(body)) return null;
          const labels: Record<string, string> = { "5h": "5-hour limit", week: "Weekly limit", month: "Monthly limit" };
          const [vibe, api] = [object(body["vibe_budget"]), object(body["api_budget"])];
          const windows = list(vibe["windows"]).flatMap((item) =>
            limit(labels[String(item["name"])] ?? title(item["name"]) ?? "Limit", number(item["usage_percentage"]), item["resets_at"]),
          );
          const order = Object.values(labels);
          windows.sort((left, right) => order.indexOf(left.label) - order.indexOf(right.label));
          const monthly = windows.length > 0 ? windows : limit("Monthly limit", number(vibe["usage_percentage"]), vibe["reset_at"]);
          return {
            rows: [
              ...(vibe["included"] === false ? [] : monthly),
              ...(api["included"] === false ? [] : limit("API budget", number(api["usage_percentage"]), api["reset_at"])),
            ],
          };
        },
        // Keys need a permission for this.
        mayRefuse: true,
      },
    ],
  },
  {
    ids: ["synthetic"],
    name: "Synthetic",
    sources: [
      {
        request: (credential) => get("https://api.synthetic.new/v2/quotas", credential),
        read: (body) => {
          const data = object(isObject(body) && isObject(body["data"]) ? body["data"] : body);
          const [rolling, weekly, requests] = [object(data["rollingFiveHourLimit"]), object(data["planWeeklyLimit"] ?? data["weeklyTokenLimit"]), object(data["subscription"])];
          const rows = [
            ...limit("5-hour limit", usedFrom(number(rolling["percentRemaining"])), rolling["resetsAt"] ?? rolling["renewsAt"] ?? rolling["nextTickAt"]),
            ...limit("Weekly limit", usedFrom(number(weekly["percentRemaining"])), weekly["nextRegenAt"]),
          ];
          if (rows.length > 0) return { rows };
          if (!isObject(data["subscription"])) return null;
          return { rows: limit("Requests", share(number(requests["requests"]), number(requests["limit"])), requests["renewsAt"]) };
        },
      },
    ],
  },
  {
    ids: ["chutes"],
    name: "Chutes",
    sources: [
      {
        request: (credential) => get("https://api.chutes.ai/users/me/subscription_usage", credential),
        read: (body) => {
          if (!isObject(body)) return null;
          const row = (label: string, value: unknown) => {
            const window = object(value);
            return limit(label, share(number(window["usage"]), number(window["cap"])), window["reset_at"]);
          };
          return { rows: body["subscription"] === false ? [] : [...row("4-hour limit", body["four_hour"]), ...row("Monthly limit", body["monthly"])] };
        },
        mayRefuse: true,
      },
      {
        request: (credential) => get("https://api.chutes.ai/users/me", credential),
        read: (body) => (isObject(body) ? { rows: amount("Credits left", number(body["balance"]), "USD") } : null),
        isFallback: true,
      },
    ],
  },
  {
    ids: ["nano-gpt"],
    name: "NanoGPT",
    sources: [
      {
        request: (credential) => get("https://nano-gpt.com/api/subscription/v1/usage", credential),
        read: (body) => {
          if (!isObject(body)) return null;
          if (body["active"] !== true) return { rows: [] };
          const row = (label: string, value: unknown, isOtherUse = false) => {
            const window = object(value);
            return limit(label, share(number(window["percentUsed"]), 1), window["resetAt"], isOtherUse ? { isOtherUse } : {});
          };
          const images = row("Daily images", body["dailyImages"], true);
          return { rows: [...row("Daily tokens", body["dailyInputTokens"]), ...row("Weekly tokens", body["weeklyInputTokens"]), ...images] };
        },
        mayRefuse: true,
      },
      {
        request: (credential) => ({ url: "https://nano-gpt.com/api/check-balance", method: "POST", headers: { "x-api-key": secretOf(credential) } }),
        read: (body) => (isObject(body) ? { rows: amount("Credits left", number(body["usd_balance"]), "USD") } : null),
        isFallback: true,
      },
    ],
  },
  {
    ids: ["ollama-cloud"],
    name: "Ollama Cloud",
    sources: [
      {
        request: (credential) => get("https://ollama.com/api/balance", credential),
        read: (body) => {
          if (!isObject(body) || !isObject(body["included"])) return null;
          const included = body["included"];
          const [total, left] = [number(included["allowance_usd"]), number(included["balance_usd"])];
          const older = (label: string, value: unknown) => {
            const window = object(value);
            return limit(label, usedFrom(number(window["remaining_percent"])), window["resets_at"]);
          };
          const purchased = number(object(body["purchased"])["balance_usd"]);
          return {
            rows: [
              ...older("Session limit", included["session"]),
              ...older("Weekly limit", included["weekly"]),
              ...limit("Included credits", share(total === null || left === null ? null : total - left, total), object(included["period"])["until"]),
              ...(purchased ? amount("Bought credits", purchased, "USD") : []),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["opencode-go"],
    name: "OpenCode Go",
    sources: [
      {
        request: (credential) => {
          const workspace = credential.type === "oauth" ? text(credential.metadata?.["orgID"]) : null;
          return get("https://opencode.ai/zen/go/v1/usage", credential, workspace ? { "x-opencode-org-id": workspace } : {});
        },
        read: (body) => {
          if (!isObject(body) || !isObject(body["usage"])) return null;
          const usage = body["usage"];
          const row = (label: string, value: unknown) => limit(label, number(object(value)["percent"]), object(value)["resetsAt"]);
          return { rows: [...row("5-hour limit", usage["rolling"]), ...row("Weekly limit", usage["weekly"]), ...row("Monthly limit", usage["monthly"])] };
        },
        mayRefuse: true,
      },
    ],
  },
  {
    ids: ["cline-pass"],
    name: "ClinePass",
    sources: [
      {
        request: (credential) => get("https://api.cline.bot/api/v1/users/me/plan/usage-limits", credential),
        read: (body) => {
          const limits = object(object(body)["data"])["limits"];
          if (object(body)["success"] !== true || !Array.isArray(limits)) return null;
          const labels: Record<string, string> = { five_hour: "5-hour limit", weekly: "Weekly limit", monthly: "Monthly limit" };
          return { rows: list(limits).flatMap((item) => limit(labels[String(item["type"])] ?? title(item["type"]) ?? "Limit", number(item["percentUsed"]), item["resetsAt"])) };
        },
      },
    ],
  },
  {
    ids: ["llmgateway"],
    name: "LLM Gateway",
    sources: [
      {
        request: (credential) => get("https://api.llmgateway.io/v1/key", credential),
        read: (body): Outcome => {
          if (!isObject(body) || !isObject(body["data"])) return null;
          const data = body["data"];
          if (!text(data["devPlan"]) || data["devPlan"] === "none") return { rows: [] };
          return {
            plan: title(data["devPlan"]),
            rows: [
              ...limit("Plan credits", share(number(data["devPlanCreditsUsed"]), number(data["devPlanCreditsLimit"]))),
              ...limit("Premium, weekly", share(number(data["devPlanPremiumCreditsUsed"]), number(data["devPlanPremiumWeeklyLimit"])), data["devPlanPremiumWeekResetsAt"]),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["neuralwatt"],
    name: "Neuralwatt",
    sources: [
      {
        request: (credential) => get("https://api.neuralwatt.com/v1/quota", credential),
        read: (body) => {
          if (!isObject(body)) return null;
          const plan = object(body["subscription"]);
          return {
            plan: title(plan["plan"]),
            rows: [
              ...limit("Energy", share(number(plan["kwh_used"]), number(plan["kwh_included"])), plan["current_period_end"]),
              ...amount("Credits left", number(object(body["balance"])["credits_remaining_usd"]), "USD"),
            ],
          };
        },
      },
    ],
  },
];
