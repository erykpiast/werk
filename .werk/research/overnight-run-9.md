# Overnight run 9 (#v0): watch log

Times are local (CET). `pipeline.jsonl` and `board.jsonl` use UTC (CET - 1h).

## Start state (03:14, 27 December)

- Server: `bun --hot src/cli.ts serve`, pid 42381, port 4000, started 02:55.
- Tool repository: newest commit at watch start `a5a35fec`. `src/` last changed at 01:16.
- Target `/Users/eryk.napierala/Projects/werk-v0`: one commit `c17af39` (empty tree), one worktree.
- Board: only `project.target`. No plan, no run, no `plan`/`run` process.
- No orphan `bun` process. Load 4 on 10 cores. Disk 246 GB free. AC power, battery 100%.

## Sleep

The machine can sleep (`sleep 1` in `pmset`). The display and the microphone assertions stopped it at 03:13, and they can end.
At 03:14 the watcher started `caffeinate -is -t 7100` (harness task `btlh3rdwa`). The watcher starts it again when it ends.

## Log

- 03:14 Watch starts. Waits for the run.
- 03:22 Run started from the map: `sh` pid 52477 (process group 52477), `plan v0` pid 52478. Spec writer runs (limit 600 s).
- 03:49 Plan ended ok after 27 min: 127 tickets (`v0/01` to `v0/127`; the run of 26 December had 82). 276 `blocked_by` edges and 45 soft orders.
  Only `v0/01` has no blocker. A parked `v0/01` stops the whole run.
- 03:49 The ticket review left 7 ticket pairs in conflict after its rewrite: 24/69, 35/71, 60/116, 62/113, 76/127, 85/90, 92/120. The builder meets each one open (text in `plan.ended` `detail`).
- 03:49 Run loop started (pid 70220, tool commit `14af2fe1`, tier `feature`). `v0/01` builds. Cost of the plan about $30.
- 04:10 `v0/01` done on pass 1 (about 20 min). 12 ready, 111 blocked, 3 building (`v0/02`, `v0/03`, `v0/05`). Cost $46.
- 04:39 Done 3 (`v0/01` to `v0/03`), ready 11, blocked 110, building 3. Passes 6, green 4. One merge conflict (`v0/03`), settled by the resolve session in one pass. Full suite on main green after each merge (4 s). Two `builder-error` causes on `v0/05`: the Makefile install step of the target is not safe for two make targets at once. Cost $74. No action.
- 04:51 Done 4, building 3 (`v0/05` 4 charged red passes of 10, `v0/08`, `v0/09`). The causes on `v0/05` differ each time (install race, missing tool results, empty test environment), so it is not a circle. Cost $91. One `werk serve` of a builder test (pid 37403, in a `werk-agent-tmp` folder, started 04:50) has parent 1; check later that the sweep takes it. No action.
- 05:25 `caffeinate` restarted (harness task `b2uqrhvsw`). Done 6, ready 8, blocked 109, building 3 (`v0/10`, `v0/12`, `v0/128`), merging 2 (`v0/08`, `v0/11`, held until the red main repair ends). Cost $147. 0 parked.
- 05:25 `v0/09` merged at 04:59 with `make lint` red (`ports/identity/src/index.ts`). The run monitor filed `v0/128`. No action.

## Finding: the server's PATH reaches the target's checks (not fixed)

