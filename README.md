# opencode-claudesub-quotas

Shows what is left of your AI plan or credits, the session's token usage and what the agents are doing in the OpenCode sidebar, and in a column of the [desktop app](#desktop-app). Requires OpenCode 2.5.1 or later. For OpenCode V1, use the [`v1` branch](https://github.com/Athanor-Lab/opencode-claudesub-quotas/tree/v1).

```text
╭─ Session ─────────────────────────╮
│ Opus 5.6 +1           ●●●●○ xhigh │
│ ↑ input                       212 │
│ ↓ output                     108K │
│ ◆ cache write                611K │
│ Σ total                      719K │
│ ◇ cache read                18.8M │
│ $ list price              ≈ $10.73 │
│ ▁▁▁▁▃▁▃▃▂▂▁▃▁▁▁▁▁▁▁▁▃▁█▅▂▁▁▃▁▁▁▃▄ │
│ output per reply          max 42K │
╰───────────────────────────────────╯
╭─ Activity ────────────────────────╮
│ ¶ reply                      ⠏ 4s │
│   ▂▂▄▅▇▆▅██▇▆▅▇▅▆▇▆▅     ~394 tok │
│ ✓ notes/a.txt              ~6 tok │
│ ⚙ Sleep then write file      ⠏ 8s │
│   general · shell sleep 20 8K tok │
╰───────────────────────────────────╯
╭─ Claude plan ─────────────────────╮
│ Plan                      ✦ Ultra │
│                                   │
│ 5-hour limit ↻ 2h 10m         34% │
│ ██████████▎⬝⬝⬝⬝⬝⬝│⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝⬝ │
│ Weekly · all models ↻ 13h 18m 77% │
│ ████████████████████████▍⬝⬝⬝⬝│⬝ │
│ Weekly · Fable ↻ 13h 18m       0% │
╰───────────────────────────────────╯
```

## What it does

**The plan's card** follows the model of the session. With a Claude model it shows your Claude plan, with another provider that provider's limits or credits, and nothing for providers that don't tell them. See [Providers](#providers).

For Claude it shows your plan and each limit Anthropic reports for it, such as the weekly limit for all models, a weekly limit for a single model, or the 5-hour limit. The plan's name flows through Anthropic's colors while the terminal has focus. Limits that reset together share one line at the bottom, and a limit for a single model has no bar until you use that model.

The `│` on a bar marks how much of the limit's window is gone. When the bar is past it, you are using the limit faster than it comes back. Only Claude's limits have it, because their windows have a known length: 5 hours or 7 days.

