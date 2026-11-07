# Working on werk

@server/agent/instructions.md

## Before you change code

List the build-rule cards and follow every one of them. Read a card in full before you act on its rule.

```bash
werk search "how"
werk show how
```

A decision goes on the map, not in a file. Search the map before you decide a name, a boundary or a trade-off.

## Start werk in development

```bash
make dev
```

`make` with no target prints every target. Every task is a make target and stops on a Bun version other than the one in `.bun-version`.

## Checks

- `make lint`: Biome, then the subagent link check
- `make typecheck`: TypeScript in strict mode
- `make test`: unit tests
- `make test-coverage`: per-file coverage gate on the pure files
- `make e2e`: browser tests
- `make all`: every check in a fixed order
- `make fix`: apply the safe lint and format fixes

## Where the code lives

- `server/`: the command line, the map and the HTTP server
- `client/`: the browser client, built by Vite
- `test/` and `e2e/`: test support and browser tests