- The server runs from `npm run dev`, so its `PATH` holds `<tool repo>/node_modules/.bin`. The run, its builders and its checks inherit it.
- The tool repository has Biome 2.6.6. The target has Biome 2.6.12. On `werk-v0` main `56d2565`, 2.6.6 accepts `ports/identity/src/index.ts` and 2.6.12 rejects it (checked on a copy).
- Inferred: when a build tree lacks its own `node_modules/.bin` (the install race of `v0/05`), `bun run lint` takes the server's Biome. Pass 3 of `v0/09` was green on lint, then the merge and the full run were red on the same commit.
- Not blocking: the repair ticket runs. Improvement: strip `node_modules/.bin` folders of the tool repository from the `PATH` of sessions and checks.
- 05:40 `v0/128` merged, so main is green again. The merge queue then drained: `v0/12` merged, `v0/08` and `v0/10` conflicted, `v0/11` and `v0/13` had a red `make test` on the merged tree (main did not move). Done 8, building 5. Cost $186. No action.
- 05:49 Done 10 (also `v0/08`, `v0/10`), building 3 (`v0/11`, `v0/13`, `v0/14` with 4 charged red passes of 10), ready 9. 0 parked. Cost $197. The watch script now wakes at 6 red passes or 5 same causes.
- 06:18 Done 14, building 3 (`v0/13`, `v0/16`, `v0/129` flaky-test ticket of the monitor: tests take each other's ports), ready 14, blocked 98. Cost $247, about $16 per done ticket, so the full run can pass $2000 (no budget is set). Load about 10 on 10 cores. No action.
- 06:56 Done 18, building 3 (`v0/18` 3 retries, `v0/19`, `v0/20`), ready 13, blocked 95. 0 parked. Cost $293. No action.
- 07:25 `caffeinate` restarted (`b5klfzknj`). Done 23, building 3 (`v0/22`, `v0/24`, `v0/25`), ready 9, blocked 94. 0 parked, no orphan process. Cost $352. Disk 244 GB free. About 6 tickets per hour, so the run needs about 16 more hours. No action.
- 08:13 Done 28, building 3 (`v0/28` to `v0/30`), ready 9, blocked 89. 0 parked. Cost $430 (about $15 per ticket). No action.
- 09:02 Done 34, building 2 (`v0/34`, `v0/130` monitor ticket), ready 28, blocked 66. The third build waits because the machine is busy (load 11 to 12 on 10 cores; a rule of the run). The last full run took 28 s (2 to 5 s at the start). Cost $524. No action.
- 09:30 `caffeinate` restarted (`bhh2wggtt`). Done 36, building 3 (`v0/35`, `v0/36`, `v0/38`), ready 25, blocked 66. Full run about 30 s. 0 parked. Cost $561. Load 16. No action.
- 10:28 Done 42, building 3 (`v0/42`, `v0/43`, `v0/47`), ready 25, blocked 60. 0 parked. Cost $649. No action.
- 11:26 Done 47, building 3 (`v0/44`, `v0/51`, `v0/52`), ready 23, blocked 58. 0 parked. Cost $716. No action.
- 12:15 Correction: the cost figures above count build cost two times (`build` events plus `session` events). Count `session` events only: about $392 at 11:26 (not $716), $429 at 12:15, about $8 per done ticket (not $15 or $16), about $1100 for the full run (not $2000 or more). See `run-9-cost.md`.
- 13:13 Done 56, building 2 (`v0/50`, `v0/54`; load 12, so the third build waits), ready 22, blocked 51. 0 parked. Cost $476. No action.
- 13:42 `caffeinate` restarted (`bmy1dsqsp`). Done 58, building 3 (`v0/56`, `v0/58`, `v0/61`), ready 22, blocked 48. 0 parked, no orphan process. Cost $493. Full run 45 to 69 s (limit 300 s). The run monitor told at 11:59 that flaky tests reached its limit of 3 tickets and the problem is still there. About 5 tickets per hour in the last two hours. No action.
- 14:11 The coordinator told: another agent fixes the double ticket text in the builder prompt and may restart the run loop. The watcher does not treat that stop as a fault and checks the next passes after it.
- 14:35 The other agent stopped the run at 14:22 and started it again (pid 37250, tool commit `14af2fe1` with uncommitted changes in `src/build.ts`, `src/build-prompt.ts`, `src/prototype.ts` and tests). Checked after it: `v0/56` passed on pass 1 and merged; `v0/64` and `v0/65` run. In the `v0/65` pass-1 transcript the brief comes one time (188 KB), and the `/implement` command holds only a short pointer, so the double ticket text is gone. The builder makes tool calls as before. Done 62, ready 20, blocked 47, 0 parked. Cost $527. No action.
- 14:51 The coordinator told: the loop 37250 is not a child of the server, so the map's Stop button does not find it, and the server does not restart it. The watch script sees it by its command line. If it dies with open tickets, the watcher runs `werk run v0`. The `src/` change stays uncommitted on purpose.
- 15:10 Done 66, building 3 (`v0/59`, `v0/62`, `v0/69`), ready 21, blocked 41. 0 parked. Loop 37250 alive. Cost $548. No action.
- 15:49 `caffeinate` restarted (`b9t7u395m`). Done 68, building 3 (`v0/62`, `v0/70`, `v0/72`), ready 20, blocked 40. 0 parked. Load 28 (short-lived test processes of the builds; no leftover). Full run 54 to 73 s. Cost $579. No action.
- 16:47 Done 71, building 2 (`v0/73`, `v0/74`), merging 1 (`v0/70`), ready 20, blocked 37. 0 parked. Cost $592. No action.
- 16:56 Coordinator asked about `v0/73` (empty log in the UI, another agent investigates). The builder is not stuck: pass 1 ran 16:21 to 16:53 (32 min, cap 40), recorded 4 decisions, then settled a conflict, passed lint, and now runs `make test`, `make e2e` and the grader. Its files change each second. `v0/70` merged at 16:49. No action.
- 17:25 `v0/73` done at 17:16 (pass 2 green; the merge took 3 min). Done 74, building 3 (`v0/100`, `v0/39`, `v0/60`), ready 18, blocked 36. 0 parked. Cost $608. No action.
- 17:54 `caffeinate` restarted. Done 76, building 3 (`v0/100`, `v0/67`, `v0/71`), ready 19, blocked 33. 0 parked. Cost $623. No action.
- 18:45 Coordinator asked about `v0/67` ("visual running" for 50 min on the page). It is not stuck. `visual-2` took 7 s; pass 2 ended green at 18:34 (the whole build took 50 min, within the pass cap). `v0/67` now waits in merging on purpose: the merge of `v0/71` left a red check on main, so the monitor filed `v0/132` and other merges wait until it ends. `v0/132` builds since 18:34. Improvement: the page shows a finished step as running, or counts the build time on it. Done 78. Cost $646. No action.
- 19:03 Done 78, building 3 (`v0/122`, `v0/57`, `v0/132` repair of two browser tests that timed out on main at load), merging 1 (`v0/67`, held for the repair). 0 parked. Cost $652. Load 16 to 18. No action.
- 19:31 `v0/132` merged, so `v0/67` and `v0/122` also merged. Done 81, building 3 (`v0/102`, `v0/105`, `v0/57`), ready 22, blocked 26. 0 parked. Cost $666. No action.
- 20:10 `caffeinate` restarted. Done 83, building 3 (`v0/103`, `v0/121`, `v0/57`), ready 20, blocked 26. 0 parked. Cost $682. No action.
- 21:08 Done 87, building 3 (`v0/112`, `v0/123`, `v0/76`), ready 21, blocked 21. 0 parked. Cost $709. About 44 tickets remain, at about 6 per hour. No action.
- 22:07 Done 90, building 3 (`v0/111`, `v0/127`, `v0/77`), ready 20, blocked 19. 0 parked. Cost $731. No action.
- 22:57 The Mac is on battery (charger out since about 21:31), 29%, about 30 min left. `caffeinate` cannot stop an empty battery. Sent a message to the coordinator and an iMessage to the user. Done 91, building 2 (`v0/111`, `v0/77`), ready 20, blocked 19, 0 parked. Cost $753. The run is not stopped: after a sleep the processes continue when the Mac wakes on power.
- 23:17 Battery 9%, no adapter. Run alive. State above the 22:57 line has changed little. The watcher sends one more alert and does not stop the run.
- 23:18 Power is back at 9%. The run did not stop. Done 91, building 2 (`v0/111`, `v0/78`), merging 1 (`v0/77`), ready 19, blocked 19. Cost $760.
- 23:38 Battery charges (25%). Done 92, building 3 (`v0/111`, `v0/78`, `v0/79`), ready 18, blocked 19. 0 parked. Cost $766.
- 00:20 `caffeinate` restarted. 3 checks killed at the 300 s limit so far (`v0/77`, `v0/111`, `v0/78`); no ticket parked, merges continue. The watcher does not restart the loop yet. It now also wakes on 75 min without a merge or on 3 more killed checks. See `run-9-cost.md` for the test time.
- 01:05 Done 94, no merge since 23:59. Building 3 (`v0/113`, `v0/79`, `v0/82`), all on pass 3, ready 16, blocked 19, 0 parked. `make test` takes 166 to 229 s when green and 286 to 297 s when red (single tests hit the 15 s limit at load 17). Cost $800. No action yet.
- 01:30 `v0/79` merged (one `make test` run red at 273 s, the rerun green at 243 s). Done 95. No restart: the run proceeds. The watcher restarts the loop with `--check-timeout 600` only if check kills park a ticket or stop all merges.
- 02:16 `caffeinate` restarted. Done 96, building 3 (`v0/113` with 3 retries, `v0/115`, `v0/81`), ready 16, blocked 17. 0 parked. 5 checks killed at the limit in total. Cost $823.
- 03:02 Done 98, building 1 (`v0/83`), merging 1 (`v0/115`), ready 15, blocked 17. 0 parked. `v0/81` merged with a red `make test` on a checked tree; the full run after it was green. Cost $842.
- 03:48 Done 100, building 2 (`v0/80`, `v0/85`), ready 12, blocked 18. 0 parked. Cost $854.

## Intervention 1 (about 03:55): `v0/84` parked by a tool fault

- 03:48 (02:48 UTC) `v0/84` was parked: `ENOTEMPTY: directory not empty, rm '.../werk-agent-tmp-0tirrE'`. Cause: werk removes the temporary folder of a session after its sweep; the removal fails when something still writes there, and the error ends the build. Only `v0/124` waits on it.
- Run: `werk ticket move v0/84 ready --reason "Parked by a tool fault ..."`. It worked from the watcher's shell.
- Code (uncommitted, in the tool repository): `removeScratch` in `src/reap.ts` retries the removal and only reports a failure. `src/prototype.ts` (session folder) and `src/heldout-scratch.ts` (step folder) use it. Two tests in `src/reap.test.ts`. `src/reap.test.ts` and `src/prototype.test.ts`: 33 pass, on a copy.
- The running loop (37250) still holds the old code. It gets the fix at its next start. The watcher does not restart it: a restart loses the builds in progress. If the fault parks a ticket again, the watcher moves it to ready.
- 04:26 `caffeinate` restarted. Done 101, building 1 (`v0/86`), merging 1 (`v0/85`), ready 13, blocked 16. No new parked ticket. Cost $868.
- 05:12 Done 103, building 2 (`v0/110`, `v0/114`), ready 13, blocked 14. No new parked ticket. Cost $895.
- 05:58 Done 104, building 2 (`v0/84` again, `v0/87`), merging 1 (`v0/110`), ready 11, blocked 14. No new parked ticket. Cost $908.
- 06:35 `caffeinate` restarted. Done 105, building 3 (`v0/84`, `v0/87`, `v0/88`), ready 10, blocked 14, 0 parked. 27 tickets remain, at 3 to 4 per hour. Cost $923.
- 07:20 Done 107, building 3 (`v0/124`, `v0/88`, `v0/91`), ready 9, blocked 13, 0 parked. Cost $932.
- 08:15 Done 109, building 3 (`v0/55`, `v0/91`, `v0/133` repair of a red main after `v0/124`; other merges wait for it), ready 8, blocked 13, 0 parked. Cost $947.
- 08:40 `caffeinate` restarted. 8 checks killed at 300 s in total; on `v0/55` pass 2 both `make test` and `make e2e` were killed at load 29. Done 109, 0 parked, merges last moved at about 08:00. No restart yet: a restart loses three builds in progress. The watcher restarts with `--check-timeout 600` if no ticket merges for about an hour with kills, or if the red-main repair `v0/133` cannot pass its checks. That holds all other merges.
- 08:58 `v0/133` merged at 08:50, so merges go on. Done 110. The monitor filed `v0/134` (faster browser tests); it builds now with `v0/55` and `v0/91`. Load 10. No restart. Cost $961.
- 09:35 Done 112, building 2 (`v0/55` with 3 retries, `v0/94`), ready 8, blocked 12, 0 parked. Cost $976.
- 10:22 Done 112, building 3 (`v0/55`, `v0/90`, `v0/94`), ready 7, blocked 12, 0 parked. `v0/55` had 5 passes without a charge because a check was killed at 300 s under load; pass 5 now has green checks (`make test` rerun 234 s, browser tests 180 s). Load fell to 3. 10 kills in total. A kill costs no pass, so nothing limits such a loop. No restart. Cost $992.
- 10:40 `caffeinate` restarted. Done 113 (`v0/94` merged), building 2 (`v0/55`, `v0/90`), ready 7, blocked 12, 0 parked. Cost $995.
- 11:20 `v0/55` merged at 11:16 after 9 passes. Done 114, building 2 (`v0/90`, `v0/95`), ready 10, blocked 8, 0 parked. 13 checks killed at the limit in total. The coordinator told: another agent changes the message after a failed or killed check; before a restart for another reason, check that the change is finished and typechecks. Cost $1012.
- 11:48 Done 114, building 3 (`v0/101`, `v0/90`, `v0/95`), ready 9, blocked 8, 0 parked. 15 uncharged killed-check passes. The coordinator told: if the loop restarts for any reason, use `--check-timeout 600` (the full run on main will also run `make test` in the changed code). No restart. Cost $1024.

## Intervention 2 (11:58 to 12:08): restart with `--check-timeout 450`

- The coordinator ordered it and told that the user approved it (builds in progress restart from main, about $4; the Stop button does not find the loop; a red main is only reported).
- 11:58 `werk run v0 --stop` sent `SIGTERM` to 37250. The run recorded `run.ended` `stopped` at 11:58, and `v0/101`, `v0/90`, `v0/95` went back to ready.
- The old process did not exit. 12:07: PID 37250, `bun .../src/cli.ts run v0 --wait`, 0% CPU, no child process, no socket. `werk run v0 --stop` then said that no run is in progress. The watcher did not kill it (another agent started it). To remove it: `kill 37250`.
- 12:08 `env -u WERK_ROLE -u WERK_CONVO werk run v0 --check-timeout 450`: the new loop is pid 31581. The old loop also had no `WERK_ROLE` and no `WERK_CONVO`. `tsc --noEmit` passed before the start.
- The new loop holds the changes in `src/`: the retry message after a failed or killed check, `make test` in the full run on main, and `removeScratch`.
- Finding: a stopped `werk run` can stay alive after it wrote `run.ended`.
- 12:19 The coordinator told that the user asked to kill 37250. Checked before: command `cli.ts run v0 --wait` without `--check-timeout`, no child process. `kill 37250` had no effect after 50 s (the process stays idle and ignores `SIGTERM`), so the watcher sent `kill -KILL 37250`. It is gone. The new loop 31581 runs.
- 12:48 `caffeinate` restarted. After the restart: all three builds work (30 to 80 tool calls in the first 20 min). `v0/95` pass 1 was red on `make test`: 11 tests hit the 15 s limit of one test at load 30, and the pass is charged as `code`. Its pass-2 brief names the failed tests, the reruns and the log paths, so the new retry message works. The browser check went red and then green. No full run on main yet (no merge since the restart). Done 114, ready 9, blocked 8, 0 parked. Cost $1046.
- 13:20 `v0/90` merged at 12:55 with a red `make test` on a checked tree. The first full run on main with `make test` ended at 13:14 after 19 min: red (4 tests, then 19 on the rerun, 352 s and 387 s). Every failed test hit the 15 s limit of one test; none failed on an assertion. The load was 65 to 87 at 13:17, mostly from other work on this Mac (test processes of another project). The monitor reached its limit of 3 `red-main` tickets, so it files no repair and merges go on. The end of the run can then say that main is red. Both runs stayed under 450 s. Done 115, building 2 (`v0/101`, `v0/95`), ready 9, blocked 8, 0 parked. Cost $1051. No action.
- 13:49 Done 115, building 2 (`v0/95` with 3 retries, `v0/101`), ready 9, blocked 8, 0 parked. Load 16 to 25; the third build waits for a quieter machine. Cost $1061.
- 14:20 Done 115, merging 1 (`v0/101`), building 2 (`v0/95`, `v0/125`), ready 8, blocked 8, 0 parked. Load 7. Cost $1069.
- 14:43 Done 116, building 3 (`v0/125`, `v0/95` with 4 retries, `v0/96`), ready 7, blocked 8, 0 parked. Cost $1083.
- 15:14 Done 117 (`v0/95` merged), building 3 (`v0/125`, `v0/96`, `v0/97`), ready 6, blocked 8, 0 parked. Cost $1090.
- 16:16 Done 117, building 3 (`v0/125` with 2 retries, `v0/96`, `v0/97`), ready 6, blocked 8, 0 parked. Cost $1115. Load 28.
- 16:47 Done 118 (`v0/96` merged), building 3 (`v0/125`, `v0/92`, `v0/97`), ready 6, blocked 8, 0 parked. Cost $1122.
- 17:26 Done 118, building 3 (`v0/125` with 3 retries, `v0/92`, `v0/97` with 2 retries), ready 6, blocked 8, 0 parked. Cost $1132.

## Finding: the temporary folder slows each werk program (17:57, 28 Dec)
- `$TMPDIR` has 173,638 entries. 114,814 are `werk-home-*`. 13,248 are `werk-fake-*`. 12,670 are `werk-test-repo-*`.
- A two-file Bun script takes 0.3 to 0.8 s in a folder under `$TMPDIR`. It takes 0.02 to 0.05 s under `/tmp`. I measured at load 265, three times each.
- The build worktrees are under `$TMPDIR`. Tests that start real programs thus come near the 15 s limit. The builder of `v0/125` reports the same cause.
- `werk-home-*` comes from `test-support/src/preload.ts` in werk-v0. It removes the folder on the process `exit` event. The count shows that the folders stay. I did not prove that the event does not fire.
- `werk-test-repo-*` and `werk-fake-claude-*` come from `src/testing/fixture.ts` in the tool repository.
- I did not delete the folders. The run proceeds, and the brief does not allow folder removal. The user can run this when no run is active (it does not touch the build worktrees): `find "$TMPDIR" -maxdepth 1 -type d \( -name 'werk-home-*' -o -name 'werk-fake-*' -o -name 'werk-test-repo-*' \) -mtime +0 -exec rm -rf {} +`
- Load was 270 at 17:56. 24 vitest processes of another project (`/private/tmp/central-babysit/pr-1269`, `pr-1278`) run now. I did not stop them.
- 17:57 Done 118, building 3 (`v0/125` with 4 retries, over its budget line at $24, `v0/92`, `v0/97`), ready 6, blocked 8, 0 parked. No merge for 91 min. Cost $1145.

## Intervention 3 (18:12 to 18:14, 28 Dec): the check limit is 450 s again
- About 18:09 the program stopped (the user: "woops, everything died, I restarted the program"). The loop 31581 ended with `run.ended` stopped. This also stopped the watch.
- The new server (pid 80058) started the loop again at 18:11 (pid 80189, `run v0 --wait`) without `--check-timeout`. A server restart drops the limit to the default of 300 s.
- The coordinator ordered the restore. `werk run v0 --stop` ended pid 80189 at once. Then `env -u WERK_ROLE -u WERK_CONVO werk run v0 --check-timeout 450` started pid 90844. Only this loop runs. The builds were 1 minute old.
- The builder of `v0/125` made commit `c311385` in werk-v0: each test process removes its home folder. It is not on main yet.
- `$TMPDIR` had 174,245 entries at 18:11 (coordinator count). The user has not run the cleanup.
- 18:14 Done 118, building 3 (`v0/125` with 5 retries, `v0/92`, `v0/135`), ready 6, blocked 8, 0 parked. Cost $1150. `v0/135` is the fix ticket of the run monitor for the slow `make test`.
- 18:26 All 3 builds run again (`v0/135`, `v0/125` with 6 passes left, `v0/92` with 8). The second and third builds waited until the load fell, which is the loop's normal rule. No green merge since 16:25.
- 18:57 Done 118, building 3 (`v0/125`, `v0/92`, `v0/135`), ready 6, blocked 8, 0 parked. Cost $1165. Load 66.
- 19:28 `v0/125` merged at 19:19, with commit `c311385` (each test process removes its home folder). One test was red in the merge (`one Build request plans and runs a card...`); the full run on main checks it again. `$TMPDIR` has 35,659 entries, down from 174,245: someone removed the leftovers (not this watch). Done 119, building 2 (`v0/92`, `v0/135`), ready 6, blocked 8, 0 parked. Cost $1179.
- 19:59 `v0/135` merged (19:47) and `v0/92` merged (19:51). The full runs on main are green again. `make test` takes about 100 s, down from 190 to 260 s (`v0/135` and the cleanup of `$TMPDIR`). Done 121, building 1 (`v0/97`), ready 9, blocked 4, 0 parked. Cost $1189.
- 20:38 Done 122, building 3 (`v0/106`, `v0/116`, `v0/117`), ready 7, blocked 3, 0 parked. Cost $1207. Load 71.
- 21:17 Done 122, building 3 (`v0/106`, `v0/116`, `v0/117`), ready 7, blocked 3, 0 parked. Cost $1235. Load 27.
- 21:55 Done 123, building 3 (`v0/106`, `v0/116`, `v0/98`), ready 6, blocked 3, 0 parked. Cost $1245. Load 11.
- 22:34 Done 124, building 3 (`v0/104`, `v0/116` with 3 retries, `v0/98`), ready 5, blocked 3, 0 parked. Cost $1269.
- 23:13 Done 126, building 1 (`v0/104`), ready 5, blocked 3, 0 parked. Cost $1282. Load 70.
- 23:52 Done 127, building 2 (`v0/126`, `v0/99`), ready 3, blocked 3, 0 parked. Cost $1296.
- 00:31 (29 Dec) Done 127, building 3 (`v0/107`, `v0/126`, `v0/99`), ready 2, blocked 3, 0 parked. Cost $1305. Load 128.

## Load of 128 at 00:31 (29 Dec): live work, no leftovers
- At 00:47 the load is 44 (1 min) on 10 cores. CPU by owner: build `v0/107` 129% (24 processes: its servers, workers and browsers), Jamf security scanner 78%, full run on main 74%, other test runners and browsers 73%, the rest of the Mac 196%.
- At 00:31 the builds `v0/99` and `v0/107` ran their programs at the same time. These are live builds. `v0/99` merged at 00:45.
- No leftover process of this run exists. The only parentless `bun` is the run loop (pid 90844). I stopped nothing.
- A load above 1 per core at this size comes from each build starting many real servers, workers and headless browsers for its tests. The Jamf scanner adds to it, because it checks each new process.

## Mac on battery (00:31 to ?)
- 00:31 46%. 00:47 30%, 28 minutes left. No charger.
- 00:48 Sent an iMessage to the user's phone and a message to the coordinator. The run is not stopped: after a sleep the processes continue when the Mac wakes on power. `caffeinate -s` works only on AC power.
- 00:48 Done 128 (`v0/99` merged), building `v0/107`, `v0/126` and others, 0 parked.
- 00:55 AC power is back (22%). The run did not stop. The charger was out for about 25 minutes or more.
- 01:26 Done 128, building 2 (`v0/107`, `v0/126` with 2 retries), ready 5, blocked 0, 0 parked. Cost $1322. AC power, battery 58%.
- 02:04 Done 129, building 3 (`v0/107` with 2 retries, `v0/119`, `v0/120`), ready 3, blocked 0, 0 parked. Cost $1333. AC power, battery 80%.
- 02:43 Done 129, `v0/107` merging, building 2 (`v0/119`, `v0/120`), ready 3, 0 parked. Cost $1356. Load 86.
- 03:22 Done 130 (`v0/107` merged), building 3 (`v0/119`, `v0/120`, `v0/93`), ready 2, blocked 0, 0 parked. Cost $1365. Load 10.
- 04:01 Done 131, building 2 (`v0/120`, `v0/93`), ready 2, blocked 0, 0 parked. Cost $1375.
- 04:39 Done 131, building 2 (`v0/120` with 2 retries, `v0/93`), ready 2, blocked 0, 0 parked. Cost $1386. Load 84.
- 05:18 Done 131, `v0/120` merging, building 2 (`v0/118`, `v0/93`), ready 1, blocked 0, 0 parked. Cost $1397.
- 05:57 Done 132, building 3 (`v0/118`, `v0/93`, `v0/136`), ready 1, blocked 0, 0 parked. Cost $1404. `v0/136` is a second fix ticket of the run monitor, for slow unit tests.
- 06:36 Done 133, building 2 (`v0/118`, `v0/136`), ready 1, blocked 0, 0 parked. Cost $1414. One parentless test process of `v0/118` (pid 71089, `pipeline-plan shop`, 12 min old, 0% CPU) stays; it does not slow the run, so I leave it.
- 07:15 Done 134, building 1 (`v0/118` with 3 retries), ready 1, blocked 0, 0 parked. Cost $1424.
- 07:53 Done 135, building 1 (`v0/89`, the last open ticket), ready 0, blocked 0, 0 parked. Cost $1427. Load 3. Next: the held-out run on the final tree, then the card review, the digest and G2.
- 08:31 Done 135, building 1 (`v0/89`: pass 1 hit the 40 min session cap, pass 2 red in review, pass 3 runs). The full run on main at `22e2a17d` started. Cost $1434.
- 09:10 All 136 tickets are done. `v0/89` merged at about 09:05 (main `e53a21ab`, red `make test` in the merge). The full run on main runs now. Cost $1440.
- 09:39 The final held-out run on main is in progress (steps of 8 groups, test scripts run one by one). Cost $1451.

## Full run on main after the `v0/89` merge (`e53a21ab`): it passed
- It ran to the end at 09:02:52, after 6 min. The record is `run.full-suite` in `board.jsonl` (seq 2946). `pipeline.jsonl` has no event for a full run.
- `make test`, first pass: 1 of 2834 tests failed. The test is `a live plan blocks a start and a restart, and a stop ends it` (`pipeline/cli/src/plan-restart.test.ts:115`, expected false, got true, 2.5 s). It is not a timeout.
- The loop ran the check again: 2834 pass, 0 fail. `make test-coverage` passed. `make e2e` passed (202 tests).
- The record has `failed: []` and names the test as flaky. No ticket re-checks it: the run monitor's limit of 3 `flaky-tests` tickets is used (`v0/129` to `v0/131`).
- 10:29 The final held-out run is at test 121 of 264 (`34.3`). No ticket is open. The board has no new event since 09:02.
- 11:00 The final held-out run is at test 87.1, about three quarters done.
- 12:02 The held-out run is in its second stage: a session binds red steps again (`binder-final-...-rebind`), after reruns with a 30 min test limit. Parentless `pipeline-worker` test servers of the held-out tests stay (pid 30649, 59791; 0% CPU).
- 12:32 The rebind session of the final held-out run is active (started 11:25, output at 12:32). No ticket is open.
- 13:03 The rebind session still works (1 h 38 min): it reads red held-out steps, edits their test scripts, and runs them again. No time problem of the loop.
- 13:41 The held-out run is still in progress. No new board event since 09:02. The Mac stays awake (`caffeinate` started again).

## Final held-out run: done at 14:16; two follow-ups are parked
- 600 held-out steps ran on main: 535 from bound tests, 65 bound now. 23 steps are red and 3 did not run. The sort made 12 groups. Cost of the run is $1464 at 14:17.
- The loop filed follow-ups `v0/137` to `v0/142`. `v0/137`, `v0/138` and `v0/139` build now. `v0/140` is ready.
- `v0/141` (9 user paths of `v0/55`, 9129 characters) and `v0/142` (3 paths of `v0/29`, 4821 characters) are parked: "the ticket checks refused it: size". The limit is 4000 characters (`MAX_TICKET_CHARS`). 12 red steps thus get no builder.
- Cause in the tool: the follow-up writes each red scenario word for word and does not cut or split the text to fit the limit. The red-check follow-up does cut its quotes. The held-out follow-up does not.
- I did not move them. The check refused them, and the user decides. To build them: `werk ticket move v0/141 ready --reason "..."` and the same for `v0/142`. I did not test that a build accepts a ticket over the limit.
- 14:49 Follow-ups: `v0/139` merging, `v0/137` and `v0/138` building, `v0/140` ready, `v0/141` and `v0/142` parked. Cost $1485. Load 67.
- 15:20 `v0/139` merged at 14:51. The full run on main at `b21a8abe` is red: `make test` failed twice, mostly 15 s test timeouts at load about 60 (the rerun reached 451 s, the check limit is 450 s). The monitor files no ticket (limit used). Done 137, `v0/138` merging, `v0/137` building, `v0/140` ready, `v0/141` and `v0/142` parked. Cost $1491.
- 15:52 Done 138, `v0/137` merging after one conflict, `v0/140` ready, `v0/141` and `v0/142` parked. Main is red at `4fb15e73` (`make test`, `make e2e`); no new ticket. Cost $1496.
- 16:22 Done 140. Only `v0/141` and `v0/142` are parked. The full run on main at `6485556d` runs now. After it, the loop runs the held-out set again on the new main, because follow-ups merged. Cost $1499.
- 16:53 The full run on main at `6485556d` passed (`make test` 145 s, coverage, e2e with 1 flaky test). Main is green. The loop now runs the held-out set again on `6485556d`. One leftover test process stays: `make test` pid 18169 (parent 1, 82 min old, a shell loop that waits for a file in a `werk-gates-` temporary folder). It uses no CPU, so I leave it.

## Intervention 4 (17:55, 29 Dec): stop the loop after the current held-out pass
- The user (through the coordinator): stop before the loop proposes the decision cards. Let the held-out tests of this pass run.
- Stop point: the second `held-out set:` line in `run-v0.log` (the tests and their repair ended, the sort did not start). A script waits for it and runs `run v0 --stop`; after 5 s it sends SIGKILL to the loop (pid 90844) if it is alive. The script is `/tmp/werk-watch/stop-at-sort.sh`.
- A new loop runs all held-out steps again. The user accepts this. Do not start the loop until the coordinator says so; then use `--check-timeout 450`.
- 18:22 All 600 steps of the pass have a result folder. A repair (rebind) session runs now. The stop script waits. After the stop, the coordinator ordered a restart with the new code (held-out judge and decision review).
- 18:31:50 `run v0 --stop` ended loop 90844. No SIGKILL was necessary. No follow-up, no `ticket.heldout`, no proposed card (`log.jsonl` stays at 4412 lines).
- Results of that pass (`final-1798557652071`): 579 passed, 19 red, 2 not run (`06.6`, `87.5`). Red: 09.2 10.3 100.4 126.1 126.2 29.4 30.2 30.4 36.2 36.3 38.1 52.4 55.1 55.3 55.4 76.2 77.2 82.5 99.1.
- 18:32 Restart with the new code: `env -u WERK_ROLE -u WERK_CONVO bun src/cli.ts run v0 --check-timeout 450`. New loop pid 13177 (`WERK_DEV=1` only). Only this loop runs. It runs the held-out set again (`final-1798565546746`). Stamp `dirty` changed to `94af3f1df77a`.
- 19:14 The new held-out pass has 210 of 600 step results. No judge session yet. `log.jsonl` stays at 4412 lines.
- 20:38 The new held-out pass has 601 of 600 step results. `log.jsonl` has 4412 lines.
- 20:47 The new held-out pass ended: 600 steps, 20 red. The judge ran 20 sessions (all ok, 9 to 33 s). After rewrites, 13 are red with 13 causes; 2 are not run (`06.6`, `87.5`). Follow-ups `v0/143` (100.4) and `v0/144` (126.1) build now. `log.jsonl` stays at 4412 lines.
- FAULT (reported): the judge sessions cannot read the map log (`--restricted` keeps the file tools in the temporary tree). Verdicts 09.2 and 100.4 say that they could not read a card.
- Step 52.4 is judged a product fault but files no follow-up, because the parked `v0/141` counts as carrying it.
- 21:05 On the user's approval, I archived `v0/141` and `v0/142` (`werk ticket archive`). An archived ticket no longer counts as carrying its steps (the loop reads only tickets that are not archived). `werk ticket restore <id> --reason "..."` brings one back.
- 21:05 A script (`/tmp/werk-watch/stop-before-pass.sh`) stops the loop after `v0/143` and `v0/144` finish and the full run is recorded, before the next held-out pass. The restart waits for the fixed judge and a green `make typecheck`.
- 21:16 My error: the stop script took the old folder `final-1798565546746-judged` for a new pass. It stopped loop 13177 (SIGKILL after 10 s) while `v0/143` and `v0/144` were building. I restarted at once (pid 47068, same code `4350ad4e`, `make typecheck` passes). The builds continue from their branches. The script is corrected.
- 21:44 The fixed judge and the rule that closes old questions are in the tree (not committed). Restart after the stop and after I clear the 8 question verdicts, with a green `make typecheck`. `v0/143` merged at 21:23; `v0/144` builds.
- 22:09 The stop script saw the new pass folder `final-1798578586442` and stopped loop 47068 (`--stop`, no SIGKILL). `v0/143` and `v0/144` are merged. The full run on `6a4f17f6` passed. `log.jsonl` stays at 4412 lines.
- 22:10 On the user's approval, I removed the 8 `question` entries (steps 09.2, 126.2, 29.4, 30.2, 36.3, 38.1, 55.3, 55.4) from `.werk/heldout/v0/judged.json` (27 to 19 entries). Backup: `.werk/heldout/v0/judged.before-question-clear.json`. `board.jsonl` was not edited.
- 22:11 `make typecheck` passed (tree with the new judge rule, not committed). Restart: `env -u WERK_ROLE -u WERK_CONVO bun src/cli.ts run v0 --check-timeout 450`, loop pid 39805, only this loop. The held-out pass is `final-1798578652024`. The first judge session comes after its tests (about 2 hours).
- 22:58 Held-out pass `final-1798578652024`: 212 of 600 step results.
- 00:08 (30 Dec) The server was restarted at about 00:07 (`npm run dev`). The loop (pid 39805) stayed alive. `caffeinate` had ended with the restart; I started it again. Held-out pass at 543 of 600. The map manager queue moves: r65 done, r66 started (79 requests, 65 done). `log.jsonl` grew to 4425 lines: the map manager's proposals, not the loop.
- 00:42 Held-out pass: all 600 steps have a result. The repair (rebind) session runs.

## 30 Dec, 00:52 to 01:10
- The judge of pass final-1798578652024 reads the card files. It ran on 12 red steps. No session reports a "--restricted confines" error.
- The judge rewrote 11 steps (step fault). It judged 52.4 as a test fault.
- Pass result (`ticket.heldout`): 1 red (52.4, cause "test"), 2 not run (06.6, 87.5: killed after 120 s with no output). No follow-up ticket.
- Decision review started 00:58 (limit 2 hours, so until about 02:58). It started 8 subagents.
- At 01:10 the review recorded 193 decisions on cards and 260 with no card. It made 31 proposed cards and 120 proposed changes. All wait for the user.
- Some review commands are refused by its permission limits. The session writes them again. No fault.

## 30 Dec, 01:14: the run ended at G2
- Decision review ended after 930 s ($23.94). All 457 decisions that it read have a record. It accepted nothing. 122 cards wait: 19 new cards and 103 amends.
- The review added review conditions to 11 decided cards with no proposal, because an amend needs one.
- The review replaced 12 older proposals (discard, then propose again).
- Run digest recorded. `gate.waiting` G2 at tip `6a4f17f6`. 142 merged, 0 parked, 0 waiting, 458 agent decisions. The loop ended. Only the server runs.
- Cost: the digest says $1312.16. The session events in `pipeline.jsonl` add to $1557.66 (tickets $1502, plan $30, review $24). I did not find the cause of the difference.
- One orphan process stays: pid 17263, parent 1, a `pipeline-plan shop` test process from the `v0/143` build folder, started at about the time of my SIGKILL of loop 13177. It uses no CPU. I did not stop it.
- One empty untracked file is in `werk-v0`: `@192.168.0.1:` (dated 28 Dec 15:25). I did not delete it.
- The watcher stops `caffeinate`. The watch ends.
