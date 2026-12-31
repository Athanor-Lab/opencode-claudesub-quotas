import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (file: string) => Bun.file(join(ROOT, file)).text();
/** Catalogs show the README away from the repository, so its links are whole. */
const OWN = /https:\/\/(?:github\.com\/Athanor-Lab\/opencode-claudesub-quotas\/blob|raw\.githubusercontent\.com\/Athanor-Lab\/opencode-claudesub-quotas)\/master\/([^)"#\s]+)(?:#([\w-]+))?/g;

test("the preview's rows are all as wide as the cards", async () => {
  const text = await read("docs/cards.md");
  const rows = /```text\n(╭[^]*?)\n```/.exec(text)![1]!.split("\n");
  expect(rows.filter((row) => row.startsWith("╭"))).toHaveLength(3);
  const width = Bun.stringWidth(rows[0]!);
  expect(rows.filter((row) => Bun.stringWidth(row) !== width)).toEqual([]);
});

test("the README's links and images are there", async () => {
  const links = [...(await read("README.md")).matchAll(OWN)];
  expect(links.length).toBeGreaterThan(6);
  for (const [link, file, anchor] of links) {
    expect([link, existsSync(join(ROOT, file!))]).toEqual([link, true]);
    if (!anchor) continue;
    const titles = [...(await read(file!)).matchAll(/^#+ (.+)$/gm)].map((match) => match[1]!.toLowerCase().replaceAll(" ", "-"));
    expect(titles).toContain(anchor);
  }
});

test("the documents link only to files that are there", async () => {
  for (const name of readdirSync(join(ROOT, "docs"))) {
    for (const [, file] of (await read(`docs/${name}`)).matchAll(/\]\((?!https?:|#)([^)#]+)/g))
      expect([name, file, existsSync(join(ROOT, "docs", file!))]).toEqual([name, file!, true]);
  }
});

test("the README counts every provider", async () => {
  const { PLANS } = await import("./providers/plans.js");
  const { KEYS } = await import("./providers/keys.js");
  // Claude signs in through Claude Code, so it isn't in either list.
  const all = Object.keys(PLANS).length + Object.keys(KEYS).length + 1;
  expect(await read("README.md")).toContain(`providers-${all}-`);
});
