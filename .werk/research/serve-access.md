# Who can call `werk serve`

Date: 2026-12-26. Card: #proj-serve-trust.

## Result

The report was correct. The fix is in the code. The running server applies part of it now.
Restart the server to apply all of it.

## Confirmed before the fix

| Test | Result |
| --- | --- |
| Listen address of the running server, port 4000 | `*:4000`, all interfaces |
| `GET /api/projects` through the network address `192.168.0.233` | 200 |
| Host names `evil.example`, `werk.attacker.test`, the network address | all 200 |
| `POST /api/chat` on a temporary server: network address, foreign `Host`, foreign `Origin`, no token | 200, and the text reached the agent (a fake agent) |
| macOS firewall | off (`socketfilterfw --getglobalstate`, no elevated rights) |

The server had no token at all. A page from another web site could also send that `POST`.
The server keeps no request log. It is not possible to know if another caller used this.

## Fix

1. The server listens on `127.0.0.1` only.
2. Each start makes a random token. The served page holds it in a meta tag.
3. Each request that is not `GET` or `HEAD` needs the token in the `x-werk-token` header.
4. Each request needs a loopback `Host` name: `localhost`, `127.0.0.1` or `[::1]`.
5. Two more checks, which the card does not ask for:
   - the caller's address must be a loopback address;
   - a change with an `Origin` header must come from the server's own origin.
6. `serve.lock` holds the token, with file mode 0600. `werk serve` reads it there when it adds
   a folder to a running server. It reads the page if no lock has the token.
7. The page reads a new token after a restart, and sends the refused change again.

The checks are in `src/serve-guard.ts`. `src/server.ts` runs them before routing.

## State of the running server (no restart)

The hot reload applied the checks. Read-only tests on port 4000:

- network address: 403
- foreign `Host`: 403
- `localhost` and `[::1]`: 200

Still open until a restart:

- The socket still listens on all interfaces. Another machine can connect, and gets 403.
- The server has no token. The `Origin` check stops other web sites in a browser. A program on
  this computer can still send changes.

To restart: stop `npm run dev`, then start it again.

A tab that stayed connected has the new client code. It continues to work after the restart.
If a tab refuses a change after the restart, reload it.

## Tests

| Run | Result |
| --- | --- |
| New tests: `serve-guard` (8), `serve-access` (4), browser spec (1) | pass |
| `bun test`, all files | 2154 pass, 4 fail |
| Playwright, all specs | 58 pass, 3 fail |
| `tsc --noEmit`, `biome lint` on the changed files | pass |
| Line coverage of `src/serve-guard.ts` | 100% |

The failures are not from this change:

- 3 browser tests in `e2e/board.spec.ts` fail the same way without the change.
- `no test sets a time limit of its own` names lines in `replay-run.test.ts` and `run.test.ts`.
- The ticket watch test and the tier and G2 test fail without the change too.
- `returns at once and leaves a detached loop` failed one time in the full run. It passes alone.

A test of the change from old code to new code used a temporary server with hot reload. A page
left open continued to send messages at each step. A page that never reloaded got 403 after
the restart, until a reload.

## Limits of the card's design

- Each program or user on this computer can get the served page, and the token in it. The token
  stops other web sites. It does not stop local programs. The card's text for the rejected
  option `proj-serve-trust:opt1` says that the token stops them. That is not correct.
- A `GET` needs no token. The first `GET` for a listed project opens that project, and the
  server then starts to deliver its queued map requests.

## Also found (not changed)

- Plain `werk serve` (without `WERK_DEV=1`) does not apply a hot reload. The reloaded command
  line hands its folder to its own server and keeps the old handlers. `npm run dev` is not
  affected.
- An older checkout's `werk serve` cannot add a folder to a restarted new server. It has no
  token and gets 403.
- Other checkouts of werk keep the old behaviour until they get this change.
