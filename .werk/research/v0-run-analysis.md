# v0 run of 26 December: analysis and pipeline improvements

Times are local (CET). Written at about 19:20, after the person stopped the run.

## Answer

1. Continue from the merged work. Do not start again. `main` is at `bac9f3ab`, and its merge recorded no failed check.
2. The tests are slow because a small part of them starts the program as a new process many times. The pipeline then runs these tests very often.
3. The red `main` was not a flaky test. The pipeline's own add-only merge pasted two modules into one file.

## Rank of improvements

"Before" means: do it before the next run. Effort: S is a prompt or one module. M is some modules. L is many files. Each gain marked "estimate" is not measured.

| Rank | Change | Before | Effort | Cards |
| --- | --- | --- | --- | --- |
| 1 | Make the test suite fast, and give each check a time budget | yes | L, then S | `#how-tests`, `#how-pipeline-seam`, `#build-test-limit-load`, new card |
| 2 | Stop the add-only merge from pasting files together | yes | S | `#build-conflict-add-only` |
| 3 | Do not merge a red tree that no pass checked | yes | S | `#build-merge-red` |
| 4 | Kill all processes of a check, a step and a build | yes | M | `#build-check-reap`, `#build-agent-reap` |
| 5 | Tell the builder not to run the full suite again and again | yes | S | new card |
| 6 | Build red-check follow-ups first, and file flaky tests | no | S | `#build-followup-file`, `#ms-fail-cause`, new card |
| 7 | Resolve a conflict with a small session, not a full pass | no | M | `#build-conflict`, `#build-tip-in` |
| 8 | Never lose a follow-up | no | S | `#plan-ticket-checks` |
| 9 | Keep a missing order edge as a soft order | no | M | `#plan-tickets-review-order`, `#plan-shape` |

### 1. Test time

**Problem.**
- `make test` took a median of 29 s at 06:00, 115 s at 11:00 and 222 s at 17:00. The check limit is 300 s. A busy machine gets up to 900 s.
- 6 `make test` runs reached their limit (07:26, 08:27, 11:15, 13:22, 15:20, 16:36).
- In the last green merge check, 23 test files that start the program hold 515 of 599 summed test seconds (86%). They hold 166 of the tests. That run had 1,748 tests and took 170 s.
- The test count is not the main cause. The other tests take 84 s together.

**Why the suite grew.**
- `#how-tests` and `#how-pipeline-seam` put behaviour tests at the command line. The target's test helper starts a new process for each command.
- Each ticket adds such tests. No rule limits the duration of a check.
- The per-test limit grows with load, from 15 s to 45 s (`#build-test-limit-load`). A slow test then passes. This works against `#how-test-limit-fixed`.
- A check gets 3 rounds on a busy machine (`#build-check-load-limit`). Three builds run at once, so the pipeline makes its own load. The load reached 31 on 10 cores.

**Change.**
1. In the target, run most command tests in the test process: call the command entry directly. Keep a small number of tests that start the real program. Do this before the next run.
2. In the pipeline (generic), record the duration of each check against its limit. When a merge passes 50% of the limit, file one ticket that goes first.
3. Kill a check that writes no output for some minutes. Do not wait for the full limit.

**Gain (estimate).** `make test` goes from about 170 s to less than 60 s. This also lowers load, kills and the 40-minute session ends.

**Note.** `#how-tests` must say if a call of the command entry counts as the command-line seam. You decide this.

### 2. The add-only merge broke `main` (new finding)

**Problem.**
- Tickets `v0/35` and `v0/42` each made a file `features/board/server/src/operations/ticket.ts` with an operation `ticketOperation`.
- The merge of `v0/35` had an add/add conflict. The add-only rule resolved it in code: it joined both whole modules into one file. Both test files were also joined.
- The export line also came twice in `index.ts`.
- Result: merge `9ec137bf` failed all of `test`, `typecheck`, `lint` and `e2e`, and went onto `main`.
- `main` was red for 56 minutes (18:02 to 18:58). The `v0/38` builder repaired it (commit `f46139b6`). `overnight-findings.md` says that all 3 active builds removed the duplicate line on their own branches.

**Verified.**
- `src/union-merge.ts` gives an empty base when the base has no file. "Only added lines" is then always true.
- `unionOfAdds` keeps a shared line once only when both inserted blocks are fully equal. I ran it on the three versions of `index.ts`: it gives the export line twice. `git merge-file` reports a conflict there.

**Change.**
- Never use the add-only merge when there is no common base.
- After an add-only merge, the checks must be green. Red means a conflict, and the ticket goes back.
- Option for you: use the rule only on files that the project names as lists.

**Gain.** It stops the only break of `main` in this run (1 of 40 merges).

**Note.** Ticket `v0/60` builds this rule from the card. Fix the card first, or `v0` gets the same bug.

