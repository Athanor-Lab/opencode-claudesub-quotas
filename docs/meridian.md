# Claude limits through Meridian

[Meridian](https://github.com/rynfar/meridian) lets OpenCode send prompts to Claude through an API. Meridian handles the Claude sign-in and reports how much of the subscription's limits you've used. Gauges reads the active profile on that server. You don't need a Claude Code login on the computer running OpenCode.

## Enable it

In `~/.config/opencode/opencode.json` or `opencode.jsonc`, tell Gauges which of your providers go through Meridian. [Meridian's guide](https://github.com/rynfar/meridian/blob/main/docs/agents.md#opencode) points OpenCode's own `anthropic` provider at the proxy, so for most people it's that one:

```json
{
  "plugins": [
    {
      "package": "opencode-gauges",
      "options": { "meridian": ["anthropic"] }
    }
  ],
  "providers": {
    "anthropic": {
      "settings": { "baseURL": "http://127.0.0.1:3456/v1", "apiKey": "x" }
    }
  }
}
```

The object takes the place of `"opencode-gauges"` in `plugins`. Your other plugins, providers and models stay as they are.

Then select a model from that provider and open a session. The limits are in the sidebar and in the desktop cards, `/quota` shows them in a notification, and `/quota-now` asks for them again.

## A provider with another name

List the exact key under `providers`. For `team-proxy/claude-opus-5-6` that's `team-proxy`. For two servers, use a list like `["team-proxy", "lab"]`.

```json
{
  "plugins": [
    {
      "package": "opencode-gauges",
      "options": { "meridian": ["team-proxy"] }
    }
  ],
  "providers": {
    "team-proxy": {
      "name": "Claude through Meridian",
      "package": "@opencode/ai/providers/anthropic",
      "settings": {
        "baseURL": "https://meridian.example.com/v1",
        "apiKey": "{env:MERIDIAN_API_KEY}"
      },
      "models": {
        "claude-opus-5-6": {
          "name": "Claude Opus 5.6",
          "limit": { "context": 1000000, "output": 128000 }
        }
      }
    }
  }
}
```

HTTP works only on the same computer (`localhost`, `127.0.0.0/8` or `::1`). A remote server needs HTTPS.

## What Gauges reads

- Gauges uses the listed provider's `settings.baseURL` and `settings.apiKey`. Set `MERIDIAN_API_KEY` in the OpenCode server's environment for the example above. If your proxy accepts a placeholder, `"apiKey": "x"` also works. Protect shared servers with a real proxy key.
- Use the API base URL without embedded credentials, a query or a fragment. Gauges keeps any path prefix, adds `/v1` if needed and requests [`GET /v1/usage/quota`](https://github.com/rynfar/meridian/blob/main/MONITORING.md#usage-limits). It sends the proxy key in the authorization header and refuses redirects. It never forwards a saved Claude login.
- A `five_hour` bucket with `utilization: 0.42` means 42% used. Gauges shows five-hour, weekly and model-specific limits. It skips expired windows and missing percentages, and keeps genuine zeroes. If Meridian serves cached figures, the card's age reflects the oldest reading shown.
- With extra usage turned on, the card also says how much was spent on it. Claude can count the requests of a proxy there and not in the plan: then the plan's windows don't move, and that amount does.
- If the limits look wrong, check the active profile on Meridian. Sessions pinned to another profile or routed to another account can have different limits. After a profile change, use `/quota-now` to refresh. Gauges doesn't request the list of all profiles.
- If `/quota` reports a configuration problem, check the provider ID, `baseURL` or `apiKey` it names. For an HTTP error, confirm your reverse proxy serves the quota route as well as `/v1/messages`. If no limits appear, check that the ID is listed in `options.meridian`. Right after Meridian starts, and while Anthropic doesn't tell it the limits, the card says that there are no numbers yet, or keeps the last ones, and asks again by itself.
