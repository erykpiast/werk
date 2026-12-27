# Overnight run v0: watcher findings

Times are local (CET). Run log times in pipeline.jsonl are UTC (CET - 1h).

## Start

- 04:59 Watch starts. `caffeinate -is` runs in the background.
- 05:00 Run started from the map: `werk plan v0 && werk run v0 --wait` (pid 45145, detached process group). Plan run id 42030. Output in `.werk/board-spawn/build-v0.out` and `.err`.
- Target: `/Users/eryk.napierala/Projects/werk-v0`.
- Old processes from an earlier build remain (pids 29718, 43123, fake `claude` in a temp worktree, 8 days old). They are not part of this run. I did not touch them.
- `.werk/research/overnight-watch.md` did not exist at the start.

## Log
- 05:05 Spec writer ok (5 min, $5.87). Ticket writer runs.
- 05:12 Watcher got the brief `.werk/research/overnight-watch.md`. It uses the loop check of section 2.2 (`/tmp/werk-watch/watch.sh`). `caffeinate -is -t 6600` runs in the background; the watcher starts it again before it ends.
- 05:20 Plan ended ok after about 20 min: 82 tickets (`v0/01` to `v0/82`), no archived ticket.
- 05:20 Run loop started (pid 65212), tier `feature`. `v0/01` builds. The other 81 tickets wait on `v0/01`, so a parked `v0/01` stops the whole run.

## Open points for the morning

- Plan `plan.ended` detail lists many "uses what ticket N builds, but a blocked_by would fail the plan's shape check, so it is not added" warnings (chain limit 6, and no ticket may hold back more than half). Builders can meet a missing part. Also: tickets 61 and 81 still conflict after the review rewrite (81 and the stop command of 61).
- 05:57 `v0/01` done (pass 3 green; pass 1 failed on the judge, pass 2 on a check). 3 tickets build (`v0/02`, `v0/03`, `v0/04`). No action.
- 06:35 Done: `v0/01`, `v0/04`. Building: `v0/02`, `v0/03`, `v0/05`. `v0/03` had one free conflict pass. No action.
- 06:35 Question from `v0/02` (cause `spec-gap`): "Who sets up the hosted repository and the required check that stops a red pull request from merging?" The target has no remote, so no code can satisfy that step. Watch: if `v0/02` repeats this cause or parks, its dependents wait.
- 07:01 Done 7 of 82. Building 3, ready 3. No stall, no loop. The first `caffeinate` window ended; the second runs.
- 07:18 Loop check fired: `v0/06` had 3 conflict causes. Each conflict comes from different work that merged during its build (free passes, stop limit is 10 in a row). Not a loop. Its second build started at 07:15. No action.
- 08:16 Done 12 of 82. Stats: {   builds: 17,   cost: "109.3",   merged: 12,   mergeRed: 5,   passes: 33,   green: 17,   conflictPasses: 10, } . Merge conflicts are frequent with 3 parallel builds. They cost time, not passes. No action.
- 09:00 Done 15 of 82. Loop check fired for `v0/15` conflicts (different merged work each time, free passes). Not a loop. No action. New `caffeinate` window.
- 10:04 Done 18 of 82, ready 11. Stats: {"builds":24,"cost":151.6,"merged":18,"mergeRed":6,"passes":49,"green":24,"conflictPasses":14,"causes":{"builder-error":5,"spec-gap":4,"false-finding":3,"conflict":17}}
- 10:57 Done 22 of 82. No stall, no loop, no park. Rate about 4 tickets per hour since 05:20, so the run can need about 15 more hours. New `caffeinate` window.
- 11:17 Done 23. `v0/21` pass 1 reached the 40 min session cap, passes 2 and 3 conflicted, pass 4 `make test` reached the 300 s check limit (load 8 to 10). Pass 5 runs. No action. If check time limits repeat, a restart with `--check-timeout 600` is an option.

### For the user: two orphan processes take two CPU cores

