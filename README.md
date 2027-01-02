<div align="center">

# Gauges for OpenCode

**See how much of your AI plan is left before it runs out.**<br>
Limits, tokens and live agent activity, always beside your session.

[![OpenCode V2](https://img.shields.io/badge/OpenCode-V2-0D9373)](https://opencode.ai)
[![Terminal and desktop](https://img.shields.io/badge/works_in-terminal_%2B_desktop-3b5bfd)](#install)
[![40 providers](https://img.shields.io/badge/providers-40-f5a742)](#works-with-the-provider-you-use)
[![npm](https://img.shields.io/npm/v/opencode-gauges?color=cb3837)](https://www.npmjs.com/package/opencode-gauges)
[![MIT license](https://img.shields.io/badge/license-MIT-7fd88f)](https://github.com/Athanor-Lab/opencode-gauges/blob/master/LICENSE)

<img src="https://raw.githubusercontent.com/Athanor-Lab/opencode-gauges/master/assets/desktop.png" alt="OpenCode Desktop with the Session, Activity and Claude plan cards at the right of the conversation" width="900">

</div>

## What you get

- **Your plan's limits.** How much is used, when it comes back, and a mark that tells whether you are going too fast.
- **What the session uses.** Tokens in and out, cache and cost, with the subagents included. On a Claude plan the cost is an estimate that needs [a list of prices](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/cards.md#session).
- **What the agents are doing.** The reply being written, running tools, changed files and every subagent at work. Click a subagent to open its session.

The same three cards live in the terminal's sidebar:

<img src="https://raw.githubusercontent.com/Athanor-Lab/opencode-gauges/master/assets/terminal.png" alt="The Session, Activity and Claude plan cards in the terminal" width="900">

**Click the Session card** and it opens up: what is left of your plan, how full the context is, what fills it, the last request, and what each model used.

<img src="https://raw.githubusercontent.com/Athanor-Lab/opencode-gauges/master/assets/details.png" alt="The session's details: the plan's limits, the context with its parts in color, the last request, the whole session and each model" width="700">

## Install

```sh
opencode plugin add opencode-gauges
```

It uses the sign-in you already have in OpenCode. In the desktop app, choose **Enable** when it asks. If you use Claude through [Meridian](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/meridian.md), tell Gauges which providers use your proxy.

Requires OpenCode 2.5.1 or later, and 2.6.7 or later for the desktop app. Still on OpenCode V1? Use the [`v1` branch](https://github.com/Athanor-Lab/opencode-gauges/tree/v1).

## When a limit is about to run out

These cards tell you. To have the agents stop in time and go on by themselves when the limit resets, add [opencode-pitstop](https://github.com/Athanor-Lab/opencode-pitstop):

```sh
opencode plugin add opencode-pitstop
```

Then the Activity card also says when the work resumes.

## Works with the provider you use

The card follows the model of the session: change model, and it shows that provider's limits or credits.

<img src="https://raw.githubusercontent.com/Athanor-Lab/opencode-gauges/master/assets/providers.png" alt="The plan card for Claude, ChatGPT, GitHub Copilot and OpenRouter" width="900">

| Shows | Providers |
| --- | --- |
| **Plan limits** | Claude, ChatGPT, GitHub Copilot, SuperGrok, GLM Coding Plan, Kimi Code, MiniMax, Mistral, Ollama Cloud, OpenCode Go and 6 more |
| **Credits left** | OpenRouter, Vercel AI Gateway, DeepSeek, Moonshot AI, Poe, Hugging Face, Cloudflare AI Gateway and 17 more |

**Only Claude was checked with a real account so far.** The others follow each provider's documentation or its own app, and nobody has confirmed their real numbers yet. Does yours look right, or wrong? [Open an issue](https://github.com/Athanor-Lab/opencode-gauges/issues), without your key. The [full list](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/providers.md) also says who is left out, and why.

## Your keys stay yours

- A saved sign-in is sent only to the provider it belongs to, over HTTPS.
- For Claude Agent, it reads the login that Claude Code saved on your computer, and never changes it. When it expires, Claude Code itself renews it.
- For Meridian, Gauges sends only the proxy key to the configured server. Remote servers require HTTPS. HTTP works on loopback, including Meridian's default `http://127.0.0.1:3456/v1`.
- The cards receive names, percentages and amounts, never a key.
- There is no telemetry, and no server in between.

## Commands

| Command | What it does |
| --- | --- |
| `/quota` | Shows the current limits in a notification |
| `/quota-now` | Fetches them right away |
| `/quota-session` | Opens the session's details, like a click on the card |
| `/quota-tokens` | Switches between `524K` and `524,454` |
| `/quota-refresh` | After every prompt, or every 30 seconds to 5 minutes |

In the desktop app, the **Limits** button in the title bar hides and shows the cards.

<details>
<summary><b>Options for the terminal</b></summary>

<br>

Both are on by default. They go in `~/.config/opencode/cli.json`:

```json
{
  "plugins": [
    {
      "package": "opencode-gauges",
      "options": { "animate": false, "rounded": false }
    }
  ]
}
```

- `animate` moves the colors of the plan's name.
- `rounded` rounds the ends of the bars. Turn it off if your font has no Powerline glyphs.

</details>

## Learn more

- [What each card shows](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/cards.md), number by number
- [Providers](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/providers.md) and how their limits are read
- [`quota-panel`](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/cli.md), the Claude plan outside OpenCode
- [Development](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/development.md), also to add a provider

## License

[MIT](https://github.com/Athanor-Lab/opencode-gauges/blob/master/LICENSE). Made by [Alcahest](https://github.com/xAlcahest), not affiliated with OpenCode, Anthropic or the other providers.