### 3. Red merges onto unchecked trees

**Problem.**
- `#build-merge-red` merges with red checks, because the pass already checked the same tree. That is not always true: another ticket can merge after the pass checked.
- 4 of 40 merges went onto a tree that no pass had checked. 2 of these 4 were red (`v0/20`, `v0/35`).
- Of the other 36 merges, 5 were red. All 5 were `make test`.
- `v0/42` merged at 17:59. `v0/35` merged at 18:02 and never ran its checks with `v0/42`.

**Change.**
- When `main` moved after the pass's checks and a merge check is red, do not move `main`. Send the ticket back.
- Option for you: never merge a red `typecheck` or `lint`. They take about 2 s and are not flaky by load.

**Gain.** It stops 2 of the 7 red merges of this run, including the break of `main`.

### 4. Process leaks

**Problem.**

| Left behind | Number | Cause |
| --- | --- | --- |
| Test workers of killed or ended checks | at least 2 | Each `bun test` worker has its own process group. The check kill reaches only the check's group (`src/loop.ts`). |
| Idle `werk serve` from held-out runs | 4 | The server is detached. werk removes the step folder and does not sweep it. |
| Fake agents from the 18 December build | 2 | A failed test left a detached run. They used CPU for 8 days. |

Worker 90160 used 198 CPU minutes on one core. It ran at 19:13 and was gone at 19:15. I did not stop it.

**Change.**
- At the limit, send `SIGKILL` to the whole process tree, not only to the group.
- Before werk removes a check tree, a step folder or a build tree, kill each process whose folder or command line is in it. The sweep for agent sessions already does this.
- In the target, test cleanup stops each process that the test started.

**Gain.** Less load and fewer timeouts (estimate).

### 5. The builder runs the full suite too often

**Problem.**
- Builder sessions ran 27.6 h. Commands that include a full `make test` took 10.7 h of that (39%). Browser tests took 2.2 h more.
- There were 497 such commands in 111 passes. Then the loop ran the same checks again (`make test`: 123 runs, 3.9 h).
- 16 commands reached the 10-minute tool limit and moved to the background.
- 7 passes reached the 40-minute session cap (4.7 h). Each spent 11 to 26 minutes of it in test commands.

**Change.** Put one rule in the builder brief: run the tests of the changed code; run the full suite at most one time, at the end.

**Gain (estimate).** 5 to 8 h of session time in a run of this size. The 10.7 h is an upper limit, because some commands also do other work. Risk: more red check passes.

### 6. Follow-ups and flaky tests

**Problem.**
- 14 of 15 check reruns in builds were green. These red results were flaky.
- One test (`a reopen and a confirm > marks the next hop`) was red in the outputs of 5 tickets. One browser test was red for 4 tickets, and one toast test for 3.
- Follow-ups go after all other ready tickets. `v0/83` to `v0/86` waited 6 to 12 hours and never started.

**Change.**
- A follow-up for a red `main` goes to the front of the queue.
- A check that is green only on rerun adds the test to one open "flaky test" ticket.

**Gain (estimate).** Fewer lost passes and fewer red merges.

### 7. Conflicts

**Problem.**
- 62 of 111 passes were red. 34 of these were conflicts (27 clashes with the tip of `main`, 7 held-out steps that went red after that merge). They do not count against the cap, but they cost time and money.
- 32 passes ran directly after a conflict pass: 9.1 h and $95. This is an upper limit for the cost of conflicts, because these passes also did other work.
- Files left in conflict most often: `coverage-pure.txt` (7 of 36 briefs), the map logic index (6), the card operations file (6).

**Change.**
- On a clash, start a short session that gets only the conflicted files. Then run the checks.
- One list file for the whole project gets many edits. The target can derive such a list from the folders.

**Gain (estimate).** 3 to 6 h and $40 to $70 in a run of this size.

### 8. Refused follow-ups

**Problem.** The ticket check refused `v0/87` and `v0/88`, because URL paths in test names read as file paths. One failing test in `v0/88` is tracked nowhere else. The text is only in `.werk/tickets/v0/`, which git ignores.

**Change.** `#plan-ticket-checks` allows paths in a `stack` block. The code has no such exception. Put the quoted output in a `stack` block, and make the check skip it. Put a refused follow-up on the board as parked.

**Gain.** No red check disappears without a sign. Details: `v0-88-follow-up.md`.

### 9. Plan shape

**Problem.**
- All 81 other tickets waited on `v0/01`. It built alone for 37 minutes, and 2 build slots were idle.
- The plan review found 36 missing `blocked_by` edges and dropped them, because they break the shape rules (chain of at most 6, no ticket holds back more than half).
- 4 ticket pairs still conflict after the rewrite (15/45, 59/62, 61/81, 69/70).
- 3 slots were busy for 10.0 h of 13.8 h. 2 were busy for 2.75 h, and 1 for 1.1 h.

