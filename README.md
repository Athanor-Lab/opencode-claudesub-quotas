# opencode-claudesub-quotas

Shows your Claude subscription limits and the session's token usage in the OpenCode sidebar. Requires OpenCode 2.5.1 or later and a Claude Code login.

```text
╭─ Session ─────────────────────────╮
│ Opus 5.6              ●●●●○ xhigh │
│ ↑ input                       212 │
│ ↓ output                  107,207 │
│ ◆ cache write             610,957 │
│ ◇ cache read           18,751,654 │
│ Σ total                19,470,030 │
│ $ list price              ≈ $8.95 │
│ ▁▁▁▁▂▁▂▃▂▂▁▂▁▁▁▁▁▁▁▁▂▁█▅▁▁▁▂▁▁▁▂▃ │
│ output per reply                  │
╰───────────────────────────────────╯
╭─ Claude plan ──────────────────────╮
│ Weekly · all models ↻ 13h      77% │
│ ██████████████████████████▏        │
╰────────────────────────────────────╯
```

## What it does

**Claude plan** has one bar for each limit Anthropic reports for your plan, such as the weekly limit for all models, a weekly limit for a single model, or the 5-hour limit, with the time left until it resets.

**Session** adds up the tokens of the session and its subagents. Output includes reasoning. On a Claude plan OpenCode reports no cost, so the card estimates it from the list prices in `~/.claude/pricing.tsv`, one model per line with tab-separated dollars per token:

```text
claude-opus-5-6	0.000004	0.00002	0.000005	0.0000002
```

The columns are model, input, output, cache write and cache read. Without a price for the model, the cost is left out.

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
