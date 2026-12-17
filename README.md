# werk

werk is a decision map for software work. People and agents record each decision as a card in a map,
and the map is an append-only log that a local server serves.

## Install

1. Install the Bun version in `.bun-version`: `curl -fsSL https://bun.sh/install | bash -s bun-v$(cat .bun-version)`
2. Install the packages: `make deps`

## Start

Run `make dev` to start werk with hot reload. In a folder with a map, or in an empty folder that gets one,
`bun core/program/src/cli.ts serve` starts the server. `make` lists every task.
