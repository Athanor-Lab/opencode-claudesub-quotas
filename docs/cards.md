# What the cards show

```text
╭─ Session ─────────────────────────╮
│ Opus 5.6 +1           ●●●●○ xhigh │
│ ↑ input                       212 │
│ ↓ output                     108K │
│ ◆ cache write                611K │
│ Σ total                      719K │
│ ◇ cache read                18.8M │
│ $ list price             ≈ $10.73 │
│ ▁▁▁▁▃▁▃▃▂▂▁▃▁▁▁▁▁▁▁▁▃▁█▅▂▁▁▃▁▁▁▃▄ │
│ output per reply          max 42K │
╰───────────────────────────────────╯
╭─ Activity ────────────────────────╮
│ ¶ reply                      ⠸ 4s │
│   ▂▂▄▅▇▆▅██▇▆▅▇▅▆▇▆▅     ~394 tok │
│ ✓ notes/a.txt              ~6 tok │
│ ⚙ Sleep then write file      ⠸ 8s │
│   general · shell slee…  7.7K tok │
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

## The plan

The card follows the model of the session. With a Claude model it shows your Claude plan, with another provider that provider's limits or credits, and nothing for providers that don't tell them. See [Providers](providers.md).

For Claude it shows your plan and each limit Anthropic reports for it, such as the weekly limit for all models, a weekly limit for a single model, or the 5-hour limit. The plan's name flows through Anthropic's colors while the terminal has focus. Limits that reset together share one line at the bottom, and a limit for a single model has no bar until you use that model.

The `│` on a bar marks how much of the limit's window is gone. When the bar is past it, you are using the limit faster than it comes back. Only Claude's limits have it, because their windows have a known length: 5 hours or 7 days.

A limit says 0% only when it isn't used at all and 100% only when it is used up. When the numbers are more than five minutes old, the title tells their age, such as `Claude plan · 14m ago`. If a request fails, the last known numbers stay with the reason below: `Can't reach Anthropic` when no answer arrived, or the code of the answer, such as `HTTP 500 from Anthropic`.

The plan comes from the login Claude Code saved, which still uses the names from before October 30, 2026: Max 20x is shown as Ultra and Max 5x as Max. It is left out with `CLAUDE_CODE_OAUTH_TOKEN`.

## Session

The card adds up the tokens of the open session and the subagents below it. `+1` after the model means that the subagents also used another one. Tokens are shortened to thousands (`7.7K`, `107K`) and millions (`6.4M`), unless you choose all the digits with `/quota-tokens`. Output includes reasoning, and the chart shows it for the last replies, with the longest one written below. The total, here and for each subagent, leaves out cache reads: every step reads the whole conversation again, so they add up to many times its size. On a Claude plan OpenCode reports no cost, so the card estimates it from the list prices in `~/.claude/pricing.tsv`, one model per line with tab-separated dollars per token:

```text
claude-opus-5-6	0.000004	0.00002	0.000005	0.0000002
```

The columns are model, input, output, cache write and cache read. A model is looked up by its ID, then by its name. When only some of the models have a price, the card shows their sum with `≥` in front, and when none has one the cost is left out.

Each reply is priced with the model that wrote it, also after you change model. With the Claude Agent provider, cache writes cost twice the input and not what the fourth column says: in the sessions OpenCode opens, also for subagents, Claude Code keeps its cache for an hour, and the list has the price for five minutes. OpenCode doesn't tell the two apart.

### The details

A click on the card, or `/quota-session`, opens them over the conversation. They follow the session while they are open. Esc closes them, and the arrows scroll when they don't fit.

- **The plan.** The limits of the session's provider, in words too: how much is left, when it resets, and how much of the window's time is gone, which is the mark on the bar. The words turn yellow when you are using a limit so fast that it would end before the reset. Providers that don't tell their limits don't have this part.
- **Context.** What the last request sent, as the provider counted it, over the most the model takes. The mark on the bar is where OpenCode compacts the session by itself.
- **What fills it.** OpenCode's own estimate, largest first, each part with its color on the bar. The colors are the theme's. "Shell" and "Files" are the calls and their results, "Other tools" the rest of them, also from MCP servers. "Instructions" are files like `AGENTS.md`, and "Tool definitions" what the model is told about its tools. The parts don't add up exactly to the context, because they are estimated from the length of the text.
- **Last request.** Of this session only, without its subagents. "Cache hits" is how much of what was sent came from the cache.
- **Whole session.** The numbers of the card, with its subagents, and how much of the total is theirs. Here reasoning has its own line.
- **By model.** The tokens without cache reads, and the price when it is known.

OpenCode's endpoint for the context is experimental. When it doesn't answer, the details say so and leave out the context, what fills it and the last request.

## Activity

The card says `Idle` while nothing works, and `waiting for you` while OpenCode asks you something, such as a question or a permission: then nothing moves. Otherwise it shows the reasoning or reply being written with its speed, running tools, the last three files written and every subagent at work with its current step. The time and the tokens of a subagent are of its last round, from when it was woken up. The tokens arrive when a step ends, and are left out when the start of the round can't be read. Click a subagent to open its session, and press Esc to come back. A subagent leaves the card when it finishes, and its tokens stay in the session's total. Files, and subagents that failed or were interrupted, stay until your next prompt. Counts marked with `~` are estimated from the text length.

With the Claude Agent provider, OpenCode only learns about a file once Claude has finished writing it, so the card shows `working` until then. Replies that follow a tool call also tend to arrive in one piece. Providers that stream tool inputs show the file and its size while it is being written.

## In the desktop app

The same three cards show at the right of OpenCode Desktop while a session is on screen. Once it is [installed](https://github.com/Athanor-Lab/opencode-gauges#install), the app finds it and asks to enable it the first time, and again after an update changes its files. It only asks to call the plugin's server part.

The **Limits** button in the title bar, or *Limits: show or hide the column* in the command palette, hides and shows the column. Windows narrower than 960 points leave it out.

It differs from the terminal in a few places:

- The plan's name is a still badge.
- A click on a subagent opens it, and Esc goes back.
- In the session's details the colors of the parts are always the same, because the app's themes don't have a list of them.
- The server part reads `~/.claude/pricing.tsv`, so the file has to be on the machine where the server runs.
- `animate`, `rounded` and the `/quota` commands are for the terminal only. The command palette has *Limits: show the session's details*, and *Limits: short or full token numbers*, which does the same as `/quota-tokens`: the choice holds in the app and in every terminal.

It was tested with OpenCode Desktop 2.6.7 and 2.7.0.
