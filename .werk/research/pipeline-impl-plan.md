# Post-run pipeline improvements: implementation plan

One subagent does one step. Sources: `v0-run-analysis.md`, `merge-design.md`, `run-overseer.md`, `plan-shape-limits.md` (all in this folder).

Status values: todo, in progress, done, blocked.

1. [done] A Haiku session inside the pass resolves a merge conflict, all checks of the ticket judge the result, the add-only merge is removed.
2. [done] The merge queue refuses a combined tree that no pass checked when a check on it fails; the ticket goes back through the conflict path.
3. [done] Kill the whole process tree of a check, a step and a build. This step includes the folder sweep before a tree removal (card `build-folder-reap`, see `decision-audit-pipeline.md`).
4. [done] Tooling picks the tests that a change affects; the builder runs those while it builds; the full suite always runs on main after a merge.
5. [done] A hard time limit for tests, shown to the builder, who is told to keep test time small; a check with no output is killed early.
6. [done] A run monitor in plain code (design A of `run-overseer.md`, acts at 40% of a limit).
7. [done] A follow-up for a red main is built first; a test that passes only on rerun goes to one open flaky-test ticket.
8. [done] Ticket checks accept quoted output and URLs; a refused follow-up is kept on the board as parked.
9. [done] Keep chain limit 6; the program writes a missing order edge as a soft order that delays but never blocks.

## After step 9

- Fix the gaps in `.werk/research/decision-audit-*.md`, contradictions first.
- Grader gap (the grader runs beside the checks today): the user decided that the code changes to follow the cards `pipe-grader` and `build-ticket`. Do not change the cards.

## Notes for the next steps

- Step 1 code: `src/conflict.ts`, `src/conflict-prompt.ts`, and the `resolve` function in `src/build.ts`.
- Step 2 code: the refusal is in `mergeTicket` in `src/merge.ts` (it compares the tree of the merge with the tree of the branch). `resumeOf` in `src/run-state.ts` sends every red merge to `resolveFrom`. `startFrom` stays for a died build and for a green build that never merged.
- Step 3: `mergeTicket` removes its temporary tree in the `finally` block. The folder sweep goes before that removal.
- Step 7: the queue now moves `main` red only on a tree that a pass checked. A red `main` still comes from such a tree (a flaky test or load).
- The audit fix of `build-retry-cap` (green passes do not count): today a red return from the queue costs the green pass, and this cost stops an endless return loop. Keep a limit for these returns.
- 3 tests fail with and without steps 1 and 2: the ticket watch test in `src/log.test.ts`, the G2 test in `src/run.test.ts`, and `src/test-limit.test.ts`.
- Do not run `bun run test` to check a change: it writes to `.werk/test-runs.jsonl`. Run `bun test` with `--timeout=30000`.

## Decisions

The user or the cards did not settle these choices.

Step 1:

1. A pass that only settles a sent-back conflict runs no builder, no final review and no visual judge (alternative: review the merged candidate again); card `#pipe-review-limit`.
2. A pass in which the builder ran, and the tip then conflicted, keeps its final review (alternative: no review); card `#build-tip-in`.
3. When the session cannot settle a sent-back conflict, the builder starts in the same pass (alternative: end the pass, and start the builder in the next one); card `#build-conflict-agent`.
4. When the session fails, the program resets the tree to the conflict that git left, and drops the edits of the session (alternative: keep the partial work for the builder); card `#build-conflict-agent`.
5. The second try continues the same session after any red finding, also when the session said that both sides cannot hold (alternative: stop at that answer); card `#build-conflict-agent`.
6. The session gets `Read`, `Grep`, `Glob`, `Write`, `Edit`, `git`, `make` and `bun install`, with no werk instructions, no build-rule titles and no ask classifier (alternative: the same setup as the builder); card `#agents-instructions`.
7. The static checks of the session write to files and to the pass record, not to check steps (alternative: check steps, which make the pipeline view mark the check as flaky); card `#ms-store`.
8. The session has the same time limit as a builder pass (alternative: a short limit of its own, which step 5 can set); card `#build-conflict-agent`.
9. The program does not compare test titles to find a lost test (alternative: ask the session for a reason when a title disappears, as `merge-design.md` describes); card `#build-conflict-agent`.

Step 2:

1. A merged tree counts as checked when it equals the tree of the branch (alternative: check that `main` did not move since the pass); card `#build-merge-red`.
2. A check that cannot judge the code (timeout, command not found) also refuses an unchecked tree (alternative: merge, because the check does not prove the tree is red); card `#build-merge-red`.
3. The queue does not run a red check again before it refuses (alternative: run it again one time); card `#build-merge-red`.
4. The queue still runs the checks on a tree that a pass checked (alternative: skip them, as `merge-design.md` recommends, which saves queue time); card `#build-merge`.
5. Every red merge keeps the work of the ticket, also a failed step gate, a failed install and a moved `main` (alternative: only a refused red check, and the others start fresh when `main` moved); card `#build-conflict`.
6. A ticket back from any red merge goes first in the queue (alternative: only a conflict goes first); card `#build-conflict`.
7. A return for a red check costs a pass of the cap, and the cap limits the returns (alternative: give the pass back, as for a conflict); card `#build-retry-cap`.
8. When a ticket back for a red check also has a conflict, the builder runs after the resolve session (alternative: no builder, as for a sent-back conflict); card `#build-conflict-agent`.
9. When the merged tree of a sent-back ticket does not install, the builder gets it (alternative: the build ends with an error and the ticket is parked); card `#build-tree-install`.

Step 3:

1. A check or a session at its limit or at a stop gets `SIGKILL` for the whole tree (alternative: `SIGTERM` first and `SIGKILL` after a wait, so that a test can clean up); card `#build-check-reap`.
2. werk does not record the processes of a check while it runs, so only the folder sweep finds a process that left both the group and the tree before the end (alternative: sample the tree during the check); card `#build-check-reap`.
3. A folder sweep also kills what a found process started, also with no path in the folder (alternative: only the processes with a path); card `#build-folder-reap`.
4. A sweep takes only a process that started after werk made the folder (alternative: each process with a path, also a shell or an editor that the person had before); cards `#build-folder-reap` and `#build-agent-reap`.
5. A sweep takes only a folder inside a temporary folder (alternative: each folder that the caller gives); card `#build-folder-reap`.
6. The two kills spare the server in `.werk/serve.lock` and all that it started, but not the tree of the process that kills (alternative: spare only this process and its ancestors); card `#build-folder-reap`.
7. werk sweeps each tree that it removes, also the merge, base check, red sorter, plan, prototype and loop trees (alternative: only the check, step and build folders that the card names); card `#build-folder-reap`.
8. A signal to `werk plan` or `werk loop` first kills what the command started (alternative: the signal only ends the command, and its checks stay); cards `#build-check-reap` and `#build-agent-reap`.

Step 4:

1. werk names the change set to each make target with one setting, `WERK_CHANGED_SINCE` (the commit of `main` that the work builds on), and the tool of the project picks the tests behind the target (alternative: a second target `make test-affected`, or a command that each project declares to werk); cards `#pipe-affected-tests` and `#pipe-check-make`.
2. A target that does not read the setting runs every test (alternative: the pipeline refuses such a project, or the builder picks the tests); card `#pipe-affected-tests`.
3. In the werk repository the browser tests always all run (alternative: `playwright test --only-changed`, which picks no spec for a server change, because the specs import no server code); cards `#how-checks` and `#how-test-browser`.
4. werk adds no links for what the import graph misses, such as a test that starts the program or a module that a folder scan loads (alternative: an import in the test harness that never runs, which picks almost all slow command tests for each source change); card `#pipe-affected-tests`.
5. The run loop does the full run on a detached tree on this machine (alternative: hosted CI as `#how-ci` says, which a target with no remote cannot use); card `#build-full-suite-main`.
6. The full suite is each check that is not static, from all done tickets on the board, without `make test` when `make test-coverage` is there (alternative: the five targets of the rubric, which fail in a project that lacks one); cards `#build-full-suite-main` and `#pipe-rubric-checks`.
7. One full run goes at a time and covers the merges made during it (alternative: one run for each merge, at the same time); card `#build-full-suite-main`.
8. A red check of a full run runs one time more, and then files a follow-up for the red `main` (alternative: file on the first red result); card `#build-full-suite-main`.
9. A full run files no second follow-up while one is open, and no more than 2 after the last green full run; the reason of gate G2 then says that `main` is red (alternative: one follow-up for each red run, which can loop without an end); cards `#build-full-suite-main` and `#build-followup-file`.
10. A follow-up for a red `main` runs every test in its pass and in its merge (alternative: the affected tests, where a ticket that changes nothing runs no test and passes); cards `#pipe-affected-tests` and `#build-merge-red`.
11. The run on the base commit masks no red test of such a follow-up (alternative: mask as for each ticket, which hides the red test that the ticket must repair); card `#build-failure-record`.
12. The run on the base commit stays a run of every test (alternative: the same pick as the pass, which picks no test on the base commit); card `#build-failure-record`.
13. `werk loop` gets no change set, because it merges nothing and so has no full run (alternative: the same setting); card `#pipe-affected-tests`.

