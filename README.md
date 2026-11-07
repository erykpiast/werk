# werk

werk is a decision map for building software with agents. People and agents record each decision as a card with a reason, link the cards, and talk to a live agent that changes the map in the same turn.

## Install

Install the Bun version in `.bun-version`, then the locked packages:

```bash
curl -fsSL https://bun.sh/install | bash -s "bun-v$(cat .bun-version)"
make install
```

## Start

```bash
make dev
```

To serve the map of the current folder, run `werk serve`. It creates a map when the folder has none. Run `make` to list every task.
