# Development

To try your changes, clone the repository and list its folder in `~/.config/opencode/opencode.jsonc`:

```json
{
  "plugins": ["/path/to/opencode-gauges"]
}
```

There is no build step for the terminal: OpenCode loads the TypeScript source.

To add a provider, describe its request and its answer in `src/providers/plans.ts` or `keys.ts`. The tests check that every provider sends the credential only in a header and survives answers of any shape.

opencode-pitstop stops the agents when a limit is almost used up, so a limit has to say what it counts when it isn't every message: `isSingleModel` for one model, which has to be the last part of its label, and `isOtherUse` for images, completions or tools. What is in `plans.ts` can have limits, and what is in `keys.ts` usually has only a balance: that is how a failed first reading is told apart.

The cards are drawn for real in the tests, with pretended sessions from `src/test-sidebar.tsx`. That needs the browser build of Solid, so run them with the script and not with `bun test`.

```sh
bun install
bun run test
bun run typecheck
```

The desktop app only reads the files in `gui/`, so `gui/init.js` is a committed bundle of `src/gui`. Run `bun run build:gui` after changing anything it uses; a test fails while it is out of date.