A limit says 0% only when it isn't used at all and 100% only when it is used up. When the numbers are more than five minutes old, the title tells their age, such as `Claude plan · 14m ago`. If a request fails, the last known numbers stay with the reason below: `Can't reach Anthropic` when no answer arrived, or the code of the answer, such as `HTTP 500 from Anthropic`.

The plan comes from the login Claude Code saved, which still uses the names from before October 30, 2026: Max 20x is shown as Ultra and Max 5x as Max. It is left out with `CLAUDE_CODE_OAUTH_TOKEN`.

**Session** adds up the tokens of the open session and the subagents below it. `+1` after the model means that the subagents also used another one. Tokens are shortened to thousands (`7.7K`, `107K`) and millions (`6.4M`), unless you choose all the digits with `/quota-tokens`. Output includes reasoning, and the chart shows it for the last replies, with the longest one written below. The total, here and for each subagent, leaves out cache reads: every step reads the whole conversation again, so they add up to many times its size. On a Claude plan OpenCode reports no cost, so the card estimates it from the list prices in `~/.claude/pricing.tsv`, one model per line with tab-separated dollars per token:

```text
claude-opus-5-6	0.000004	0.00002	0.000005	0.0000002
```

The columns are model, input, output, cache write and cache read. A model is looked up by its ID, then by its name. When only some of the models have a price, the card shows their sum with `≥` in front, and when none has one the cost is left out.

Each reply is priced with the model that wrote it, also after you change model. With the Claude Agent provider, cache writes cost twice the input and not what the fourth column says: in the sessions OpenCode opens, also for subagents, Claude Code keeps its cache for an hour, and the list has the price for five minutes. OpenCode doesn't tell the two apart.

**Activity** says `Idle` while nothing works. Otherwise it shows the reasoning or reply being written with its speed, running tools, the last three files written and every subagent at work with its current step. The time and the tokens of a subagent are of its last round, from when it was woken up. The tokens arrive when a step ends, and are left out when the start of the round can't be read. Click a subagent to open its session, and press Esc to come back. A subagent leaves the card when it finishes, and its tokens stay in the session's total. Files, and subagents that failed or were interrupted, stay until your next prompt. Counts marked with `~` are estimated from the text length.

With the Claude Agent provider, OpenCode only learns about a file once Claude has finished writing it, so the card shows `working` until then. Replies that follow a tool call also tend to arrive in one piece. Providers that stream tool inputs show the file and its size while it is being written.

## Providers

The card uses the sign-in you already have in OpenCode. There is nothing else to set up.

| Shows | Providers |
| --- | --- |
| Limits of a plan | Claude, ChatGPT, GitHub Copilot, SuperGrok, GLM Coding Plan (Z.ai and Zhipu), Kimi Code, MiniMax Token Plan, Mistral, Synthetic, Chutes, NanoGPT, Ollama Cloud, OpenCode Go, ClinePass, LLM Gateway DevPass, Neuralwatt |
| Credits or points left | OpenRouter, Vercel AI Gateway, DeepSeek, Moonshot AI, SiliconFlow (China), Novita AI, Venice AI, Poe, Cloudflare AI Gateway, Hugging Face, StepFun, Helicone, Eden AI, AI/ML API, Kilo Gateway, Ofox, ai&, abliteration.ai, AbliteratedLLM, Hopper, Kenari, Kunavo, Pareto Inference, PrimaLabs, and Chutes or NanoGPT without a plan |

**Only Claude was checked with a real account.** The others are untested: they refused a false key as expected and read the example answers in the tests, but nobody has seen their real numbers yet. If one is wrong or missing, [open an issue](https://github.com/Athanor-Lab/opencode-claudesub-quotas/issues) with the provider's name and what it shows, without your key.

ChatGPT and SuperGrok need the sign-in with the subscription, not an API key.

Left out on purpose:

- **OpenAI, Anthropic, Gemini, Groq, Azure and Bedrock with an API key**: a normal key can't read the balance.
- **Perplexity, Alibaba, Xiaomi, StepFun's Step Plan, Windsurf, GitLab Duo**: they show the limits only on their website.
- **DeepInfra, AIHubMix, 302.AI, Fireworks and a few others**: they have an endpoint, but its amounts or its shape aren't documented well enough to show a number.
- **Google Antigravity**: its terms forbid other tools from using its login.
- **Google AI plan in other apps**: a trial that ends on 2027-01-09.
- **Cursor, Kiro, Factory**: OpenCode can't sign in to them.

### How the limits are read

The server part asks OpenCode for the saved credential and sends it only to that provider, over HTTPS. The sidebar receives names, percentages and amounts, never the credential. The last known limits are kept in `~/.cache/opencode-claudesub-quotas`, without keys.

Limits are fetched when you open a session, when you change provider and after every prompt. All the open windows share the same request.

Only some of these services document their endpoint: Mistral, Poe, Chutes, NanoGPT, Ollama Cloud, LLM Gateway, Neuralwatt and most of the ones with credits. The others are what their own apps use, so they can change without notice.

The example answers in the tests come from each provider's documentation or from its own client. DeepSeek didn't answer at all when it was checked with a false key.

## Install

Clone the repository, then add its path to `~/.config/opencode/opencode.jsonc`:

```json
{
  "plugins": ["/path/to/opencode-claudesub-quotas"]
}
```

It has to be in `opencode.jsonc`, not only in `cli.json`: the part that asks the providers runs in the server.

There is no build step: OpenCode loads the TypeScript source.

Both options are on by default. They go in `~/.config/opencode/cli.json`:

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

- `animate` moves the colors of the plan's name and of `Idle`, while the terminal has focus.
- `rounded` rounds the ends of the bars. Turn it off if your font has no Powerline glyphs.

## Desktop app

The same three cards show at the right of OpenCode Desktop while a session is on screen. List the plugin in `opencode.jsonc` as under [Install](#install): the app finds it there and asks to enable it the first time, and again after an update changes its files. It only asks to call the plugin's server part.

The **Limits** button in the title bar, or *Limits: show or hide the column* in the command palette, hides and shows the column. Windows narrower than 960 points leave it out.

It differs from the terminal in a few places:

- The plan's name is a still badge.
- A click on a subagent opens it, and Esc goes back.
- The server part reads `~/.claude/pricing.tsv`, so the file has to be on the machine where the server runs.
- `animate`, `rounded` and the `/quota` commands are for the terminal only. The command palette has *Limits: short or full token numbers*, which does the same as `/quota-tokens`: the choice holds in the app and in every terminal.

It was tested with OpenCode Desktop 2.6.7.

## Commands

| Command | What it does |
| --- | --- |
| `/quota` | Shows the limits of the current provider in a notification |
| `/quota-now` | Fetches the limits right away |
| `/quota-tokens` | Writes tokens short (`524K`) or with all their digits (`524,454`) |
| `/quota-refresh` | Sets when they refresh: after every prompt, or every 30 seconds to 5 minutes |

## Standalone CLI

Shows the Claude plan outside OpenCode. Run `bun link` once in the cloned folder to get the `quota-panel` command:

```sh
quota-panel                            # once
quota-panel --desktop                  # with a box around it
quota-panel --watch                    # keeps refreshing, every 90 seconds
quota-panel --watch --interval 30000   # every 30 seconds
quota-panel --help
```

`--interval` takes any positive number of milliseconds. While Anthropic says to wait, no request is sent, however short the interval is. The exit code is 1 when the limits can't be read and 2 when an option is wrong. Without `bun link`, use `bun run src/cli.ts` with the same options.

## How Claude's limits are read

OpenCode doesn't have Claude's login, because Claude Code keeps it. So for Claude the plugin:

- Reads the access token Claude Code saved: `CLAUDE_CODE_OAUTH_TOKEN`, then the macOS Keychain, then `.credentials.json` in `~/.claude` or `CLAUDE_CONFIG_DIR`. With `CLAUDE_CONFIG_DIR` set, the Keychain is skipped.
- Never changes or refreshes the token. If it has expired, run `claude` once.
- Calls `api.anthropic.com/api/oauth/usage` at startup and after every prompt by default. That is one call per prompt: tool calls and subagents don't trigger it, also when they report back. This endpoint is undocumented and may change.

## Development

To add a provider, describe its request and its answer in `src/providers/plans.ts` or `keys.ts`. The tests check that every provider sends the credential only in a header and survives answers of any shape.

The cards are drawn for real in the tests, with pretended sessions from `src/test-sidebar.tsx`. That needs the browser build of Solid, so run them with the script and not with `bun test`.

```sh
bun install
bun run test
bun run typecheck
```

The desktop app only reads the files in `gui/`, so `gui/init.js` is a committed bundle of `src/gui`. Run `bun run build:gui` after changing anything it uses; a test fails while it is out of date.

## License

Copyright 2026 Alcahest. The source is public, but it isn't open source: under the [PolyForm Strict License 1.0.0](LICENSE.md) you can read it and use it for noncommercial purposes, and you can't change it or distribute it. For anything else, ask first.
