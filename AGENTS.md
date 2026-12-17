# Working on werk v0

- Start werk in development: `make dev`. `make` lists every task.
- Every check is a make target: `make lint`, `make typecheck`, `make test`, `make test-coverage`, `make e2e` (the browser tests, which need `bunx playwright install chromium` once), and `make check` for all of them in order. `make fix` applies the safe lint and format fixes.
- The server and the command line are in `core/`. The client code goes in its own folder beside it when the client exists.
- A decision goes on the map, not in a file or a comment. This repository holds no map. Card ids in code and here refer to the planning map.
- The build rules are the cards under `how` in the planning map. Before you change code, list them with `werk show how` and follow every one. They are not copied here.

@core/program/agents/instructions.md
