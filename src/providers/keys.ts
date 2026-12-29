import { amount, get, isObject, limit, list, number, object, share, text, title } from "./helpers.js";
import type { Connector } from "./types.js";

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
];