Step 5:

1. A test check (a make target that is not lint or typecheck) ends at its limit, 300 s by default, on a busy machine too (alternative: keep up to 3 rounds and tell the builder only the quiet number); card `#build-check-load-limit`.
2. A lint check, a typecheck, an install and each command that is not a make target keep the 3 rounds (alternative: a hard limit for each command); card `#build-check-load-limit`.
3. One unit test has 15 s at any load (alternative: the limit grows to 45 s with load, as before); card `#build-test-limit-load`.
4. The builder is told to keep each new test under 5 s alone, one third of the limit (alternative: give only the 15 s limit); card `#build-implement`.
5. The builder also gets the time of each test check in the last full run on `main` (alternative: give only the limits); card `#build-implement`.
6. The run on the base commit keeps the 3 rounds, because it judges no work of a builder (alternative: the same hard limit, which masks nothing after a kill); card `#build-failure-record`.
7. The full run uses the same hard limit, and runs a check that werk killed one more time on a quiet machine (alternative: a longer limit for the full run); card `#build-full-suite-main`.
8. The merge queue does not run a killed check again (alternative: one more run, as the full run does); card `#build-merge-red`.
9. A kill at a limit stays check infrastructure and costs no pass of the cap (alternative: charge the ticket, because the limit is now hard); card `#ms-fail-cause`.
10. A check is stuck after 120 s with no output and with CPU time of at most 1.2 s in that window (alternative: end it on silence alone, which can kill a quiet healthy runner); no card holds this rule.
11. `WERK_CHECK_SILENCE_MS` changes the silence limit and 0 turns it off, for work outside the processes of the check (alternative: a run flag, or no setting); card `#how-env-prefix`.

Step 6:

1. The run monitor is design A, plain code inside the merge loop, apart from the overseer (alternative: design B with one agent per finding, or design C with a watcher agent); a new card under `#build-merge`, next to `#build-overseer`.
2. It acts when the median of the last 5 green full runs of the run is over 40% of the limit of a test check (alternative: 50%, or the times of pass checks, which run only the affected tests); the new monitor card.
3. It measures test checks only, not lint and typecheck (alternative: read their times from the pass records); the new monitor card.
4. The limit stays hard, as step 5 decided, so the design's "keep the rounds" does not apply to a test check (alternative: give the rounds back); card `#build-check-load-limit`.
5. A monitor ticket takes the next free slot, ignores module overlap and holds no other ticket back (alternative: start no new build until it starts); card `#st-build-parallel`.
6. No other ticket merges while a repair of a red main line builds, merges or can start (alternative: merge as now); cards `#build-merge` and `#build-merge-red`.
7. The monitor replaces the follow-up that the merge queue filed for a red merge check, and the next full run also runs each red static check again (alternative: keep both filers, which gives two tickets for one problem); card `#build-merge-red`.
8. One problem gets at most 3 tickets in a run and none after 2 merged tickets in a row with no effect, also for a red main line (alternative: keep the old rule of 2 after the last green full run, with no total limit); card `#build-full-suite-main`.
9. The monitor tells the person on the board, on the plan card, in the digest and on stderr (alternative: also a phone message, for which the product has no channel); cards `#build-run-digest` and `#ui-board`.
10. The ticket for a slow check lets the builder shorten tests, but each behaviour stays checked (alternative: let the builder delete any slow test); the new monitor card.
11. A hang is a silence kill, or a limit kill of a check whose median is under the line; the monitor tells it and files no ticket for it (alternative: a ticket for each hang); the new monitor card.
12. A full run that kills a slow check gives the problem to the slow-check ticket and not to a red-main ticket (alternative: both tickets); cards `#build-full-suite-main` and `#build-check-load-limit`.
13. When only tickets of another monitor problem merged before a red full run, the monitor tells the person and files nothing (alternative: file a red-main ticket, which can start a chain of repair tickets); the new monitor card.
14. The monitor looks after each build, merge and full run, not after each check inside a build (alternative: a call from the builder loop); the new monitor card.
15. Of the three later signals, only the slow tests are built, as evidence in the slow-check ticket (alternative: also tell a refused ticket and a long time with no merge); the new monitor card.
16. A process that a check leaves behind is told; one that an agent session or a folder sweep finds is not (alternative: tell each kill); card `#build-agent-reap`.
17. A slow-check ticket follows no ticket, has no held-out steps and names the module `tests`, and a red-main ticket still follows the merged ticket (alternative: give the slow-check ticket the last merged ticket as its source); card `#build-followup-file`.

