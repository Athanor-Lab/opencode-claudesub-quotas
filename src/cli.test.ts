import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { parseOptions, watchLimits } from "./cli.js";
import { createLimits } from "./limits.js";
import type { FetchResult } from "./types.js";

/** Watches for some rounds and counts the requests. */
async function countRequests(rounds: number, answer: FetchResult): Promise<number> {
  let requests = 0;
  const fetchClaude = async () => {
    requests++;
    await Bun.sleep(5);
    return answer;
  };
  let seen = 0;
  for await (const _state of watchLimits(createLimits({ file: null, fetchClaude }), 20)) {
    if (++seen === rounds) break;
  }
  return requests;
}

test("--watch asks once in every round", async () => {
  const row = { id: "week", label: "Weekly", percent: 1, resetsAt: null, severity: "normal" } as const;
  expect(await countRequests(4, { ok: true, rows: [row], plan: null })).toBe(4);
});

test("--watch waits as long as the service says", async () => {
  expect(await countRequests(4, { ok: false, error: "rate_limited", retryAfterMs: 60_000 })).toBe(1);
});

describe("options", () => {
  const DEFAULTS = { watch: false, desktop: false, help: false, intervalMs: 90_000 };

  test("reads them in any order", () => {
    expect(parseOptions([])).toEqual(DEFAULTS);
    expect(parseOptions(["--interval", "30000", "--watch"])).toEqual({ ...DEFAULTS, watch: true, intervalMs: 30_000 });
    expect(parseOptions(["--desktop", "--help"])).toEqual({ ...DEFAULTS, desktop: true, help: true });
  });

  test("--interval takes any positive number", () => {
    const intervalOf = (value: string) => parseOptions(["--watch", "--interval", value]);
    expect(intervalOf("1")).toMatchObject({ intervalMs: 1 });
    expect(intervalOf("2500.5")).toMatchObject({ intervalMs: 2500.5 });
  });

  test.each(["soon", "-5000", "", "Infinity", "5s", "0"])("--interval refuses %p", (value) => {
    expect(parseOptions(["--interval", value])).toBe(
      `--interval needs a positive number of milliseconds, not "${value}"`,
    );
  });

  test("tells what is missing or unknown", () => {
    const missing = "--interval needs a positive number of milliseconds";
    expect(parseOptions(["--interval"])).toBe(missing);
    expect(parseOptions(["--interval", "--watch"])).toBe(missing);
    expect(parseOptions(["--wacth"])).toBe("Unknown option: --wacth");
    expect(parseOptions(["watch"])).toBe("Unknown option: watch");
  });

  test("a wrong option ends with code 2, and --help with 0", async () => {
    const run = async (...args: string[]) => {
      const cli = Bun.spawn(["bun", join(import.meta.dir, "cli.ts"), ...args], { stdout: "pipe", stderr: "pipe" });
      const texts = [cli.stdout, cli.stderr].map((stream) => new Response(stream).text());
      const [stdout, stderr] = await Promise.all(texts);
      const code = await cli.exited;
      return { stdout, stderr, code };
    };
    const wrong = await run("--watch", "--interval", "soon");
    expect(wrong).toMatchObject({ code: 2, stdout: "" });
    expect(wrong.stderr).toStartWith('--interval needs a positive number of milliseconds, not "soon"\n');
    const help = await run("--help");
    expect(help).toMatchObject({ code: 0, stderr: "" });
    for (const option of ["--watch", "--interval", "--desktop", "--help"]) expect(help.stdout).toContain(option);
  });
});
