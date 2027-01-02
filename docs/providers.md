# Providers

The card uses the sign-in you already have in OpenCode. For Claude through [Meridian](meridian.md), list your custom provider IDs in the plugin options.

| Shows | Providers |
| --- | --- |
| Limits of a plan | Claude, ChatGPT, GitHub Copilot, SuperGrok, GLM Coding Plan (Z.ai and Zhipu), Kimi Code, MiniMax Token Plan, Mistral, Synthetic, Chutes, NanoGPT, Ollama Cloud, OpenCode Go, ClinePass, LLM Gateway DevPass, Neuralwatt |
| Credits or points left | OpenRouter, Vercel AI Gateway, DeepSeek, Moonshot AI, SiliconFlow (China), Novita AI, Venice AI, Poe, Cloudflare AI Gateway, Hugging Face, StepFun, Helicone, Eden AI, AI/ML API, Kilo Gateway, Ofox, ai&, abliteration.ai, AbliteratedLLM, Hopper, Kenari, Kunavo, Pareto Inference, PrimaLabs, and Chutes or NanoGPT without a plan |

**Only Claude was checked with a real account.** The others are untested: they refused a false key as expected and read the example answers in the tests, but nobody has seen their real numbers yet. If one is wrong or missing, [open an issue](https://github.com/Athanor-Lab/opencode-gauges/issues) with the provider's name and what it shows, without your key.

ChatGPT and SuperGrok need the sign-in with the subscription, not an API key.

Left out on purpose:

- **OpenAI, Anthropic, Gemini, Groq, Azure and Bedrock with an API key**: a normal key can't read the balance.
- **Perplexity, Alibaba, Xiaomi, StepFun's Step Plan, Windsurf, GitLab Duo**: they show the limits only on their website.
- **DeepInfra, AIHubMix, 302.AI, Fireworks and a few others**: they have an endpoint, but its amounts or its shape aren't documented well enough to show a number.
- **Google Antigravity**: its terms forbid other tools from using its login.
- **Google AI plan in other apps**: a trial that ends on 2027-01-09.
- **Cursor, Kiro, Factory**: OpenCode can't sign in to them.

## How the limits are read

The server part asks OpenCode for the saved credential and sends it only to that provider, over HTTPS. For Meridian it uses the proxy key from the provider's settings. HTTP is allowed only for Meridian on loopback. The sidebar receives names, percentages and amounts, never the credential. The last known limits are kept in `~/.cache/opencode-gauges`, without keys.

Limits are fetched when you open a session, when you change provider and after every prompt. All the open windows share the same request.

Only some of these services document their endpoint: Mistral, Poe, Chutes, NanoGPT, Ollama Cloud, LLM Gateway, Neuralwatt and most of the ones with credits. The others are what their own apps use, so they can change without notice.

The example answers in the tests come from each provider's documentation or from its own client. DeepSeek didn't answer at all when it was checked with a false key.

## How Claude's limits are read

With [Meridian](meridian.md), Gauges asks the proxy for its active profile's limits. With OpenCode's built-in Claude Agent, Claude Code keeps the login. For Claude Agent the plugin:

- Reads the access token Claude Code saved: `CLAUDE_CODE_OAUTH_TOKEN`, then the macOS Keychain, then `.credentials.json` in `~/.claude` or `CLAUDE_CONFIG_DIR`. With `CLAUDE_CONFIG_DIR` set, it looks in the Keychain for the login of that folder.
- Never changes the token. When it has expired, the plugin runs `claude auth status`, and Claude Code renews its own login. That asks no model anything and costs nothing. Only when Claude Code can't renew it either, for example after signing out, the card asks for `claude auth login`.
- Does the same when Anthropic refuses a login that still looks good, and tries again with the new one.
- Takes the limits from Claude's own replies when they can't be read in any other way. OpenCode hands them over at the end of a step, so this costs nothing and needs no login. They are the 5-hour and the weekly limit for all models: the ones for a single model stay as they were last read.
- Calls `api.anthropic.com/api/oauth/usage` at startup and after every prompt by default. That is one call per prompt: tool calls and subagents don't trigger it, also when they report back. This endpoint is undocumented and may change.