Step 7:

1. All flaky tests of a run are one problem of the run monitor, with its limits: one open ticket, at most 3 tickets in a run, none after 2 merged tickets in a row that left a listed test flaky, and none after a parked or refused one (alternative: one ticket for each test, or no limit); card `#build-flaky-ticket`.
2. werk files the ticket at the first flaky test, as the card says (alternative: after one test is flaky in 3 tickets, as `run-overseer.md` says); card `#build-flaky-ticket`.
3. The flaky-test ticket gets the front place of each monitor ticket, after a repair of a red main line, and holds no merge (alternative: behind all ready tickets, where follow-ups waited for hours); card `#st-build-parallel`.
4. Three things add a test: a builder pass, the rerun of a full run, and a red merge check when the full run on the same commit is green (alternative: builder passes only, as the card says); card `#build-flaky-ticket`.
5. A test of a ticket that did not merge waits until the main line's files hold its title, or until a ticket that saw it merges (alternative: file at once, and the builder can find no test); card `#build-flaky-ticket`.
6. A flaky test in a pass or a merge of a monitor ticket adds nothing (alternative: count it, which lets a repair file the next repair); card `#build-flaky-ticket`.
7. A check that is green on its rerun and names no test gets a message to the person and no ticket (alternative: a ticket for the check); card `#build-flaky-ticket`.
8. A ticket lists at most 12 tests, and the rest wait for the next ticket (alternative: cut the names until all fit); card `#build-flaky-ticket`.
9. The flaky-test ticket follows the ticket that saw its first test (alternative: it follows none, as the slow-check ticket); card `#build-followup-file`.
10. The flaky-test ticket runs the affected tests only (alternative: every test, as a repair of a red main line); card `#pipe-affected-tests`.

Step 8:

1. Quoted output is a fenced block with any label and a block-quote line; a path in inline code or in double quotes still fails (alternative: skip those too, which lets almost each named path through); card `#plan-ticket-checks`.
2. A fence that no line closes quotes nothing (alternative: quote to the end, as Markdown does, which lets one stray fence switch the checks off); card `#plan-ticket-checks`.
3. Quoted text also holds no header line, section heading or criterion of the ticket (alternative: skip it only in the path check, where a `## Checks` line in a red output replaces the checks of the ticket); card `#plan-ticket-checks`.
4. A web address has a scheme, `www.`, an encoded byte, a host name first, or a leading `/` outside a disk folder such as `/Users/` or `/tmp/` (alternative: only a scheme and `www.`, or each leading `/`); card `#plan-ticket-checks`.
5. A follow-up quotes red output word for word, without colour codes, and no code cuts a path any more (alternative: keep the cut to file names, which changes URLs and test names); cards `#build-merge-red-follow-ticket-paths` and `#build-merge-red-follow-ticket-shows-tail`.
6. A grader gap goes into a block quote and the failed user paths go into a fenced block (alternative: plain prose with cut paths); cards `#build-grade-defer` and `#val-heldout-final-followup`.
7. A refused follow-up gets the same `stuck` hold as each parked ticket, with the failed checks in its reason (alternative: a hold of its own, which the digest, the monitor and the measures must then learn); cards `#build-followup-file` and `#build-stuck-park`.
8. Each kind of follow-up is parked, and a refused ticket of a plan stays off the board (alternative: park plan tickets too, but a plan writes those again); card `#plan-ticket-checks`.
9. The `refused` rules of the run monitor are gone, and its parked rule closes the problem (alternative: keep both); the new monitor card.

Step 9:

The user decided the chain limit (6) and the soft order that delays and never blocks. These choices are new.

