# Security

This plugin reads the sign-ins that you saved in OpenCode and in Claude Code, so a problem here matters.

## Report a problem

Please don't open a public issue. [Report it privately](https://github.com/Athanor-Lab/opencode-gauges/security/advisories/new) and say what happens, how to repeat it and which version you have. Leave out your keys and tokens.

You get an answer on the same page. When the problem is confirmed, the fix comes out in a new version and the report is published with your name, if you want it there.

## Versions

Only the [latest version on npm](https://www.npmjs.com/package/opencode-gauges) gets fixes.

## What the plugin promises

- A saved sign-in is sent only to the provider it belongs to, over HTTPS, and never follows a redirect.
- For a provider you list under `meridian`, Gauges uses only the proxy key configured with its URL. It requires HTTPS except on loopback (`localhost`, `127.0.0.0/8` or `::1`) and refuses redirects there too.
- Sign-ins are never written, logged or shown. The files the plugin keeps have limits and settings, without keys.
- Claude's login is only read. When it expires, Claude Code itself renews it.

Anything that breaks one of these is a security problem. [How the limits are read](docs/providers.md) has the details.
