# Changelog

What changed for the people who use the plugin. The rules for the numbers are in [AGENTS.md](AGENTS.md).

## Unreleased

## 0.8.0 (2027-01-02)

### Added

- See the active Claude profile's limits in `/quota` and the cards when you use [Meridian](https://github.com/Athanor-Lab/opencode-gauges/blob/master/docs/meridian.md), whatever you named the provider in OpenCode. With extra usage turned on, the card says how much was spent on it too. Thanks to [@eerokaan](https://github.com/eerokaan) ([#28](https://github.com/Athanor-Lab/opencode-gauges/pull/28)).

## 0.7.0 (2027-01-02)

### Added

- When Claude's limits can't be read, for example because the login has expired, they come from Claude's own replies. You don't have to do anything.

### Fixed

- A login of Claude that is refused before its time is renewed and tried again by itself.
- opencode-pitstop stops for ChatGPT's limits of a single model, such as the ones of GPT-5.3-Codex-Spark, only the agents that use that model. The cards are the same as before.
- It no longer stops anyone for a limit that has nothing to do with messages: NanoGPT's images, Copilot's completions and the tools of the GLM Coding Plan. The cards still show them. It needs opencode-pitstop 0.2.0.
- opencode-pitstop can tell you when a plan's limits can't be read, also if they never were. This needs its 0.2.0 too.
- When MiniMax, Mistral, OpenCode Go or another service refuses a key that worked before, the card says so and keeps the last numbers. Before, it went away.
- In the terminal, the Session card has the cost and the model's full name also when OpenCode was opened in another folder than the session's. Since 0.5.0 they were missing there.
- When two folders use the same provider ID for different servers, the limits follow the session's folder in both the terminal and desktop app. Thanks to [@eerokaan](https://github.com/eerokaan), who found it and fixed it ([#25](https://github.com/Athanor-Lab/opencode-gauges/pull/25)).
- A session whose folder was deleted still has its limits. In the desktop app they were missing.

## 0.6.1 (2027-01-01)

### Fixed

- In the desktop app, a new session has the Session and Activity cards from its first message. Before, they could stay away until you opened it again.

## 0.6.0 (2027-01-01)

### Added

- With [opencode-pitstop](https://github.com/Athanor-Lab/opencode-pitstop), the Activity card says why the work is stopped, at what time it resumes and in how long. Without it nothing changes.
- Other plugins can read the limits from `opencode-gauges/limits`, also where this plugin isn't loaded.

### Changed

- Every limit has its bar, also one for a single model that you haven't used yet.
- While OpenCode asks you something, the Activity card says "waiting for you" and stands still. Before, it looked busy.

### Fixed

- Installing the plugin downloads only the plugin. Before, npm also fetched about 300 packages that OpenCode already has, and security scanners listed their warnings under this one.
- In the desktop app, the limits stay up to date while a reply is on. Before, they changed only when it ended, so with opencode-pitstop the card could say 91% while the work was stopped at 98%.
- A choice of short or full token numbers holds in every folder at once. Before, a window in another folder could go back to the old one.

## 0.5.0 (2026-12-31)

### Added

- Click the Session card, or use `/quota-session`, to see everything about the session: what is left of the plan, how full the context is, what fills it, the last request and what each model used. It works in the terminal and in the desktop app.
- The plan in words: how much is left, when it resets and how much of the time is gone.

### Changed

- When Claude's login expires, Claude Code renews it by itself. Before, the card asked you to run `claude` once.
- The numbers' colors are clearer, and an effort that is only the model's default is left out.

### Fixed

- Without a network, the card no longer says that Claude's login has expired.
- With `CLAUDE_CONFIG_DIR` on macOS, Claude's login is found in the Keychain too.

## 0.4.0 (2026-12-31)

The first version on npm, with a new name: it was `opencode-claudesub-quotas`.

### Added

- The limits or credits of 40 providers, not only Claude's.
- The cards in the desktop app.
- `/quota-tokens` chooses between short and full token numbers.
- A mark on each bar shows how much of the limit's time is gone.

### Changed

- Each reply is priced with the model that wrote it.
