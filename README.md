# opencode-claudesub-quotas

Shows your Claude subscription limits in the OpenCode sidebar. Requires OpenCode 2.5.1 or later and a Claude Code login.

## What it does

The sidebar gets one row for each limit Anthropic reports for your plan, such as the weekly limit for all models, a weekly limit for a single model, or the 5-hour limit. Each row has a progress bar, a percentage and the time left until it resets. The bar changes color when Anthropic marks the limit as close to running out.

## Install

Clone the repository, then add its path to `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["/path/to/opencode-claudesub-quotas"]
}
```

There is no build step: OpenCode loads the TypeScript source.

## Commands

| Command | What it does |
| --- | --- |
| `/quota` | Shows the limits in a notification |
| `/quota-now` | Fetches the limits right away |
| `/quota-refresh` | Sets how often they refresh: after every reply, or every 30 seconds to 5 minutes |

## Standalone CLI

```sh
bun run src/cli.ts                     # plain text
bun run src/cli.ts --desktop           # boxed panel
bun run src/cli.ts --watch             # keeps refreshing
bun run src/cli.ts --watch --interval 30000
```

## How it works

- Reads the access token Claude Code saved: `CLAUDE_CODE_OAUTH_TOKEN`, then the macOS Keychain, then `.credentials.json` in `~/.claude` or `CLAUDE_CONFIG_DIR`. With `CLAUDE_CONFIG_DIR` set, the Keychain is skipped.
- Never changes or refreshes the token. If it has expired, run `claude` once.
- Calls `api.anthropic.com/api/oauth/usage` every 90 seconds by default. This endpoint is undocumented and may change.
- Caches the last result in `~/.cache/opencode-claudesub-quotas/usage-v2.json`, so several terminals share one request.

## Development

```sh
bun install
bun test
bun run typecheck
```
