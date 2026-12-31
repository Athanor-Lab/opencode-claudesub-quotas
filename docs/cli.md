# Outside OpenCode

Shows the Claude plan outside OpenCode. Run `bun link` once in the cloned folder to get the `quota-panel` command:

```sh
quota-panel                            # once
quota-panel --desktop                  # with a box around it
quota-panel --watch                    # keeps refreshing, every 90 seconds
quota-panel --watch --interval 30000   # every 30 seconds
quota-panel --help
```

`--interval` takes any positive number of milliseconds. While Anthropic says to wait, no request is sent, however short the interval is. The exit code is 1 when the limits can't be read and 2 when an option is wrong. Without `bun link`, use `bun run src/cli.ts` with the same options.