1. Only an edge that the shape check refuses becomes a soft order, and an edge that makes a cycle is still dropped (alternative: write a cycle edge as a soft order too, which gives two opposite orders); card `#plan-tickets-review-order`.
2. The program judges soft edges after all `blocked_by` edges, so no soft order says the reverse of the final order or of an earlier soft order (alternative: judge each in report order, where a later `blocked_by` can say the reverse); card `#plan-tickets-review-order`.
3. A person's trigger, a ticket already in building and a ticket of the run monitor do not wait for a soft order (alternative: the trigger waits too, and the click then does nothing); card `#build-parallel`.
4. A parked, held, archived or missing ticket in `after` does not hold the other ticket and does not move it back in the order (alternative: each unmerged one moves it back); card `#build-parallel`.
5. The soft order sorts ready tickets inside each group, so triggered tickets and tickets of a stopped run keep their place in front (alternative: the soft order comes before these groups); card `#build-parallel`.
6. The builder line names the other ticket by id and title (alternative: keep the sentence of the reviewer on the ticket and show it); card `#build-implement`.
7. A third line tells the ticket to use a part that merged, and to keep no stand-in (alternative: two lines only, and a ticket that started too early keeps its stand-in); card `#build-implement`.
8. The grader gets the same lines and counts that work as in scope (alternative: tell the builder only, and the scope line can fail the connection); card `#pipe-grader`.
9. The end detail of the plan does not name a soft order (alternative: one sentence for each, which is 36 sentences for the v0 plan); card `#plan-tickets-review-order`.
10. A replan computes soft orders from its own review and keeps no old one (alternative: keep the old lines of open tickets); card `#plan-tickets-review-order`.
11. The `after:` line does not count toward the size limit of a ticket (alternative: count it, and a ticket near the limit drops off the board); card `#plan-ticket-checks`.

## Card changes that the code needs

The map agent writes these. A developer agent cannot.

- `#build-conflict-agent` says that the session "gets only the conflicted files". The code also gives it the commit messages of both sides, and lets it fix a static error in any file.
- `#build-conflict-agent` says that the rule "holds at the merge queue". The queue runs no session: a queue conflict goes back, and the next pass runs the session.
- `#pipe-model-per-role` does not name the smallest model. The resolve session runs on Haiku.
- `#build-merge-red` and `#build-merge` say that a red check does not stop the merge. It now stops the merge when no pass checked the merged tree.
- `#pipe-ticket-moves` must add this red check to the causes of the move from `merging` to `building`.
- `#build-conflict` speaks only of a merge that git cannot make. The same path (keep the branch, merge next) now holds for every red merge.
- `#build-folder-reap` and `#build-agent-reap` must name the limits of the sweep: only processes younger than the folder, only temporary folders, never the server of the project. `#build-folder-reap` must also say that the sweep takes what a found process started.
- `#pipe-affected-tests` must name the contract: werk gives each make target the commit that the work starts from, and a target that does not read it runs every test. A follow-up for a red `main` is the exception.
- `#build-full-suite-main` must say: one run at a time covers several merges; a red run files a follow-up; after 2 follow-ups a person looks.
- `#build-merge-red` and `#build-followup-file`: the full run also files a follow-up, and such a ticket runs every test.
- `#how-test-runner` and `#how-devex-tasks`: the unit test run of werk takes a change set, and the browser tests always all run.
- `#build-check-load-limit` must say that the rounds do not apply to a test check. The full run runs a killed check one more time, and the run on the base commit keeps the rounds.
- `#build-test-limit-load` no longer holds: one unit test has one limit at any load. Remove the card or reverse it.
- A new card for the silent check: no output and no CPU time for 120 s ends the check, as check infrastructure.
- A new card, or `#build-implement`: the builder gets the time limits and the time of the last full run, and is told to keep test time small.
- A new card under `#build-merge`: the run monitor, its two problem tickets (slow check, red main line), what it tells, and its limits (step 6 decisions 1 to 3 and 10 to 15).
- `#build-merge-red` and `#build-merge`: the merge queue files no follow-up; the full run runs the red check again and the run monitor files one ticket; other merges wait while that repair goes on.
- `#build-full-suite-main`: a red main line has at most 3 tickets in a run.
- `#build-followup-file`: a ticket of the run monitor can follow no ticket.
- `#st-build-parallel`: a ticket of the run monitor builds first and ignores module overlap.
- `#build-run-digest`: the digest lists what the run monitor filed and told.
- `#plan-ticket-checks`: paths are allowed in each fenced block and block quote, not only a block labelled `stack`; a web address is not a path; quoted text holds no header or heading; a refused follow-up goes on the board parked (step 8 decisions 1 to 4, 7 and 8).
- `#build-merge-red-follow-ticket-paths` no longer holds: no path is replaced. Remove the card or reverse it. `#build-merge-red-follow-ticket-shows-tail` must say that only colour codes go.
- `#build-grade-defer`: a gap is quoted word for word, with no cut to a file name; a follow-up that fails its checks is parked, not dropped.
- `#build-followup-file`: a follow-up that fails its checks goes on the board parked, and a person repairs it or archives it.
- `#build-flaky-ticket`: the run monitor files it; a full run and a merge also add tests; the limits, the 12 tests, the wait for the main line and the message for a check with no test name (step 7 decisions 1 to 8). Its "one open ticket" is for one run.
- `#plan-tickets-review-order`: an edge that fails the shape check is now a soft order (`after:`), not a dropped edge; the end detail names only cycles.
- `#build-parallel`: a ready ticket waits while a ticket in its `after` is building or merging, and comes behind ready tickets with no unmerged one; a person's trigger does not wait.
- `#plan-ticket-checks` and the card of the ticket format: `after:` is an optional header line that only the program writes, outside the size limit.
- `#build-implement` and `#pipe-grader`: both get the lines of a soft order.

