import { expect, test } from "bun:test";
import { join } from "node:path";

test("the preview's rows are all as wide as the cards", async () => {
  const readme = await Bun.file(join(import.meta.dir, "..", "README.md")).text();
  const rows = /```text\n(╭[^]*?)\n```/.exec(readme)![1]!.split("\n");
  expect(rows.filter((row) => row.startsWith("╭"))).toHaveLength(3);
  const width = Bun.stringWidth(rows[0]!);
  expect(rows.filter((row) => Bun.stringWidth(row) !== width)).toEqual([]);
});
