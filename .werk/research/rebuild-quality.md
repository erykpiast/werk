# Did the rebuild bring the quality up?

Compared: the prototype working tree (with uncommitted changes) and `werk-v0` at `6a4f17f6`. Date: 31 December.

## Verdict

**Yes for code structure, types, data safety and tests. No for speed, size and several operation qualities. v0 cannot replace the prototype yet.**

- The large gains are real and measured. The strict type errors go from 3,161 to 0. The highest function complexity goes from at least 255 to 88.
- v0 is slower at scale. One card opens in 980 ms against 11 ms at 2,000 cards.
- v0 is larger. It has about 15% more product code than the matching part of the prototype.
- v0 cannot read your map. It rejects all 5,074 lines of the prototype log.
- Judgement, not measured: what a check enforced got better. What no check measured did not.

## Scorecard

"Better" means v0 is better than the prototype.

| Dimension | Result | Key number or evidence (prototype → v0) | Confidence |
|---|---|---|---|
| Complexity and module size | Better | Functions over complexity 30: 66 → 18. Files over 1,000 lines: 13 → 3 | High |
| Types and lint | Better | Strict type errors: 3,161 → 0. `any`: 122 → 0. `!`: 189 → 0 | High |
| Dependency direction | Better | Largest import cycle: 28 files → 7. A check enforces the direction | High |
| Simplicity, code size | Worse | About 40k code lines → 46k for the same scope. 208 files → 546 | Medium |
| Tests and testability | Better | Own-test gate: 101 files → 319. Browser tests: 80 → 203 | High |
| Test process hygiene | Worse | v0 tests leave endless loops. 8 loops run since 29 December | High |
| Log safety | Better | Concurrent writes and a torn line break the prototype, not v0 | High |
| Pipeline crash recovery | Better | A build survives `kill -9` of the loop. A second loop is refused | High |
| Chat failure handling | Better, not all | Better text and clean-up. Message loss on `kill -9` is the same | Medium |
| Security | Better, one new hole | Path traversal fixed. `/files/` serves project files with no token | High |
| Speed and scale | Worse | 1.1x to 6x slower commands. Card open 11 ms → 980 ms | High |
| Memory | Worse | Server 143 MB → 290 MB on a large map | Medium |
| Logs and diagnosis | Worse | No run log. Agent crashes are not in the server log | Medium |
| Extensibility | Mostly better | New HTTP call, event or view: better. New build gate: worse | Medium |
| Accessibility and theme | Better | Low-contrast texts: 28 of 76 → 0. Light theme added (automated check only) | Medium |
| Dependencies | Worse | Runtime packages: 0 → 10. `node_modules`: 167 MB → 293 MB | High |
| Documentation links | Better | Card ids in comments that point to no card: 50 of 408 → 0 of 656 | High |
| CI (continuous integration) | Better on paper | v0 has a workflow. The repository has no remote, so it never ran | High |
| Migration of old data | Missing | No importer found | High |

## Details

### Size, like for like

Both codebases were formatted again at width 100. The prototype uses width 140, so raw counts favour it.

| Code lines, no blanks and no comments | Prototype | v0 |
|---|---:|---:|
| Product, all | 47,648 | 45,854 |
| Product, outside v0 scope (diagram, graph, Measure, replay, more) | at least 7,692 | 0 |
| Product, in scope | at most 40,000 | 45,854 |
| Unit tests | 40,194 | 42,619 |
| Browser tests | 2,508 | 7,208 |

- The in-scope number for the prototype is high. `cli.ts`, `server.ts` and `app.js` still hold code for features that v0 does not have.
- v0 moves styles from CSS into components. CSS goes from 1,837 lines to 266.
- About 4,700 v0 lines are imports. The prototype has about 2,000.
- The extra code pays for ports, adapters, packages and the protocol between the command line and the server.

### Maintainability

| Measure | Prototype | v0 |
|---|---:|---:|
| Median file length | 144 | 59 |
| Code in files over 500 lines | 52% | 19% |
| Functions over cognitive complexity 15 | 170 (in scope) | 114 |
| Highest complexity (the tool stops at 255) | 255 | 88 |
| Functions over 200 lines | 18 | 16 |
| Duplicated code, 6-line blocks | 2.1% | 0.8% |
| Synchronous file or process calls | 391 | 13 |
| Files that read the environment | 19 | 9 |

