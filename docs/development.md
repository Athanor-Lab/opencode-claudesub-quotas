# Development

To try your changes, clone the repository and list its folder in `~/.config/opencode/opencode.jsonc`:

```json
{
  "plugins": ["/path/to/opencode-claudesub-quotas"]
}
```

There is no build step for the terminal: OpenCode loads the TypeScript source.

To add a provider, describe its request and its answer in `src/providers/plans.ts` or `keys.ts`. The tests check that every provider sends the credential only in a header and survives answers of any shape.

The cards are drawn for real in the tests, with pretended sessions from `src/test-sidebar.tsx`. That needs the browser build of Solid, so run them with the script and not with `bun test`.

```sh
bun install
bun run test
bun run typecheck
```

The desktop app only reads the files in `gui/`, so `gui/init.js` is a committed bundle of `src/gui`. Run `bun run build:gui` after changing anything it uses; a test fails while it is out of date.
