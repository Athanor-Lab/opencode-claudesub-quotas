import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchUsage } from "./api.js";

const NAMES = ["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "OPENCODE_CLAUDE_PATH"] as const;
const realFetch = globalThis.fetch;
const real = NAMES.map((name) => process.env[name]);
let folder = "";
/** The tokens sent to Anthropic. */
let sent: Array<string | null> = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "gauges-login-"));
  sent = [];
  delete process.env["CLAUDE_CODE_OAUTH_TOKEN"];
  process.env["CLAUDE_CONFIG_DIR"] = folder;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get("authorization");
    sent.push(token);
    if (token !== "Bearer new") return new Response("{}", { status: 401 });
    return Response.json({ seven_day: { utilization: 23, resets_at: "2027-01-05T11:00:00Z" } });
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  globalThis.fetch = realFetch;
  NAMES.forEach((name, index) => {
    if (real[index] === undefined) delete process.env[name];
    else process.env[name] = real[index];
  });
  await rm(folder, { recursive: true });
});

const login = (accessToken: string, expiresAt: number) =>
  JSON.stringify({ claudeAiOauth: { accessToken, expiresAt, subscriptionType: "max" } });
const save = (text: string) => writeFile(join(folder, ".credentials.json"), text);

/** A Claude Code that writes down how it was run, and then does what the script says. */
async function pretendClaude(script = ""): Promise<() => Promise<string>> {
  const path = join(folder, "claude");
  await writeFile(path, `#!/bin/sh\necho "$@" >> "${folder}/runs"\n${script}\n`);
  await chmod(path, 0o755);
  process.env["OPENCODE_CLAUDE_PATH"] = path;
  return () => readFile(join(folder, "runs"), "utf-8").catch(() => "");
}

test("an expired login is renewed by Claude Code, without the user", async () => {
  await save(login("old", Date.now() - 1000));
  await writeFile(join(folder, "renewed"), login("new", Date.now() + 3_600_000));
  const runs = await pretendClaude(`cp "${folder}/renewed" "${folder}/.credentials.json"`);
  expect(await fetchUsage()).toMatchObject({ ok: true, rows: [{ percent: 23 }] });
  expect(await runs()).toBe("auth status\n");
  expect(sent).toEqual(["Bearer new"]);
});

test("a valid login is left alone", async () => {
  await save(login("new", Date.now() + 3_600_000));
  const runs = await pretendClaude();
  expect(await fetchUsage()).toMatchObject({ ok: true });
  expect(await runs()).toBe("");
});

test("a login that is refused before its time is renewed too, or read again when another Claude Code did it", async () => {
  await save(login("old", Date.now() + 3_600_000));
  await writeFile(join(folder, "renewed"), login("new", Date.now() + 3_600_000));
  await pretendClaude(`cp "${folder}/renewed" "${folder}/.credentials.json"`);
  expect(await fetchUsage()).toMatchObject({ ok: true, rows: [{ percent: 23 }] });
  expect(sent).toEqual(["Bearer old", "Bearer new"]);
});

test("a refused login that stays the same is tried once", async () => {
  await save(login("old", Date.now() + 3_600_000));
  const runs = await pretendClaude();
  expect(await fetchUsage()).toEqual({ ok: false, error: "expired" });
  // A token given by hand isn't Claude Code's to renew.
  process.env["CLAUDE_CODE_OAUTH_TOKEN"] = "given";
  expect(await fetchUsage()).toEqual({ ok: false, error: "expired" });
  expect(sent).toEqual(["Bearer old", "Bearer given"]);
  expect(await runs()).toBe("auth status\n");
});

test("a login that can't be renewed asks for a new one", async () => {
  await save(login("old", Date.now() - 1000));
  await pretendClaude("exit 1");
  expect(await fetchUsage()).toEqual({ ok: false, error: "expired" });
  process.env["OPENCODE_CLAUDE_PATH"] = join(folder, "missing");
  expect(await fetchUsage()).toEqual({ ok: false, error: "expired" });
});

test("without a network, an expired login isn't blamed", async () => {
  await save(login("old", Date.now() - 1000));
  await pretendClaude("exit 1");
  globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  expect(await fetchUsage()).toEqual({ ok: false, error: "network" });
});

test("without any login there is nothing to renew", async () => {
  const runs = await pretendClaude();
  expect(await fetchUsage()).toEqual({ ok: false, error: "no_credentials" });
  expect(await runs()).toBe("");
  expect(sent).toEqual([]);
});