## Notes for step 5

- The pass checks and the merge checks now run the affected tests. The full run (`src/main-run.ts`) and the base run (`src/check-baseline.ts`) run every test. All four go through `runCheck` with the limit of the check, so a limit for an affected run can be too short for a full run.
- The change setting is `CHANGED_SINCE_ENV` in `src/rubric.ts`. The builder text is `testsSection` in `src/build-prompt.ts`. Put the time limit there.
- `.werk/test-runs.jsonl` records affected runs and full runs in the same way. A duration from that file cannot tell them apart.
- A full run writes no step to `pipeline.jsonl`. It writes output files to `.werk/runs/<run>-main/` and one board event `run.full-suite` at its end. It writes no start event, so the monitor of step 6 cannot see it while it runs.
- The import graph of `bun test --changed` misses the verb modules (a folder scan loads them) and the tests that start the program. In a copy, a change of `src/board.ts` picked 47 of 142 test files, and a change of `src/verbs.ts` picked 1.
- Step 7: a follow-up for a red `main` has `redMain: true` on its ticket. Both `fileRedCheckFollowUp` paths set it. `nextToBuild` in `src/run-state.ts` can put it first. A full run that is green on its rerun records nothing about the flaky test.
- After step 4, the full suite has the same 3 failures as before (2217 pass).

## Notes for step 4

- `src/reap.ts` has the two kills: `killTree` (tree of a child) and `reap` (folders). A new pipeline command goes through `runCheck` or `runHeadless`, and both kill the tree. A new tree that werk removes needs `reap([tree])` before the removal.
- Step 5 (silent check): call the local `kill()` in `runCheck`. It kills the whole tree.
- A sweep costs one `lsof` call (about 0.1 s). A check costs one `ps` call at its end.
- Open gaps: a run that dies (`SIGKILL` or power loss) sweeps nothing, and its folders stay. The stop of a run sends `SIGTERM` to the group, so an agent can end before werk walks its tree. A tool call of that agent with no path in a folder then stays. No report of old orphans at run start exists.
- The test fixes in `werk-v0` (end the fake agent when its stdin closes) are not part of this step.
- After step 3, the full suite has the same 3 failures as before (2207 pass).

## Notes for step 6

- Limits: `CHECK_TIMEOUT_MS` and `CHECK_SILENCE_MS` in `src/loop.ts`; a run sets the check limit with `--check-timeout`. `isTestCheck` in `src/rubric.ts` says which checks have a hard limit. The 40% line of a 300 s limit is 120 s.
- The builder brief has the limits (`limitsSection` in `src/build-prompt.ts`). The monitor does not have to add them.
- The board event `run.full-suite` now has `checks: [{cmd, ms, ok, limit?}]`. `lastCheckTimes` in `src/run-state.ts` reads the latest green or killed time of each check. These runs run every test, so they are the measure of the suite. The times of pass checks and merge checks in `pipeline.jsonl` are of affected tests only.
- A check that werk killed has `limit: true` on its `CheckResult`. `infra` says which limit. A step event in `pipeline.jsonl` does not record it; the output file ends with `[killed after ...]`.
- The record still holds no load, so a slow suite and a busy machine look the same in one measurement. Use a median.
- The silence rule does not end a runner that hangs and uses the processor. v0 saw this (`v0-test-time.md`). The hard limit ends it. A monitor signal "killed at the limit, median far below it" finds it.
- After step 5 one full run gave 2228 pass and 4 fail: the same 3 as before and one new one. `run.test.ts` "werk run returns once the loop has started" failed one time in the full parallel run, when `--stop` killed `git worktree add`. It passed 3 times alone.

