import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettings } from "./settings.js";

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true });
});
async function newFile(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "quota-settings-"));
  folders.push(folder);
  return join(folder, "state", "settings.json");
}

test("tokens are short until someone asks for all the digits, also after a restart", async () => {
  const file = await newFile();
  const settings = createSettings(file);
  expect(await settings.get()).toEqual({ fullTokens: false });
  expect(await settings.set({ fullTokens: true })).toEqual({ fullTokens: true });
  expect(await settings.get()).toEqual({ fullTokens: true });
  expect(await createSettings(file).get()).toEqual({ fullTokens: true });
});

test("a change holds in every folder, although OpenCode loads the plugin again for each one", async () => {
  const file = await newFile();
  const [one, other] = [createSettings(file), createSettings(file)];
  expect(await other.get()).toEqual({ fullTokens: false });
  await one.set({ fullTokens: true });
  expect(await other.get()).toEqual({ fullTokens: true });
});

test("a broken file counts as none", async () => {
  const file = await newFile();
  await createSettings(file).set({ fullTokens: true });
  for (const content of ["", "null", "{", '{"fullTokens":"yes"}']) {
    await writeFile(file, content);
    expect(await createSettings(file).get()).toEqual({ fullTokens: false });
  }
});

test("says when it can't save", async () => {
  const file = await newFile();
  await createSettings(file).set({ fullTokens: false });
  const blocked = createSettings(join(file, "below-a-file.json"));
  expect(blocked.set({ fullTokens: true })).rejects.toThrow();
  expect(await blocked.get()).toEqual({ fullTokens: false });
});
