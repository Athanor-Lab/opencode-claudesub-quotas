# Rules for this repository

## Versions

A version is `major.minor.micro`. What changed since the last release decides which number goes up:

- **Micro** (`0.5.0` to `0.5.1`): the smallest things. A small fix, a color, a space, a word in the interface.
- **Minor** (`0.5.0` to `0.6.0`): an update that adds something, even if it's little. A command, a setting, a provider, a new part of a window.
- **Major** (`0.5.0` to `1.0.0`): a big update, or one that makes people change their setup, such as a renamed setting or a removed command.

The biggest change counts for the whole release, and the numbers after it go back to 0. Changes to only the docs or the tests don't need a release.

The number goes up when a release is made, not at every commit. Write it in both `package.json` and `gui/plugin.toml`, and tag the released commit as `v0.5.1`.
