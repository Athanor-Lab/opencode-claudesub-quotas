# opencode-claudesub-quotas

Shows your Claude subscription limits, the session's token usage and what the agents are doing in the OpenCode sidebar. Requires OpenCode 2.5.1 or later and a Claude Code login.

```text
╭─ Session ─────────────────────────╮
│ Opus 5.6              ●●●●○ xhigh │
│ ↑ input                       212 │
│ ↓ output                  107,207 │
│ ◆ cache write             610,957 │
│ Σ total                   718,376 │
│ ◇ cache read           18,751,654 │
│ $ list price              ≈ $8.95 │
│ ▁▁▁▁▂▁▂▃▂▂▁▂▁▁▁▁▁▁▁▁▂▁█▅▁▁▁▂▁▁▁▂▃ │
│ output per reply                  │
╰───────────────────────────────────╯
╭─ Activity ────────────────────────╮
│ ¶ reply                      ⠹ 4s │
│   ▁▂▄▅▇▆▅▇█▇▆▅▇▅▆▇▆▅     ~540 tok │
│ ✓ notes/a.txt              ~6 tok │
│ ⚙ Sleep then write file      ⠹ 8s │
│   general · shell slee… 7,663 tok │
╰───────────────────────────────────╯
╭─ Claude plan ──────────────────────╮
│ Plan                       ✦ Ultra │
│                                    │
│ ╭─ Weekly · all models ──── 77% ─╮ │
│ │ ███████████████████████▏⬝⬝⬝⬝⬝⬝ │ │
│ ╰────────────────────────────────╯ │
│ ╭─ Weekly · Fable ────────── 0% ─╮ │
│ │ ⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝ │ │
│ ╰────────────────────────────────╯ │
│                                    │
│ ↻ resets in 13h          Tue 12:00 │
╰────────────────────────────────────╯
```

## What it does

**Claude plan** shows your plan and each limit Anthropic reports for it, such as the weekly limit for all models, a weekly limit for a single model, or the 5-hour limit. The plan's name flows through Anthropic's colors while the terminal has focus. Limits that reset together share one line at the bottom.

The plan comes from the login Claude Code saved, which still uses the names from before October 30, 2026: Max 20x is shown as Ultra and Max 5x as Max. It is left out with `CLAUDE_CODE_OAUTH_TOKEN`.

**Session** adds up the tokens of the session and its subagents. Output includes reasoning. The total, here and for each subagent, leaves out cache reads: every step reads the whole conversation again, so they add up to many times its size. On a Claude plan OpenCode reports no cost, so the card estimates it from the list prices in `~/.claude/pricing.tsv`, one model per line with tab-separated dollars per token:

```text
claude-opus-5-6	0.000004	0.00002	0.000005	0.0000002
```

The columns are model, input, output, cache write and cache read. Without a price for the model, the cost is left out.

**Activity** appears while the session works. It shows the reasoning or reply being written with its speed, running tools, the last three files written and every subagent with its current step and tokens. Click a subagent to open its session, and press Esc to come back. Files and finished subagents stay until your next prompt. Counts marked with `~` are estimated from the text length.

With the Claude Agent provider, OpenCode only learns about a file once Claude has finished writing it, so the card shows `working` until then. Replies that follow a tool call also tend to arrive in one piece. Providers that stream tool inputs show the file and its size while it is being written.

## Install

Clone the repository, then add its path to `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["/path/to/opencode-claudesub-quotas"]
}
```

There is no build step: OpenCode loads the TypeScript source.

Both options are on by default:

```json
{
  "plugins": [
    {
      "package": "/path/to/opencode-claudesub-quotas",
      "options": { "animate": false, "rounded": false }
    }
  ]
}
```

- `animate` moves the colors of the plan's name.
- `rounded` rounds the ends of the bars. Turn it off if your font has no Powerline glyphs.

## Commands

| Command | What it does |
| --- | --- |
| `/quota` | Shows the limits in a notification |
| `/quota-now` | Fetches the limits right away |
| `/quota-refresh` | Sets when they refresh: after every reply, or every 30 seconds to 5 minutes |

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
- Calls `api.anthropic.com/api/oauth/usage` at startup and after every reply by default. That is one call per prompt: tool calls and subagents don't trigger it, also when they report back. This endpoint is undocumented and may change.
- Caches the last result in `~/.cache/opencode-claudesub-quotas/usage-v3.json`, so several terminals share one request.

## Development

```sh
bun install
bun test
bun run typecheck
```