- Long functions did not go away. `pipeline/worker/src/build.ts` has a 741-line function. `core/map/logic/src/operations.ts` is 1,483 lines. `chat/server/src/conversation.ts` is mostly one closure.
- More files mean more places to read for one change. A new card field needs 10 to 15 files on both sides (traced, not tried).
- A new build gate is harder in v0. The prototype has a list of gates. v0 has a fixed union type and a fixed order in `onePass`.

### Tests and checks

| Measure | Prototype | v0 |
|---|---|---|
| Unit tests | 2,673 | 2,844 |
| Full unit run, 4 workers | 206 to 222 s | 162 to 172 s |
| Full runs green | 0 of 3 | 3 of 3 |
| Browser tests (one run) | 80 pass, 87 s, 1 worker | 203 pass, 107 s, 4 workers |
| Line coverage, whole suite | 90.9% | 97.1% |
| Type check and lint time | 1 s and 1 s | 2 s and 2 s |

- The coverage numbers are not fully comparable. The prototype runs much code in child processes, which coverage does not see.
- Prototype, one test fails now. The scan for test time limits reads a regular expression in `src/run.test.ts` wrong. v0 uses a lint plugin for this rule.
- Prototype tests are not hermetic. In a copy without its own `.werk` files, 39 more tests fail.
- v0 test waits have no time limit. `gates()` in `pipeline/cli/src/run-project.test.ts` starts a shell loop, and `until()` never stops. When the runner kills a test, the loop stays. Each old loop has used 26 to 29 minutes of processor time.
- v0 code also left one `pipeline-plan` process (PID 17263) from a build folder. I did not find why it does not exit.

### Reliability

Faults in the prototype that v0 does not have:

1. **Concurrent writes are lost.** Four parallel `add` calls with one id on your real log: all four report success, in 3 of 3 trials. Your real logs already hold duplicate sequence numbers.
2. **A torn last line stops everything.** Commands fail, the page is blank, and the banner says the server is not reachable.
3. **Two run loops can start at the same moment.** Both merge.
4. **Bad agent output can hang a chat turn.** An output line `null` does it.
5. **`SIGTERM` leaves agent subprocesses alive.**

Faults in v0:

1. **It writes over a read-only log** and changes the file mode to writable. It also turns a symlinked log into a normal file.
2. **An unwritable chat folder loses messages.** The page shows the message. Nothing reaches the disk.
3. **Each write rewrites the whole log.** The cost grows with the log: 2 ms at 1 MB, 22 ms at 20 MB.
4. **24 parallel commands with no server start 24 server processes.** One stays.

Faults in both: `kill -9` of the server loses queued chat messages with no notice. `kill -9` of the run loop during a merge leaves the check running. Neither side calls `fsync`. A hung agent has no watchdog that I saw.

About 390 `kill -9` signals on v0 servers during writes lost no confirmed write. The prototype also lost none in 80 kills.

### Security

| Item | Prototype | v0 |
|---|---|---|
| Local address, host check, token | Yes | Yes |
| Conversation name in a path | Not checked, reads another folder | Checked |
| Request size limit | None for JSON. 300 MB takes memory to 958 MB | Limit |
| Agent commands that run with no question | Includes `curl` and web fetch | Narrower, but still runs code |
| Project files over HTTP | Not served | All non-hidden files, no token |
| Frame protection headers | None | None |

The v0 file route is a real new risk. `GET /files/credentials.json` returns the file. A request that looks like a script load from another site also gets `.js` files. Hidden files such as `.env` are refused. I did not try the attack in a real browser.

### Speed

The prototype log was converted to equal maps for both sides. Times are medians on a 10-core Mac with other work running.

| Operation | 1,021 cards | 4,078 cards |
|---|---|---|
| Show one card (ms) | 60 → 128 | 286 → 1,130 |
| Add one card (ms) | 61 → 92 | 290 → 513 |
| Server start to first answer (ms) | 152 → 507 | 375 → 2,062 |

| In the browser, at 500 / 1,000 / 2,000 cards | Prototype | v0 |
|---|---|---|
| First load, MB | 2.5 / 4.4 / 8.1 | 1.9 / 2.7 / 2.8 or more |
| Cards visible, ms | 47 / 81 / 200 | 76 / 132 / 1,180 |
| Open a card, ms | 9 / 10 / 11 | 80 / 147 / 980 |
| One write until visible, ms | 198 / 287 / 541 | 197 / 393 / 1,045 |

