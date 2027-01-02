# Claude limits through Meridian

[Meridian](https://github.com/rynfar/meridian) lets OpenCode send prompts to Claude through an API. Meridian handles the Claude sign-in and reports how much of the subscription's limits you've used. Gauges reads the active profile on that server. You don't need a Claude Code login on the computer running OpenCode.

## Enable it

In `~/.config/opencode/opencode.json` or `opencode.jsonc`, replace just the `"opencode-gauges"` entry in `plugins` with:

```json
{
  "package": "opencode-gauges",
  "options": { "meridian": ["team-proxy"] }
}
```

Use the exact key under `providers`. For `team-proxy/claude-opus-5-6`, that's `team-proxy`. The display name, model names and hostname can be anything. For two servers, use a list like `["team-proxy", "lab"]`. Leave your other plugins and model settings in place.

If Meridian runs on the same machine as the OpenCode server, its default `baseURL` is `http://127.0.0.1:3456/v1`. HTTP works only on loopback (`localhost`, `127.0.0.0/8` or `::1`). For a remote server, use HTTPS as in the example below.

In `/models`, select a model from that provider and open a session. Run `/quota-now` to fetch the limits, then `/quota` to show the last reading. The same limits appear in the sidebar and desktop cards. Both models below share the active profile's windows. Switching to the unrelated `local-models` provider stops showing Meridian's limits.

## Example with two providers

This example shows where the option goes in a larger [OpenCode V2 configuration](https://opencode.ai/docs/config/). The other plugins and the CodeGraph MCP server are optional. Replace the example URLs and check the model IDs, limits and efforts your server offers at `/v1/models`.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "superpowers@git+https://github.com/obra/superpowers.git",
    "opencode-pitstop",
    {
      "package": "opencode-gauges",
      "options": { "meridian": ["team-proxy"] }
    }
  ],
  "providers": {
    "local-models": {
      "name": "Local models",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://llamacpp.example.com/v1" },
      "models": {
        "Qwen4-35B-A3B": {
          "name": "Qwen4-35B-A3B",
          "limit": { "context": 262144, "input": 229376, "output": 32768 },
          "capabilities": { "tools": true, "input": ["text", "image"], "output": ["text"] }
        }
      }
    },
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
          "limit": { "context": 1000000, "output": 128000 },
          "capabilities": {
            "tools": true, "reasoning": { "supported": true },
            "input": ["text", "image"], "output": ["text"]
          },
          "body": { "thinking": { "type": "adaptive" }, "output_config": { "effort": "xhigh" } },
          "variants": [
            { "id": "low", "body": { "output_config": { "effort": "low" } } },
            { "id": "medium", "body": { "output_config": { "effort": "medium" } } },
            { "id": "high", "body": { "output_config": { "effort": "high" } } },
            { "id": "xhigh", "body": { "output_config": { "effort": "xhigh" } } },
            { "id": "max", "body": { "output_config": { "effort": "max" } } }
          ]
        },
        "claude-fable-5-2": {
          "name": "Claude Fable 5.2",
          "limit": { "context": 1000000, "output": 128000 },
          "capabilities": {
            "tools": true, "reasoning": { "supported": true },
            "input": ["text", "image"], "output": ["text"]
          },
          "body": { "thinking": { "type": "adaptive" }, "output_config": { "effort": "xhigh" } },
          "variants": [
            { "id": "low", "body": { "output_config": { "effort": "low" } } },
            { "id": "medium", "body": { "output_config": { "effort": "medium" } } },
            { "id": "high", "body": { "output_config": { "effort": "high" } } },
            { "id": "xhigh", "body": { "output_config": { "effort": "xhigh" } } },
            { "id": "max", "body": { "output_config": { "effort": "max" } } }
          ]
        }
      }
    }
  },
  "mcp": {
    "servers": {
      "codegraph": {
        "type": "local",
        "command": ["codegraph", "serve", "--mcp"],
        "disabled": false,
        "codemode": false
      }
    }
  }
}
```

## What Gauges reads

- Gauges uses the listed provider's `settings.baseURL` and `settings.apiKey`. Set `MERIDIAN_API_KEY` in the OpenCode server's environment for the example above. If your proxy accepts a placeholder, `"apiKey": "x"` also works. Protect shared servers with a real proxy key.
- Use the API base URL without embedded credentials, a query or a fragment. Gauges keeps any path prefix, adds `/v1` if needed and requests [`GET /v1/usage/quota`](https://github.com/rynfar/meridian/blob/main/MONITORING.md#usage-limits). It sends the proxy key in the authorization header and refuses redirects. It never forwards a saved Claude login.
- A `five_hour` bucket with `utilization: 0.42` means 42% used. Gauges shows five-hour, weekly and model-specific limits. It skips expired windows and missing percentages, and keeps genuine zeroes. If Meridian serves cached figures, the card's age reflects the oldest reading shown.
- If the limits look wrong, check the active profile on Meridian. Sessions pinned to another profile or routed to another account can have different limits. After a profile change, use `/quota-now` to refresh. Gauges doesn't request the list of all profiles.
- If `/quota` reports a configuration problem, check the provider ID, `baseURL` or `apiKey` it names. For an HTTP error, confirm your reverse proxy serves the quota route as well as `/v1/messages`. If no limits appear, check that the ID is listed in `options.meridian`. Meridian can also return an empty `buckets` list before it has seen any usage.
