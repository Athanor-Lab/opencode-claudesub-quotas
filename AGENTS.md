# Rules for this repository

## Versions

A version is `major.minor.micro`. What changed since the last release decides which number goes up:

- **Micro** (`0.5.0` to `0.5.1`): the smallest things. A small fix, a color, a space, a word in the interface.
- **Minor** (`0.5.0` to `0.6.0`): an update that adds something, even if it's little. A command, a setting, a provider, a new part of a window.
- **Major** (`0.5.0` to `1.0.0`): a big update, or one that makes people change their setup, such as a renamed setting or a removed command.

The biggest change counts for the whole release, and the numbers after it go back to 0. Changes to only the docs or the tests don't need a release.

The number goes up when a release is made, not at every commit.

## Changes

- `master` only takes pull requests, and only when the tests pass on Linux and macOS.
- When people who use the plugin will notice a change, add a line to `Unreleased` in `CHANGELOG.md`, written for them.
- `gui/init.js` is built: run `bun run build:gui` after changing what it uses.
- Pin every GitHub Action to a commit, with its version in a comment.

## Releases

Releases are few, and each one is worth updating for. A change is merged when it's ready and waits under `Unreleased`, until there are several: more than one fix, and better with more than one contribution from outside. Nothing is released for a single change, except for a security problem or something that stops the plugin from working.

1. In a pull request, write the number in `package.json` and `gui/plugin.toml`, and turn `Unreleased` in `CHANGELOG.md` into `## 0.5.1 (2027-01-15)` with a new empty `Unreleased` above it.
2. Once it's merged, tag that commit on `master` as `v0.5.1` and push the tag.

GitHub runs the tests again, publishes on npm and writes the release notes from the changelog. A version that's already on npm can't be replaced: fix it with the next one.
