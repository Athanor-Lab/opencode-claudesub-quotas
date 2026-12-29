import { afterEach, describe, expect, test } from "bun:test";
import pkg from "../package.json" with { type: "json" };
import { fetchUsage } from "./api.js";
import { errorText } from "./format.js";
import { connectorOf, fetchLimits } from "./providers/fetch.js";

const realFetch = globalThis.fetch;
const realToken = process.env["CLAUDE_CODE_OAUTH_TOKEN"];
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env["CLAUDE_CODE_OAUTH_TOKEN"];
  else process.env["CLAUDE_CODE_OAUTH_TOKEN"] = realToken;
});

/** Sends every request to a server of our own, or to a port where nobody answers. */
async function answerWith(answer: (() => Response) | null, run: () => Promise<unknown>) {
  const userAgents: Array<string | null> = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      userAgents.push(request.headers.get("user-agent"));
      return answer!();
    },
  });
  const url = answer ? server.url.href : "http://127.0.0.1:1/";
  globalThis.fetch = ((_url: string, init: RequestInit) => realFetch(url, init)) as unknown as typeof fetch;
  try {
    return { result: await run(), userAgents };
  } finally {
    await server.stop(true);
  }
}

const status = (code: number, headers = {}) => () => new Response("{}", { status: code, headers });

const services = {
  Claude: () => {
    process.env["CLAUDE_CODE_OAUTH_TOKEN"] = "pretended";
    return fetchUsage();
  },
  DeepSeek: () => fetchLimits(connectorOf("deepseek")!, "deepseek", { type: "key", key: "pretended" }),
};

for (const [name, ask] of Object.entries(services)) {
  describe(name, () => {
    test("tells a service that fails from one that doesn't answer", async () => {
      expect((await answerWith(status(500), ask)).result).toEqual({ ok: false, error: "http_500" });
      expect((await answerWith(status(404), ask)).result).toEqual({ ok: false, error: "http_404" });
      expect((await answerWith(null, ask)).result).toEqual({ ok: false, error: "network" });
    });

    test("doesn't follow a redirect, which could take the key elsewhere", async () => {
      let visits = 0;
      const elsewhere = Bun.serve({ port: 0, fetch: () => (visits++, Response.json({})) });
      const { result } = await answerWith(status(302, { location: elsewhere.url.href }), ask);
      await elsewhere.stop(true);
      expect(visits).toBe(0);
      expect(result).toEqual({ ok: false, error: "format" });
    });

    test("knows a refused login, and how long to wait", async () => {
      expect((await answerWith(status(401), ask)).result).toEqual({ ok: false, error: "expired" });
      const limited = { ok: false, error: "rate_limited" };
      expect((await answerWith(status(429, { "retry-after": "7" }), ask)).result).toEqual({ ...limited, retryAfterMs: 7_000 });
      expect((await answerWith(status(429), ask)).result).toEqual({ ...limited, retryAfterMs: 300_000 });
    });

    test("sends the version of the package", async () => {
      expect((await answerWith(status(500), ask)).userAgents).toEqual([`${pkg.name}/${pkg.version}`]);
    });
  });
}

test("the message has the code of the answer", () => {
  expect(errorText({ name: "Claude", error: "http_503" })).toBe("HTTP 503 from Anthropic");
  expect(errorText({ name: "Vercel AI Gateway", error: "http_500" })).toBe("HTTP 500 from Vercel AI Gateway");
  expect(errorText({ name: "Claude", error: "network" })).toBe("Can't reach Anthropic");
});
