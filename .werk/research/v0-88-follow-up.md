# Issues of the v0 run: the refused follow-ups v0/87 and v0/88

Checked 2026-12-26, about 19:10 local time, while the run is live. Nothing changed in `werk-v0`, its worktrees or the run.

## Result

- The file access hole that the draft suggests is **not real**. The two addresses in the draft serve nothing.
- One smaller gap exists: a map folder that is itself a symbolic link is followed (issue 1).
- The ticket check refused **two** follow-ups, `v0/87` and `v0/88` (issue 2). Their text is kept in local files only.

## Issue 1: the file access question

### What the draft says

The draft is "Fix the red checks of v0/42". The two `/shown/` lines in it are **passing** tests: `(pass) /shown/%2e%2e/secret.png is served nothing`. They are in the quote because the quote keeps the 15 lines before each red test. The red tests are two 15 s timeouts, not these lines.

`shown` is a folder that only the test file `core/program/src/map-file.test.ts` registers. The product registers one folder, `prototypes` (png, jpg, jpeg). The route is `core/program/src/map-file.ts`.

### How it was checked

A temporary copy of `werk-v0` main (`bac9f3ab`) ran `werk serve` on a free port. The "secrets" were marker files in the temporary folder. Requests went with `curl --path-as-is`. The test file also passes there (9 of 9).

### Requests that do not leave the folder (verified, all 404)

- `..` and `%2e%2e`, in lower and upper case. The URL parser removes them before the route runs.
- `%2f` and `%5c` in a path part, `%252e%252e` (double encoding), `%00`, `//etc/...`.
- `/shown/%2e%2e/secret.png` and `/shown/a%2f..%2f..%2fsecret.png`.
- A link **inside** `prototypes` that points outside, to a file or to a folder.
- `/assets/...` variants (the client file route). No built client was present, so this result is weak.

### The one request that does leave the folder (verified, 200)

When `.werk/prototypes` **itself** is a symbolic link to another folder, `/prototypes/secret.png` serves the file from that folder. Only `.png`, `.jpg` and `.jpeg` names work. `secret.txt` gets 404. The route takes the real path of the folder as the limit, so the link moves the limit.

### What an attacker needs

1. Put the link into the project's `.werk` folder. Local write access does it. A cloned repository that commits the link also does it (inferred: the map's ignore file ignores it, so the attacker must force the add).
2. The user runs `werk serve` in that project.
3. Know the port and the file names.
4. Send the request from this machine. Verified: the server listens on `127.0.0.1` only, a request to the LAN address fails, a foreign `Host` or `Origin` gets 403, and a read needs no token.

Who can do step 4:

- Another program or user account on the same machine can read the bytes (inferred from the loopback listen).
- A web page can send the request. Verified: a request with `Sec-Fetch-Site: cross-site` and no `Origin` gets 200. Inferred: the page can show the image, but cannot read its bytes, because the answer has no CORS header. Not checked: whether the browser blocks a public page from calling loopback.

The risk is low.

### Options (none done)

1. **Refuse a registered folder whose real path is outside the map folder.** A few lines and one test. Recommended.
2. Add `Cross-Origin-Resource-Policy: same-origin` to these answers, so another site cannot embed them.
3. Add tests that send the addresses over HTTP. The current tests call the function with raw text, which a real request never gives for `..`.
4. Do nothing. The write access in step 1 gives an attacker much more than this.

Not checked: the development mode, where Vite serves client files.

## Issue 2: a refused follow-up is easy to lose

### What happened

```
werk: follow-up v0/87 of v0/37 stays off the board: no-file-paths: names file paths: /shown/%2e%2e/secret.png (line 53), /shown/a%2f..%2f..%2fsecret.png (line 54)
werk: follow-up v0/88 of v0/42 stays off the board: no-file-paths: names file paths: /shown/%2e%2e/secret.png (line 31), /shown/a%2f..%2f..%2fsecret.png (line 32)
```

Both are in `.werk/board-spawn/build-v0.err`.

### Why the check refused (verified by running the two functions)

The refusal is a false result. These are web addresses inside test names.

- The check (`filePaths` in `src/ticket.ts`) skips a token only when it starts with a scheme or `www.`. An address that starts with `/` and ends in `.png` counts as a file path.
- The step that shortens paths before the check (`bareFileNames` in `src/follow-up.ts`) does not match a token with `%`. So it leaves these two, and the check then refuses them. It shortens the other test names, for example `/shown/a/note.md` to `note.md`.
- The decided card `#plan-ticket-checks` allows a path inside a fenced block labelled `stack`. The code has no such exception, and the follow-up writes its quote in a block with no label.

One command output line can therefore remove a whole follow-up.

### Where the text is

- `.werk/tickets/v0/87.md` and `.werk/tickets/v0/88.md`, complete. The reason is in `.werk/tickets/v0/checks.json`.
- Git ignores `.werk/tickets/`, so the files exist in this workspace only.
- The board has no record of either ticket. The only board trace is `failedChecks: ["make test"]` on the merge records of `v0/37` and `v0/42`.
- Inferred from the code: a new plan of `v0` reserves only numbers that the board knows. It can overwrite or delete these two files.
- The full check output is in `.werk/runs/v0-42-1798298795614/merge-44617-0.txt` and `.werk/runs/v0-37-1798293988128/merge-44282-0.txt`.

### What the lost tickets hold

| Ticket | Red check | Tracked elsewhere |
| --- | --- | --- |
| `v0/87` | `make test` of `v0/37` was killed at the 300 s limit | Yes: the test time risk in `overnight-findings.md` |
| `v0/88` | `a reopen and a confirm > marks the next hop` timed out at 15 s | Yes: `v0/86` |
| `v0/88` | `a ticket whose merge fails ten times in a row is blocked` timed out at 15 s | **No.** No other ticket file names it |

The load is the probable cause of both timeouts (inferred).

### Options (none done)

1. **Make the follow-up quote its output in a `stack` block, and make the check skip that block.** This is what `#plan-ticket-checks` says. Recommended.
2. Let the check skip a token that starts with `/` and holds `%`. It is a small change, but the next quoted address without `%` fails the same way.
3. Put a refused follow-up on the board as parked, with the reason, so that a person sees it.
4. For this run only: remove the two address lines from `v0/88.md` and place the ticket. Or wait, and check the second timeout after the run.

## Also seen

- `werk-v0` main did not start at `9ec137bf` (two exports of `ticketOperation` after the merge of `v0/35`). `bac9f3ab` repairs it.
- The first test server took the `WERK_DEV` setting of the agent session. With `--port 0`, each request for an unknown address then repeated without end, and Bun 1.4.1 crashed one time. The cause is not established. Without `WERK_DEV` this does not occur.
- The temporary folder `/tmp/werk-v0-88.RlRN5E` is still there, with the probe script `scripts/probe.sh` and its output `probe.out`. All processes that it started are stopped.
