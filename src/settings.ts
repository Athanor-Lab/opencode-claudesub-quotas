import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_SETTINGS, type Settings } from "./types.js";

const SETTINGS_FILE = join(homedir(), ".local", "state", "opencode-claudesub-quotas", "settings.json");

/** The settings that hold in every window, also in the desktop app. */
export function createSettings(file = SETTINGS_FILE) {
  let settings: Promise<Settings> | null = null;

  async function load(): Promise<Settings> {
    try {
      const saved = JSON.parse(await readFile(file, "utf-8")) as Partial<Settings> | null;
      return { fullTokens: saved?.fullTokens === true };
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  const get = (): Promise<Settings> => (settings ??= load());

  /** Throws when it can't be saved, because the change would be lost. */
  async function set(changed: Settings): Promise<Settings> {
    const partial = `${file}.${process.pid}.partial`;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(partial, JSON.stringify(changed));
    await rename(partial, file);
    settings = Promise.resolve(changed);
    return changed;
  }

  return { get, set };
}
