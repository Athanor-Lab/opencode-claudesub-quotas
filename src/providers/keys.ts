import { amount, get, isObject, limit, list, number, object, share, text, title, type Json } from "./helpers.js";
import type { QuotaRow } from "../types.js";
import type { Connector, Credential } from "./types.js";

/** A service with one address that answers with its balance. No rows means that the answer wasn't the expected one. */
function simple(id: string | readonly string[], name: string, url: string, rows: (body: Json) => QuotaRow[], mayRefuse = false): Connector {
  return {
    ids: typeof id === "string" ? [id] : id,
    name,
    sources: [
      {
        request: (credential) => get(url, credential),
        read: (body) => {
          const found = isObject(body) ? rows(body) : [];
          return found.length > 0 ? { rows: found } : null;
        },
        mayRefuse,
      },
    ],
  };
}

const left = (value: unknown, unit = "USD", scale = 1): QuotaRow[] => {
  const balance = number(value);
  return amount("Credits left", balance === null ? null : balance / scale, unit);
};

const cloudflareAccount = (credential: Credential) => text(credential.metadata?.["accountId"]) ?? process.env["CLOUDFLARE_ACCOUNT_ID"];

/** Services paid by use, where the key used for the models can also read the balance. Checked on 2026-12-29. */
export const KEYS: Connector[] = [
  {
    ids: ["openrouter"],
    name: "OpenRouter",
    sources: [
      {
        // Only some keys can read the account's credits.
        request: (credential) => get("https://openrouter.ai/api/v1/credits", credential),
        read: (body) => {
          const data = object(object(body)["data"]);
          const [total, used] = [number(data["total_credits"]), number(data["total_usage"])];
          return total === null || used === null ? null : { rows: amount("Credits left", total - used, "USD") };
        },
        mayRefuse: true,
      },
      {
        request: (credential) => get("https://openrouter.ai/api/v1/key", credential),
        read: (body) => {
          if (!isObject(body) || !isObject(body["data"])) return null;
          const data = body["data"];
          const budget = object(data["effective_budget"]);
          const [total, left] = [number(data["limit"]), number(data["limit_remaining"])];
          const ofBudget = share(number(budget["spend_usd"]), number(budget["limit_usd"]));
          const ofKey = share(total === null || left === null ? null : total - left, total);
          const interval = title(budget["reset_interval"] ?? data["limit_reset"]);
          return {
            rows: [
              ...limit(interval ? `Key limit, ${interval.toLowerCase()}` : "Key limit", ofBudget ?? ofKey, budget["resets_at"]),
              ...amount("Spent this month", number(data["usage_monthly"]), "USD", false),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["vercel"],
    name: "Vercel AI Gateway",
    sources: [
      {
        request: (credential) => get("https://ai-gateway.vercel.sh/v1/credits", credential),
        read: (body) => {
          if (!isObject(body)) return null;
          const window = object(object(body["token_pass"])["window"]);
          return {
            rows: [
              ...limit("Token Pass", share(number(window["used"]), number(window["limit"])), window["resets_at"]),
              ...amount("Credits left", number(body["balance"]), "USD"),
              ...amount("Spent so far", number(body["total_used"]), "USD", false),
            ],
          };
        },
      },
    ],
  },
  {
    ids: ["deepseek"],
    name: "DeepSeek",
    sources: [
      {
        request: (credential) => get("https://api.deepseek.com/user/balance", credential),
        read: (body) => {
          if (!isObject(body) || !Array.isArray(body["balance_infos"])) return null;
          const balances = list(body["balance_infos"]);
          return {
            rows: balances.flatMap((item) => {
              const currency = text(item["currency"]) ?? "CNY";
              return amount(balances.length > 1 ? `Credits left, ${currency}` : "Credits left", number(item["total_balance"]), currency);
            }),
          };
        },
      },
    ],
  },
  {
    ids: ["moonshotai", "moonshotai-cn"],
    name: "Moonshot AI",
    sources: [
      {
        request: (credential, id) => get(`https://api.moonshot.${id === "moonshotai-cn" ? "cn" : "ai"}/v1/users/me/balance`, credential),
        read: (body, id) => {
          if (!isObject(body) || !isObject(body["data"])) return null;
          return { rows: amount("Credits left", number(body["data"]["available_balance"]), id === "moonshotai-cn" ? "CNY" : "USD") };
        },
      },
    ],
  },
  {
    ids: ["siliconflow-cn"],
    name: "SiliconFlow",
    sources: [
      {
        request: (credential) => get("https://api.siliconflow.cn/v1/user/info", credential),
        read: (body) => (isObject(body) && isObject(body["data"]) ? { rows: amount("Credits left", number(body["data"]["totalBalance"]), "CNY") } : null),
      },
    ],
  },
  {
    ids: ["novita-ai"],
    name: "Novita AI",
    sources: [
      {
        request: (credential) => get("https://api.novita.ai/openapi/v1/billing/balance/detail", credential),
        read: (body) => {
          const balance = number(object(body)["availableBalance"]);
          // In units of 0.0001 dollars.
          return balance === null ? null : { rows: amount("Credits left", balance / 10_000, "USD") };
        },
      },
    ],
  },
  {
    ids: ["venice"],
    name: "Venice AI",
    sources: [
      {
        request: (credential) => get("https://api.venice.ai/api/v1/api_keys/rate_limits", credential),
        read: (body) => {
          const data = object(object(body)["data"]);
          if (!isObject(data["balances"])) return null;
          const balances = data["balances"];
          const diem = number(balances["DIEM"]);
          return {
            plan: title(object(data["apiTier"])["id"]),
            rows: [...amount("Credits left", number(balances["USD"]), "USD"), ...(diem ? amount("DIEM left", diem, "DIEM") : [])],
          };
        },
      },
    ],
  },
  {
    ids: ["poe"],
    name: "Poe",
    sources: [
      {
        request: (credential) => get("https://api.poe.com/usage/current_balance", credential),
        read: (body) => {
          const points = number(object(body)["current_point_balance"]);
          return points === null ? null : { rows: amount("Points left", points, "points") };
        },
      },
    ],
  },
  {
    ids: ["cloudflare-ai-gateway"],
    name: "Cloudflare",
    sources: [
      {
        request: (credential) => {
          const account = cloudflareAccount(credential);
          if (!account) return null;
          return get(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai-gateway/billing/credit-balance`, credential);
        },
        read: (body) => {
          const cents = number(object(object(body)["result"])["balance"]);
          return cents === null ? null : { rows: left(cents, "USD", 100) };
        },
        // Tokens need a permission for this.
        mayRefuse: true,
      },
    ],
  },
  {
    ids: ["stepfun-ai", "stepfun"],
    name: "StepFun",
    sources: [
      {
        request: (credential, id) => get(`https://api.stepfun.${id === "stepfun" ? "com" : "ai"}/v1/accounts`, credential),
        // Its documentation doesn't say in which currency.
        read: (body) => (number(object(body)["balance"]) === null ? null : { rows: left(object(body)["balance"], "credits") }),
      },
    ],
  },
  simple("huggingface", "Hugging Face", "https://huggingface.co/api/settings/billing/credits", (body) => left(body["balanceUsd"]), true),
  simple("helicone", "Helicone", "https://api.helicone.ai/v1/credits/balance", (body) => left(object(body["data"])["balance"])),
  simple("edenai", "Eden AI", "https://api.edenai.run/v3/credits", (body) => left(body["available"] ?? body["credits"]), true),
  simple("aimlapi", "AI/ML API", "https://api.aimlapi.com/v2/billing", (body) => left(body["current_balance"], currencyOf(body))),
  simple("kilo", "Kilo Gateway", "https://api.kilo.ai/api/profile/balance", (body) => left(body["balance"])),
  simple("ofox", "Ofox", "https://api.ofox.ai/v1/user/balance", (body) => left(body["balance"], currencyOf(body))),
  simple("aiand", "ai&", "https://api.aiand.com/v1/billing/balance", (body) => left(body["balance"], currencyOf(body))),
  simple("abliteration-ai", "abliteration.ai", "https://api.abliteration.ai/v1/credits", (body) => {
    const [total, used] = [number(object(body["data"])["total_credits"]), number(object(body["data"])["total_usage"])];
    return total === null || used === null ? [] : left(total - used);
  }),
  simple("abliteratedllm", "AbliteratedLLM", "https://api.abliteratedllm.dev/v1/balance", (body) => [
    ...left(body["available_usd"]),
    ...limit("Key limit, daily", share(number(body["key_daily_spent_usd"]), number(body["key_daily_cap_usd"]))),
  ]),
  simple("hopper", "Hopper", "https://api.withhopper.com/v1/balance", (body) => left(body["credits_remaining_usd"])),
  // In millionths of a rupiah.
  simple("kenari", "Kenari", "https://kenari.id/v1/account/balance", (body) => left(body["available_micro_idr"], "IDR", 1_000_000), true),
  simple("kunavo", "Kunavo", "https://api.kunavo.com/v1/balance", (body) => {
    const key = object(object(body["api_key"])["monthly_limit"]);
    return [...left(body["available_usd"]), ...limit("Key limit, monthly", share(number(key["spent_usd"]), number(key["limit_usd"])), key["resets_at"])];
  }),
  simple("pareto", "Pareto Inference", "https://api.paretoinference.com/v1/balance", (body) => [
    ...left(body["balance"], currencyOf(body)),
    ...amount("Spent this month", number(body["spend_month"]), currencyOf(body), false),
  ]),
  simple("primalabs", "PrimaLabs", "https://api.primalabs.ai/v1/credits", (body) => [
    ...left(body["balance_usd"]),
    ...limit("Spending limit", share(number(body["spent_usd"]), number(body["cap_usd"]))),
    ...(number(body["cap_usd"]) === null ? amount("Spent", number(body["spent_usd"]), "USD", false) : []),
  ]),
];

function currencyOf(body: Json): string {
  return text(body["currency"])?.toUpperCase() ?? "USD";
}