PIDs 29718 and 43123 are test `claude` processes from the earlier `v0/50` build (8 days old, parent 1, about 97% CPU each). They are not part of this run and not mine, so I did not stop them. They add load and make check time limits more likely. To stop them: `kill 29718 43123`.
- 12:47 Done 27 of 82 (ready 17, blocked 38). Build cost so far $219. No parked ticket. All 35 builds ended green. About $8 per ticket, so the whole run can reach about $700 (no `--budget` is set).
- 13:10 The two orphan processes (29718, 43123) are stopped on the user's request. Details, cause and 4 more idle leftovers: `.werk/research/orphan-processes.md`.
- 13:18 Four idle `werk serve` leftovers (37281, 61134, 62412, 80829; held-out runs of `v0/02`) are stopped on the user's approval. Details and cause: `.werk/research/orphan-processes.md`.
- 14:00 Done 30 of 82. No park, no stall. Conflicts continue (free passes).
- 15:31 Done 35 of 82. No park, no stall.
- 16:08 Done 35 since 15:21 (`v0/38`, `v0/40`, `v0/41` build, each still active). Load average 31 on 10 cores.
- 16:08 Third orphan process: PID 90160, a `bun test` worker from a merge check of this run (folder `werk-merge-wt-kMZ6OM`, parent 1, 52 min old, about 90% CPU). A check left it behind. I did not stop it (not my process). Possible werk bug: a check that ends does not kill all its test workers. To stop all three: `kill 29718 43123 90160`.

## Risk: the test suite grows toward the 300 s check limit

- 16:45 `make test` took a median of 29 s at 06:00 and 180 s at 16:00. The check limit is 300 s. 46 tickets remain, so the suite can pass the limit before the run ends.
- When the limit kills `make test`, its `bun test` workers stay alive (PID 41236, and 90160 from an earlier check). They spin and add load, which makes the next timeout more likely. This is a werk bug: the kill does not reach all test processes.
- Kills so far (local time): 07:26, 08:27, 11:15, 13:22, 15:20, 16:36.
- Plan: no action while passes still finish. If kills repeat often, stop the run and start it again with `--check-timeout 900`. This loses the work of the builds in progress.
- 18:20 Done 39. The loop check fired at 17:32 for `v0/38` conflicts (pass 7 now; free passes, the limit is 10 conflicts in a row). No action.
- 18:20 Follow-up `v0/88` (of `v0/42`) stays off the board: the ticket check `no-file-paths` refuses it because it quotes URL paths (`/shown/%2e%2e/secret.png`). See `.werk/board-spawn/build-v0.err`. The user decides if this follow-up is needed. Follow-ups `v0/83` to `v0/86` and `v0/89` are on the board for red merge checks.
- 18:31 The server (port 4000) did not answer within 10 s two times, then answered after 9.6 s. Load 26. It is slow, not down. The run does not depend on it. No restart. The watch script now waits 60 s.

## 18:40 v0 main is red (checked)

- `9ec137bf` (merge of `v0/35`, 18:02) exports `ticketOperation` twice in `features/board/server/src/index.ts` (lines 12 and 14).
- The merge is recorded `green: true` with 4 failed checks (`make test`, `typecheck`, `lint`, `e2e`). A red merge goes onto main and only files a follow-up. Possible werk bug or design gap.
- Fix ticket `v0/89` is in `ready` behind about 20 tickets. Follow-ups `v0/83` to `v0/86` also did not start for hours: follow-ups go last.
- All 3 builds in progress (`v0/38`, `v0/43`, `v0/44`) already removed the duplicate on their branches. The first of them to merge repairs main. No action now. Verify after the next merge.

## 18:40 Leftover test worker 90160 (confirmed, not stopped)

- PID 90160, PPID 1, its own process group, started 15:15:40, cwd `.../T/werk-merge-wt-kMZ6OM`, 168 CPU minutes, about 100% CPU.
- It belongs to the `v0/37` merge check that started 15:15:40 and was killed at 300 s at 15:20:40 (`.werk/runs/v0-37-1798293988128/merge-44282-0.txt`).
- The watcher did not stop it: the session rule allows to stop only programs that the watcher started, unless the user asks. To stop it and the two older ones: `kill 90160 29718 43123`.
- PIDs 41236 and 40479 are gone.
- The analysis in `.werk/research/v0-test-time.md` says that a killed run stops to make progress, so a higher `--check-timeout` does not help. The plan to restart with `--check-timeout 900` is dropped.
- 18:59 Main is repaired: `v0/38` merged (`bac9f3ab`), one export line. Done 40. Follow-up `v0/89` is still in ready and can now have nothing to do. No action.
- 19:10 The Mac is on battery: 100%; discharging; (no estimate) present: true. `caffeinate -i` still stops idle sleep; `-s` works only on AC power. Do not close the lid. The watch script now wakes on battery only below 30%.
- 19:10 ISSUE of this run: the ticket check refused two follow-ups, `v0/87` and `v0/88` (URL paths in test names read as file paths). The `/shown/` file access hole is not real; a `.werk/prototypes` that is a symlink is followed (low risk). Details and options: `.werk/research/v0-88-follow-up.md`.

