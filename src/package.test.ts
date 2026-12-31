import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

test("installs nothing but itself, because OpenCode brings the rest", async () => {
  const { dependencies, peerDependencies, peerDependenciesMeta } = await Bun.file(join(ROOT, "package.json")).json();
  expect(dependencies).toBeUndefined();
  const optional = Object.fromEntries(Object.keys(peerDependencies).map((name) => [name, { optional: true }]));
  expect(peerDependenciesMeta).toEqual(optional);
});

test("only .tsx files import what the terminal brings", async () => {
  // In an installed package OpenCode gives its own Solid and OpenTUI to .tsx files, and a .ts file wouldn't find them.
  const files = (await readdir(join(ROOT, "src"), { recursive: true })).filter((file) => /\.ts$/.test(file) && !file.endsWith(".test.ts"));
  for (const file of files) {
    const source = (await Bun.file(join(ROOT, "src", file)).text()).replace(/^#!.*/, "");
    const imports = new Bun.Transpiler({ loader: "ts" }).scanImports(source);
    expect([file, imports.filter(({ path }) => /^(solid-js|@opentui\/)/.test(path))]).toEqual([file, []]);
  }
});
