import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { planName } from "./plan.js";

const KEYCHAIN_SERVICE = "Claude Code-credentials";
const KEYCHAIN_TIMEOUT_MS = 5_000;

const run = promisify(execFile);

export type TokenResult =
  | { ok: true; token: string; plan: string | null }
  | { ok: false; error: "no_credentials" | "expired" };

/**
 * Finds the OAuth access token that Claude Code saved. First match wins:
 *
 * 1. CLAUDE_CODE_OAUTH_TOKEN
 * 2. The macOS Keychain, for the default config folder
 * 3. .credentials.json in the Claude config folder
 *
 * The token is only read. Claude Code refreshes it the next time it runs.
 */
export async function resolveToken(): Promise<TokenResult> {
  const envToken = process.env["CLAUDE_CODE_OAUTH_TOKEN"];
  if (envToken) return { ok: true, token: envToken, plan: null };

  const customDir = process.env["CLAUDE_CONFIG_DIR"];
  const fromKeychain =
    process.platform === "darwin" && !customDir ? parse(await readKeychain()) : null;
  if (fromKeychain?.ok) return fromKeychain;

  const file = join(customDir || join(homedir(), ".claude"), ".credentials.json");
  const fromFile = parse(await readFile(file, "utf-8").catch(() => null));
  return fromFile ?? fromKeychain ?? { ok: false, error: "no_credentials" };
}

async function readKeychain(): Promise<string | null> {
  try {
    const { stdout } = await run(
      "/usr/bin/security",
      ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
      { timeout: KEYCHAIN_TIMEOUT_MS },
    );
    return stdout.trim();
  } catch {
    return null;
  }
}

function parse(raw: string | null): TokenResult | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    const { accessToken, expiresAt, subscriptionType, rateLimitTier } = saved?.claudeAiOauth ?? saved ?? {};
    if (typeof accessToken !== "string" || accessToken.length === 0) return null;
    if (typeof expiresAt === "number" && expiresAt <= Date.now()) {
      return { ok: false, error: "expired" };
    }
    return { ok: true, token: accessToken, plan: planName(subscriptionType, rateLimitTier) };
  } catch {
    return null;
  }
}