## Final state (19:12 CET, 2026-12-26)

The user stopped the run on purpose at 19:10 because the tests take too long. It is not restarted or resumed. No `plan` or `run` process is alive.

| Item | Value |
| --- | --- |
| Hours | 14 h 10 min (05:00 to 19:10); build loop 13 h 50 min (from 05:20) |
| Cost | $423.39 for the run; $375.24 of it in 52 ticket builds (49 green, 3 stopped) |
| Tickets done | 40 (82 planned, 5 follow-ups on the board) |
| Building, merging | 0, 0 |
| Ready | 24, includes follow-ups `v0/83`, `84`, `85`, `86`, `89` |
| Blocked | 23, all wait on other tickets |
| Parked | 0 |
| Passes | 111, of them 34 conflict passes (free) |
| `werk-v0` main | `bac9f3ab`, clean tree. Its merge recorded no failed check. The double export is gone. |

### Unfinished builds (stopped, moved back to ready)

The stop removed their worktrees. The branches stay in `/Users/eryk.napierala/Projects/werk-v0`.

- `v0/43`: branch `werk-build/v0-43-1798304640493`, 4 commits ahead of main (tip `9d1afd0e`).
- `v0/44`: branch `werk-build/v0-44-1798304640499`, 8 commits ahead of main (tip `0949d175`).
- `v0/39`: branch `werk-build/v0-39-1798308201507`, no commit.

One `werk-v0` worktree remains: `.../T/werk-plan-BubZw8/code` (detached, `0b6b2974`, folder from 02:34, before this run).

### Processes left behind (not stopped)

- PID 90160, the test worker of the killed `v0/37` merge check, about 100% CPU. To stop it: `kill 90160`.
- PIDs 29718 and 43123 (from the older build) are gone. The watcher did not stop them.
- The watcher's `caffeinate` is stopped. No watch script runs.

### Interventions

None on the run: no restart, no ticket move, no code change, no board edit. The watcher only kept the Mac awake and loosened two alerts in its own script (server timeout, battery).

### Open points

1. Test time and blocked test workers: see `.werk/research/v0-test-time.md`. A killed check leaves its workers alive.
2. A merge with red checks goes onto main (`v0/35` with 4 failed checks). Follow-ups go after all other ready tickets, so `v0/83` to `v0/86` never started.
3. Seven checks failed in merges that went onto main: `make test` (`v0/06`, `22`, `29`, `37`, `42`, `35`) and `make e2e` (`v0/20`). `v0/35` also failed `typecheck` and `lint`.
4. Follow-ups `v0/87` and `v0/88` are not on the board: the check `no-file-paths` refuses the URL paths that they quote.
5. `v0/89` (fix for `v0/35`) can now have nothing to do.
6. Plan warnings: many needed `blocked_by` edges are missing (chain limit 6 and fan-out limit). Tickets 61 and 81 still conflict.
7. Spec-gap questions from builds:
   - `v0/01`: How does a person who reads a new map from the command line learn of the second top card?
   - `v0/01`: Which requests does the core refuse before the later request-guard ticket adds the server token?
   - `v0/02`: Who sets up the hosted repository and the required check that stops a red pull request from merging?
   - `v0/08`: Does a second place rewrite the title of an archived ticket, or leave its file out?
   - `v0/25`: What reason does a Refines row show, when a refines link holds none?
   - `v0/30`: Is a running turn that the agent wrote nothing of a started turn or a waiting one?
   - `v0/38`: Does a prototype call with more than 5 options refuse them, or build all of them at most 5 at a time?