Causes in v0:

1. Each read replays the whole log. The card `#map-fold-replay` decides this.
2. A dependency check copies all links for each open card (`core/map/logic/src/waiting.ts`). The cost grows with the square of the map size.
3. A card move reads the whole map index again.
4. Commands go through a server process.

v0 records no fold times (`#v0-no-fold-time`), so nothing warns you about this.

### Operation

- v0 has no file log for a run. Worker errors go to the server's output. When a command started that server, they are lost.
- `--budget` in v0 counts builds only. The prototype also counts held-out steps and the monitor.
- Neither side has a health route.
- When the server stops, v0 page navigation shows an error. The prototype keeps browsing.

### Documentation and repository

- v0 has a short README with install steps. Install, build and smoke test worked on a copy.
- The prototype instructions say `node src/cli.ts serve`. This fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. `bun src/cli.ts serve` works.
- The prototype repository tracks 39,847 files under `.werk`. v0 has none. v0 has one stray empty file, `@192.168.0.1:`.
- One card changed after the build. `#build-test-limit-load` now says 15 s at any load. v0 still raises the limit with the load.

## Worse or missing, ranked

Do now:

1. **No way to move your map to v0.** You cannot switch without it. No card asked for it, as far as I searched.
2. **Slow at scale.** Your map has about 1,000 cards now.
3. **Project files readable with no token.**
4. **Silent data problems:** lost chat messages and a read-only log that v0 writes over.
5. **Leaking test loops.** They use processor time for days and can slow the next run.

Later:

1. No run log, no agent error in the server log, a partial budget count.
2. More code and more files for the same scope.
3. Very long functions in the builder, the map operations and the chat.
4. No list of build gates.
5. CI never ran, and nothing ran on Linux.

## Changes to the pipeline for a next build

The graders look at one ticket diff at a time. Problems that grow across tickets pass them.

Do now:

1. **Add speed limits as checks.** Use a fixed map of 2,000 cards. Limit card open, first load, one write and server start.
2. **Fail a test run that leaves a process.** Require a time limit on each wait in a test. Make the sweep also find processes by their working folder.
3. **Add complexity, function length and file length rules to lint.** Biome has the first two.
4. **Add a whole-product audit step at the end of a run.** It probes security, failure cases and speed, and files tickets.
5. **State data needs as cards:** read the old log, keep file modes and links, never drop a message.

Later:

1. Require a log line in a file for each failed agent, worker and loop.
2. Run the checks on a remote machine before the run reports success.
3. Count all steps in the budget and the cost record.
4. Make build gates a registry, as `#how-arch-registry` does for features.

## Was it worth 1,500 USD?

- **You got:** a much cleaner base, real boundaries, safer writes, better crash recovery and a stronger test gate.
- **You did not get:** a faster, smaller or ready product.
- **I cannot say** that the same money spent on changes to the prototype gives less. I did not test that.
- Judgement: the top prototype faults (write lock, torn line, path check) are small fixes. The structure and types are not.

## Method and limits

- All experiments ran on copies in `/tmp/rq-audit`. I changed only this report.
- Four sub-audits covered the store, the server and chat, the pipeline, and the web page. I repeated the main claims: lost writes, torn line, file route, frame headers, read-only log, leaked loops, gate list and budget. The other faults come from the sub-audits' own reproductions.
- "From code reading only": no run log, the budget count, the gate change.
- One sub-audit had a shell command that wrote a test file denied by a safety check. It wrote the same file with the file tool.
- A fake agent replaced `claude` in each test.
- Not measured: real agent sessions, long chats, power loss, Linux, Firefox, Safari, screen readers, a slow network, the board with many tickets, dependency security advisories, flakiness over many runs.
- The machine ran on battery with load 5 to 27. Treat times as ratios, not as exact values.
- Disk left in `/tmp/rq-audit`: 1.0 GB (part of it is shared with the package cache). Tests can also leave folders in `$TMPDIR`. I deleted nothing.
- The old leaked processes (8 loops and PID 17263) still run. I did not stop them, because I did not start them.

Scripts and logs: `/tmp/rq-audit` (`store/`, `server/`, `pipeline/`, `web/`).