## Notes for step 7

- "A follow-up for a red main is built first" is done in step 6: `nextToBuild` and `nextToMerge` in `src/run-state.ts` take `redMain` tickets first. Step 7 has only the flaky-test ticket left.
- The rules are in `src/run-monitor.ts` (pure), the actions in `src/run-monitor-run.ts`. A flaky-test ticket is one more problem there: give it one key, and file it with `fileMonitorTicket` in `src/follow-up.ts`. The `monitor` field then gives it the front of the queue, no step author and the limits.
- The merge queue files nothing now. A check that is red at a merge and green in the full run is a flaky signal that nothing takes: see `failedChecks` on `ticket.merge` and `.werk/runs/<build>/merge-<seq>-<n>.txt`.
- A full run that is red, then green on its rerun, returns only the rerun. The first output is in `.werk/runs/<run>-main/<commit>-<n>.txt`. A pass records `flakyChecks` and `flakyTests`.
- A test that fails in three tickets (design A) is the trigger in `run-overseer.md`; the plan says one open ticket.
- Step 8: a monitor ticket that fails the ticket checks is told one time (`<key>:refused`) and is not on the board. If step 8 parks a refused ticket, the parked rule of the monitor covers it, and the `refused` rule can go.
- After step 6, the full suite has 4 failures (2263 pass): the same 3 as before, and `heldout.test.ts` "a failed group leaves its steps not run", which passes alone.

## Notes for step 8

- "A follow-up for a red main is built first" (step 6) is checked: `nextToBuild` and `nextToMerge` take `redMain` tickets first, and only `fileRedCheckFollowUp` sets `redMain`.
- Flaky-test code: `src/flaky-ticket.ts` (pure, on the coverage list), `flakyActions` in `src/run-monitor.ts`, `listFlaky` in `src/run-monitor-run.ts`. The ticket's tests are in the `flaky` field of `ticket.planned` and `ticket.revised`.
- The flaky-test ticket holds test names in a code block. A name that the path check reads as a file path (after `bareFileNames`) refuses the ticket, and `flaky-tests:refused` then stops the problem for the run. Make the ticket check skip quoted blocks, and check this ticket too.
- If step 8 parks a refused ticket on the board, the `refused` rules in `flakyActions` and `slowActions` can go, because the parked rule covers them.
- After step 7, the full suite gave 2285 pass and 3 fail: the ticket watch test in `src/log.test.ts`, the G2 test in `src/run.test.ts`, and `src/test-limit.test.ts`.
- `node src/cli.ts` fails on Node 25 (a parameter property in `src/ticket-subverbs.ts`). `bun src/cli.ts` works. Step 7 did not change it.
- After step 8, the full suite gave 3 fails: the same 3 as before (2295 pass before two test fixes of step 8).

## Notes for step 9

- The order edges are in `checkTicketSet` in `src/ticket.ts` (the `blocked_by` check) and in `src/plan-shape.ts` and `src/plan-outline.ts`. `placeTickets` in `src/ticket-place.ts` writes `blockedBy` to the board.
- `parseTicket` now reads header lines and headings outside quoted output only (`src/quoted.ts`). A new header line for a soft order must go into `HEADER_LINES` or stay optional.
- `nextToBuild` in `src/run-state.ts` picks the next ticket. A soft order can sort there and must not use `openBlockers`, which blocks.
- A follow-up is always on the board now. `placeFollowUp` returns only the failed checks.
- Open gap, not from step 8: the ticket watch can replace the `stuck` hold of a parked ticket with `cited-changed`, and no plan lifts it for a follow-up.
- `v0/87.md` and `v0/88.md` in `.werk/tickets/v0/` now pass the checks. They are not on the board. A new plan of `v0` can overwrite them.

## After step 9: notes

