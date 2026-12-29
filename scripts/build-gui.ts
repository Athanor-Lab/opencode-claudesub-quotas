/** Bundles the desktop window half: the app only reads files inside gui/. */
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
export const OUTPUT = join(ROOT, "gui", "init.js");

export async function buildGui(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(ROOT, "src", "gui", "init.ts")],
    root: ROOT,
    format: "cjs",
    target: "browser",
    external: ["@opencode/*", "@rune/*"],
  });
  const [bundle] = result.outputs;
  if (!result.success || !bundle) throw new AggregateError(result.logs, "The desktop bundle failed");
  return `// Built from src/gui by \`bun run build:gui\`. Don't edit.\n${await bundle.text()}`;
}

if (import.meta.main) await Bun.write(OUTPUT, await buildGui());
