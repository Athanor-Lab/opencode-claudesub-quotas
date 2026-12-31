import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { planName } from "./plan.js";

const KEYCHAIN_SERVICE = "Claude Code-credentials";
const KEYCHAIN_TIMEOUT_MS = 5_000;
const RENEW_TIMEOUT_MS = 30_000;

const run = promisify(execFile);

export interface Login {
  token: string;
  plan: string | null;
  isExpired: boolean;
}

/**
 * Finds the OAuth access token that Claude Code saved. First match wins:
 *
 * 1. CLAUDE_CODE_OAUTH_TOKEN
 * 2. The macOS Keychain
 * 3. .credentials.json in the Claude config folder
 *
 * An expired one is only returned when there is nothing better. The token is only read:
 * renewing it is up to Claude Code, see `renewLogin`.
 */
export async function findLogin(): Promise<Login | null> {
  const envToken = process.env["CLAUDE_CODE_OAUTH_TOKEN"];
  if (envToken) return { token: envToken, plan: null, isExpired: false };

  const customDir = process.env["CLAUDE_CONFIG_DIR"];
  const fromKeychain = process.platform === "darwin" ? parse(await readKeychain(serviceOf(customDir))) : null;
  if (fromKeychain && !fromKeychain.isExpired) return fromKeychain;

  const file = join(customDir || join(homedir(), ".claude"), ".credentials.json");
  return parse(await readFile(file, "utf-8").catch(() => null)) ?? fromKeychain;
}

/**
 * Has Claude Code renew its own expired login, as it does before every request. This command
 * asks no model anything, so it takes a moment and costs nothing. Never throws: whether it
 * worked is in the login that is saved afterwards.
 */
export async function renewLogin(): Promise<void> {
  const claude = process.env["OPENCODE_CLAUDE_PATH"] || "claude";
  // On Windows npm installs a .cmd, which only a shell can run.
  const isShell = process.platform === "win32";
  try {
    await run(isShell ? `"${claude}"` : claude, ["auth", "status"], {
      timeout: RENEW_TIMEOUT_MS,
      cwd: homedir(),
      shell: isShell,
      windowsHide: true,
    });
  } catch {
    // Not installed, or signed out.
  }
}

/** Claude Code adds a piece of the folder's hash when the folder isn't the default one. */
function serviceOf(customDir: string | undefined): string {
  if (!customDir) return KEYCHAIN_SERVICE;
  return `${KEYCHAIN_SERVICE}-${createHash("sha256").update(customDir).digest("hex").slice(0, 8)}`;
}

async function readKeychain(service: string): Promise<string | null> {
  try {
    const { stdout } = await run(
      "/usr/bin/security",
      ["find-generic-password", "-s", service, "-w"],
      { timeout: KEYCHAIN_TIMEOUT_MS },
    );
    return stdout.trim();
  } catch {
    return null;
  }
}

function parse(raw: string | null): Login | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    const { accessToken, expiresAt, subscriptionType, rateLimitTier } = saved?.claudeAiOauth ?? saved ?? {};
    if (typeof accessToken !== "string" || accessToken.length === 0) return null;
    return {
      token: accessToken,
      plan: planName(subscriptionType, rateLimitTier),
      isExpired: typeof expiresAt === "number" && expiresAt <= Date.now(),
    };
  } catch {
    return null;
  }
}