- Code of step 9: `orderEdges` in `src/plan-outline.ts`, `addOrder` in `src/plan-ticket-step.ts`, `nextToBuild` in `src/run-state.ts`, `softOrderSection` in `src/build-prompt.ts`.
- A replay of the v0 review answer gives 38 `blocked_by` edges, 36 soft orders, 0 refused and a longest chain of 6. The v0 board has no `after` lines; a new plan writes them.
- Open gap: a ticket that started before its needed ticket merged, and gets no later pass, merges with its stand-in. No ticket connects it.
- Open gap: the reviewer reads only the tickets of the new outline, so a replan finds no order to a ticket that already started.
- Full checks after step 9: type check clean; lint 9 warnings and no error; unit tests 2317 pass and 3 fail (the same 3 as before); browser tests 59 pass and 3 fail.
- The 3 browser failures also occur on a copy of `HEAD`: `e2e/fixtures/werk/board.jsonl` moves `demo/02` from blocked to building, and the board refuses that move.
- `make check` is not green: the coverage gate fails for `src/pipeline.ts` (87.0%) and `src/cost.ts` (89.0%), and `src/log.test.ts` fails when run alone. Step 9 changed none of these files.

## After step 9: an agent judges a finding of the run monitor

The user chose option 0 of the card `#build-run-monitor`: plain code finds the signal, and a short agent session judges each finding. This replaces step 6 decision 1 (design A). Plain code keeps the signals, the lines, the limits and the duplicate rules. Code: `src/monitor-judge.ts` (pure), `judgeFinding` in `src/run-monitor-run.ts`, `judge` in `src/run.ts`.

1. A slow check uses the session, because the times do not say which tests take the time or why (alternative: the template ticket); card `#build-run-monitor`.
2. Flaky tests use one session for the whole list, because the names do not give the cause and some tests can be false signals (alternative: the list ticket with no session, or one session for each test); card `#build-flaky-ticket`.
3. A red main line uses no session: merges wait while its repair is open, its ticket quotes the red output, and the check was red two times (alternative: a session, which adds its time to the merge hold); card `#build-run-monitor`.
4. The session runs beside the builds and merges, one at a time, and the run does not end while it runs (alternative: hold the free build slot until the ticket is on the board); card `#st-build-parallel`.
5. The session runs on Sonnet with `Read`, `Grep` and `Glob` only, in a throwaway tree of the main line with the output files, has a limit of 10 minutes and of 3 minutes of silence, and counts in the run budget (alternative: Opus, or the limit of a builder pass); card `#st-model-per-role`.
6. The agent writes the title, the cause, the changes, the evidence and at most 3 criteria; the program keeps the numbers, the test list, the rules, its criteria and the checks, so the agent cannot weaken them (alternative: the agent writes the whole ticket); card `#build-run-monitor`.
7. A file name stands only in the quoted evidence block, so the rule "no file paths" holds for the prose (alternative: quote the whole text of the agent, which switches the check off); card `#plan-ticket-checks`.
8. An answer that fails the ticket checks gets one second try with no tools; a session that fails, times out or gives no usable answer leaves the template ticket, and the person is told (alternative: park that ticket for a person, or file nothing and judge again at the next look); card `#build-run-monitor`.
9. A slow check that the agent refuses is told one time and is not judged again in the run (alternative: judge again after 5 new measurements); card `#build-run-monitor`.
10. A flaky test that the agent skips gets no ticket in the run, also when it is flaky again (alternative: judge it again at its next sighting); card `#build-flaky-ticket`.
11. A waiting ticket keeps the words of the agent and gets the new times or tests from the program; no second session judges a later test (alternative: a new session for each change); card `#build-run-monitor`.
12. A stopped run files nothing for a finding under judgement, and the next run finds the same signal in the record (alternative: file the template ticket at the stop); card `#build-run-monitor`.
13. The verdict is a board event, `run.judged`, and a full run records the output file of each check for the session to read (alternative: keep the verdict in memory, which a restart loses); card `#ms-store`.

One real session on the v0 record (the signal at 15:51 UTC: median 147 s) took 58 s and cost $0.33. It wrote "Run command tests in-process and stop lock tests from waiting 3 s each". The ticket passed the ticket checks. Its prompt then got two more rules: do not repeat the criteria of the program, and do not name the evidence folder. No second run checked these two rules.

Card changes: the new card of the run monitor (under `#build-merge`) must say that a session judges a slow check and flaky tests, with decisions 1 to 4, 8 to 11. `#build-flaky-ticket` must say that a skipped test gets no ticket. `#pipe-model-per-role` must name this role.