**Change.** Keep a dropped edge as a soft order: the scheduler takes the first ticket earlier, and nothing is blocked.

**Gain.** Unknown. I did not trace any failed pass to a missing edge. The `v0/01` scaffold ticket is normal for an empty project (`#plan-shape`).

## Facts of the run

| Item | Value |
| --- | --- |
| Duration | 05:00 to 19:10. Build loop 13 h 50 min. |
| Tickets done | 40 of 82 planned. 0 of 5 follow-ups. |
| Open | 24 ready, 23 blocked, 0 parked |
| Builds | 52: 49 green, 3 stopped |
| Passes | 111: 49 green, 62 red |
| Red passes by class | 34 conflict, 11 judge, 7 looping, 6 code, 4 check infrastructure |
| Red passes by gate, with time | merge 27 (6.8 h), check 17 (6.6 h), review 8 (2.1 h), session cap 7 (4.7 h), grade 3 (0.6 h) |
| Green pass time | 15.0 h |
| Merge-queue conflicts | 9 |
| Red merges onto `main` | 7 |
| Cost | $449: builds $375, held-out writers $48, plan $26 |
| Session cost of red and green passes | $196 red, $175 green |
| Check time | 449 checks, 4.75 h |
| Agent decisions on the board | 162. The run stopped before its end review. |

The rate fell to 12 merges from 13:00 to 19:00. At that rate, the 47 open tickets need about 24 h more. At $11 for each done ticket, they cost about $500 more. Both are estimates.

The run had no budget limit.

## What needed a person

1. Stop 6 leftover processes, and approve it.
2. Decide on the refused follow-ups. The run only wrote a line to its error file.
3. Keep the Mac awake. A watcher did this.
4. Stop the run because of test time. No rule of the run did this.
5. Still open: 7 spec-gap questions from builds (list in `overnight-findings.md`). One needs a person for certain: `v0/02` needs a hosted repository, and the target has no remote.

Nobody acted on the red `main`. The run raised no alarm for it.

## Before you resume

1. Make pipeline changes 2, 3, 4 and 5.
2. Make the target tests fast (change 1, step 1). Do it directly in `werk-v0`, or as a ticket at the front of the board.
3. Check `v0/89`. Its problem is repaired on `main`, so archive it if its checks are green.
4. Move `v0/83` to `v0/86` to the front.
5. Change the cards. Then run a plan over `#v0` once, before the resume. The reason is below.
6. Press Resume. It starts the merge loop only, with no new plan.

**Cards and open tickets.** A change to a card that an open ticket cites blocks that ticket (`#plan-ticket-watch`). `v0/60` cites `#build-conflict-add-only`, `#build-merge-red`, `#build-conflict` and `#build-followup-file`. `v0/80` cites `#build-followup-file`. `v0/74` cites `#plan-tickets-review-order`. `v0/56` cites `#ms-fail-cause`. No open ticket cites the test cards. Only a new plan clears the block. I did not test that second plan.

**What a resume loses.** A stopped build starts again from `main` (`src/run-state.ts`, `resumeOf`). The commits on the branches of `v0/43` (4) and `v0/44` (8) are not used. These builds cost about $15. The branches stay, so you can take the commits by hand. Spent passes still count against the cap.

## Verified and inferred

**Verified by me** against the logs, the code or the target repository:
- All numbers in "Facts of the run". The queries read `board.jsonl`, `pipeline.jsonl`, the check outputs and the session logs.
- The cause of the red `main`.
- The 86% share of test time, from one green merge check.
- The group-only kill, the follow-up order (`nextToBuild`) and the resume behaviour, from the code of this checkout. The checkout has uncommitted changes.

**Taken from other reports, not checked again:**
- The load makes tests 2 times slower or more, and it reached 31.
- One failing test of `v0/88` is tracked nowhere else.
- The measured time of one `werk show` call.
- The causes of the `werk serve` and fake agent leftovers.
- The refusal of `v0/87` and `v0/88`, and the file access check.

**Inferred, not proven:**
- A killed test run had a worker that stopped to make progress. The sum of test times was only 1.2 times the wall time in the `v0/38` kill. A green run is above 3. The test or Bun fault that blocks the worker is not known. A faster suite does not repair this.
- All gains marked "estimate".

**Corrections to other reports:**
- The run cost is $449. The $423 in `overnight-findings.md` does not include the plan.
- There were 6 check kills. `v0-test-time.md` lists 5.
- The double export was not only a mistake of `v0/35`. The add-only merge made it (change 2).

No source was missing. The watcher's "Final state" section and `v0-88-follow-up.md` were complete.
