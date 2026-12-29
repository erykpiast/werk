# Run 9 (#v0): where the cost goes

Snapshot: 27 December, 12:10 CET. The run continues. Total **$428**, 50 tickets merged.
Dollars are list-price equivalents, not a bill.

| Stage | $ | Share | Cache write $ | Cache read $ | Output $ | Model |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Build passes (110 sessions) | 235.5 | 55% | 137 | 55 | 43 | Sonnet 5.6 |
| Grade (115) | 63.8 | 15% | 52 | 3 | 9 | Opus 5.6 |
| Held-out tests, author and binder | 46.4 | 11% | 28 | 4 | 11 | Sonnet 5.6 |
| Plan (one time) | 30.0 | 7% | 23 | 2 | 5 | Sonnet, Opus |
| Run monitor (202) | 22.6 | 5% | 21 | 1 | 1 | Sonnet 5.6 |
| Review (72) | 17.0 | 4% | 12 | 1 | 3 | Sonnet 5.6 |
| Visual check (25) | 7.3 | 2% | 6 | 0 | 1 | Opus 5.6 |
| Merge conflict resolve, arbiter | 4.9 | 1% | not split | not split | not split | Haiku 5.5 |
| **Total** | **428** | | **279 (65%)** | **66 (16%)** | **74 (17%)** | |

- **Models:** Sonnet 5.6 $337 (79%), Opus 5.6 $84 (20%), Haiku 5.5 $5 (1%).
- **Tokens:** cache read 728 million, cache write 71 million, output 7.6 million, uncached input 0.2 million.

## The watch log shows a cost that is too high

The log adds the `build` events to the `session` events. A `build` event is already the sum of its sessions.
At 11:26 the log says $716. The true value is about $392.

- True cost is about $8 per merged ticket, not $16.
- Projection for the full run: about $1,100. This is an estimate for about 130 tickets.

`pipeline.jsonl` also holds 9 `turn` events ($310) since the run start. They repeat the same subagent responses of one chat session.
They are not run cost. They are not in the table. I did not find the cause.

## Drivers inside the build passes ($235.5)

Main agent $187, subagents $48. First passes $166, later passes $70.

1. **The builder gets the ticket text two times.** The first request holds it as the command arguments and again in the skill text.
   532 of 542 builder transcripts on disk show this. One copy is about 52,000 tokens (estimate, 2.6 characters per token).
   The second copy costs about $34.
2. **The prompt is large.** The median is 136 KB. The list of all decided cards is 84 KB (about 32,000 tokens) in each copy.
   "Decisions made during this run" grows from 0 to 44 KB, about 0.9 KB per ticket. The grader gets it too.
3. **The first request is about 136,000 tokens (median).** Besides the prompt, it holds the system prompt, tool definitions, skill and agent lists, and your global instructions.
   About 490 MCP (Model Context Protocol) tool names and their instructions arrive later in the session.
4. **The pass reviews its own work.** `/implement` runs `standards-spec-review` (152 subagents) and `validate` (57 calls).
   Then werk runs grade, review and visual check. Subagents cost $48. The `validate` phase costs $11. The phase after the in-pass review, with its fixes, costs $23.
5. **Cache writes use the 1-hour lifetime.** It costs 2 times the input price. The 5-minute lifetime costs 1.25 times.
   Only 6 of about 2,300 main-agent requests come after a wait of more than 5 minutes.

Long sessions are not the main driver. The median pass takes 6 minutes, and the top 10% of passes hold 21% of pass cost.

## Retries

- 51 of 119 passes end red: 21 on a check, 16 on the grade, 14 on the review.
- All sessions in red passes cost $161 (38% of the run). Much of that work stays in the next pass.
- 18 builds are second builds of a ticket, after a merge conflict or a red main line. They cost $38.

## Other large items

- **Grade:** $0.55 per call on Opus. The median prompt is 100 KB: the diff, the cards and the run decisions.
- **Monitor:** each call writes about 26,000 tokens to the cache for a very short answer.
- **Comparison:** the run of 26 December cost $449 for 40 merged tickets ($11 each). This run costs $8.6 each, plan included.

## Three changes

Savings are against the $428 spent so far. They overlap. Together they are about $150 to $175 (35% to 40%).
Do not change `src/` during this run.

| Change | Saves | Risk |
| --- | --- | --- |
| 1. Use the 5-minute cache in pipeline sessions (`FORCE_PROMPT_CACHING_5M=1`) | about $90 (21%) | A long wait writes the context again (about $3 now). The effect on your subscription limits is unknown. I did not test the variable. Claude Code 2.1.355 contains it. |
| 2. Remove the in-pass review and `validate` from build passes | $50 to $70 (12% to 16%) | More red passes. One red pass costs about $3, so about 18 more red passes remove the saving. |
| 3. Send the ticket text one time, then shorten the card list | $34, plus up to $21 (8% to 13%) | The first part has low risk. With a shorter list, a builder can miss a decided card. |

Not in the three: the grader on Sonnet saves about $30. The risk is a weaker gate.

## Not measured

- The cost of agents outside the pipeline log: the watch session, the map manager, the diagram sync and the stale-card review.
- The real bill or subscription use.
- How many red passes the in-pass review prevents.
- The token kinds of Haiku. `src/cost.ts` has no price for Haiku 5.5.
- About $2 of binder transcripts that a second run of the same binder overwrote.

## Why the run is slow (added 28 December, 00:07 CET)

**The tests are the cause.** The test suite grows with each ticket, and each ticket runs it many times.
A ticket takes 28 minutes in the morning and 61 minutes in the evening. About 40 of the 61 minutes are test runs (estimate).

### Time per merged ticket, in minutes

| Stage | 04:00 to 10:00 | 18:00 to 24:00 |
| --- | ---: | ---: |
| Implement (the builder agent) | 14.6 | 33.8 |
| Held-out tests: bind | 3.2 | 3.9 |
| Held-out tests: run | 3.4 | 5.5 |
| Unit and browser checks, with the wait before a rerun | 0.4 | 8.4 |
| Merge: queue | 2.2 | 2.0 |
| Merge: checks on the merged tree | 0.3 | 3.5 |
| Merge conflict resolve | 1.2 | 2.7 |
| Grade, review, visual (not hidden by a check) | 1.9 | 0.9 |
| Other | 0.3 | 0.4 |
| **Total** | **27.6** | **61.1** |
| Tickets merged per hour | 6.5 | 3.0 |
| Builds that run at the same time (average, limit 3) | 2.8 | 2.6 |
| Passes per ticket | 2.5 | 2.1 |

### Causes, with numbers

1. **The unit suite grows.** `make test` runs 620 tests in 9 s at 07:00, 1,432 tests in 39 s at 14:00, and 1,921 tests in 225 s at 22:00.
   The browser suite runs 19 tests in 8 s at 07:00 and 154 tests in 84 s at 00:00.
2. **Three test files hold 74% of the unit test time.** They are `pipeline/cli/src/plan.test.ts` (168 s), `pipeline/cli/src/run.test.ts` (132 s) and `pipeline/worker/src/heldout.test.ts` (81 s).
3. **The check runs all tests, not only the affected tests.** All 60 `make test` checks after 18:00 run the full suite.
   One non-code file in the change is enough (`coverage.list`, `bun.lock`, `theme.css`). A module that no test reaches does the same.
4. **The builder runs the suites itself.** An evening pass takes 17 minutes, and test commands take 11.6 of them.
   A morning pass takes 6.5 minutes, and test commands take 2.1. The model time stays at about 3 to 4 minutes.
   The builder runs the full unit suite 2.8 times per pass, at 144 s median.
5. **The merge blocks the scheduler.** No build starts while a merge checks. A green merge takes 11 s in the morning and 170 s in the evening.
   This costs 79 build-slot minutes in the evening (7% of the slots).
6. **The load rule holds builds back.** A ticket is free, but the load is too high. This costs 36 slot-minutes in the morning and 60 in the evening (6%).
   The module overlap rule holds back nothing.
7. **Battery, 21:31 to 23:18.** A browser test takes 2.3 times longer than at 18:00 to 21:31. A unit test takes 1.3 times longer.
   More checks also run in parallel then, so I cannot separate the two. Low power mode is off.
8. **A red main line holds merges two times,** for about 32 minutes each (05:08 and 18:34).

More passes per ticket are not a cause. The queue wait is not a cause.

**Next risk:** `make test` has a hard limit of 300 s. The evening runs take 220 to 270 s, and three runs already reach the limit.
38 more tickets add tests, so more runs will reach it. Each one makes a red check and a rerun.

### Money, updated

$772 for 94 merged tickets. The estimate for the full run stays at about $1,100.

| Stage | $ | Share |
| --- | ---: | ---: |
| Build passes | 422 | 55% |
| Grade | 119 | 15% |
| Held-out tests | 88 | 11% |
| Run monitor | 61 | 8% |
| Review, plan, visual, resolve | 83 | 11% |

The monitor share grows (5% at 12:10) because it makes a call each 5 minutes of a pass. Longer passes cost more calls.
A build pass costs $2.29 before the ticket text fix and $2.21 after it. The tickets differ, so this does not show the effect of the fix.

### Three changes for speed

| Change | Effect (estimate) | Risk |
| --- | --- | --- |
| 1. Tell the builder to run only the tests for its own change. The loop runs the full suites. It needs a change in `src/` and a restart of the run loop. | 10 to 15 minutes less per ticket. About 2 to 3 hours less for the rest of this run. | More red passes. One red pass costs about 20 minutes, so one extra red pass per ticket removes most of the gain. |
| 2. Make the three slow test files fast (a ticket or a commit in `werk-v0`). | The suite can drop to about half. About 10 minutes less per ticket. It also moves the 300 s limit away. | The work competes for the machine. A faster test can check less. |
| 3. Restart the run loop with `--check-timeout 600`. | No runs die at the limit. Each one now costs about 10 minutes. | A test run that hangs holds a slot for 10 minutes, not 5. |

Changes 1 and 2 overlap. At 2 to 3 tickets per hour, the 38 remaining tickets need 13 to 19 more hours from 00:00 (estimate).

Later, for the next run: make the affected-test choice work for non-code files, and let builds start while a merge checks.

## Tests: count, speed, parallel runs, monitor (added 28 December, 00:31 CET)

### 1. Count

- **Unit:** 1,962 tests in 297 files in the last full check (`v0-111`, `check-4-1-rerun.txt`, 23:52). `main` now has 299 unit test files.
- **Browser:** 152 tests in the last check (`check-4-4.txt`). `main` has 32 spec files.

### 2. The number is not the main problem. 89 slow tests are.

| Run at 23:57 | Tests | Summed test time | Per test |
| --- | ---: | ---: | ---: |
| `plan.test.ts`, `run.test.ts`, `heldout.test.ts` | 89 | 270 s (71%) | 3 s |
| All other tests | 1,884 | 109 s | 58 ms |

- **Cause:** each of these tests does real work. It makes a git repository, starts a werk server, runs the merge loop with worktrees and `make`, and starts fake agent processes.
- **Not fixed waits:** these files only poll each 5 to 50 ms. `plan.test.ts` takes 116 s in one run and 200 s in another. The machine load changes (now 27 to 30 on 10 cores).

### 3. Parallel runs

The files already run in parallel (`--parallel=4`). The browser tests use 4 workers. The tests inside one file run one after the other.
So the longest file sets the wall time:

| Run | Wall time | Longest file (`plan.test.ts`) | Floor with 4 workers and small files |
| --- | ---: | ---: | ---: |
| 23:57 | 142 s | 116 s | 95 s |
| 22:44 | 195 s | 168 s | 129 s |
| 22:48 | 229 s | 200 s | 147 s |

| Option in Bun 1.4.1 | Result for these tests |
| --- | --- |
| `--concurrent` (tests inside a file) | Not safe. The three files use `onTestFinished`. The Bun docs say it is not supported in concurrent tests. A test process also has only 4 port ranges for trees. |
| `--parallel` above 4 | Fails. `UNIT_WORKERS = 4` divides the ports, and a fifth worker throws an error. The load is also too high. |
| Split the three files into smaller files | Safe by design. Each file gets a fresh global, its own port part and its own temporary folders. Saves about 45 to 80 s per full run (estimate). |
| `--timings` | Starts the slow files first. It does not make a file shorter. |

I did not run a slow file alone, because the load is 29.

### 4. The run monitor cannot see this

- It saw one of the three kills. At 22:54 it said: "`make test` hung in v0/77: werk killed it at its limit, and it takes 4 s on the main line."
- **The 4 s is old.** It comes from two full runs at 04:07 and 04:18. After that, the full run drops `make test` when `make test-coverage` exists (`fullSuiteChecks` in `src/rubric.ts`).
  In `werk-v0`, the coverage run is not the same: it takes about 30 s and checks only each pure file with its own tests.
- So the full unit suite does not run on `main` after a merge. The merge gate still runs it on the merged tree.
- The monitor filed no ticket, because a "hang" gets no ticket. The kills at 23:06 and 23:22 are silent, because it says a thing only one time.
- **As built, it can handle a slow check.** When the median of 5 green full runs is above 120 s, it files a ticket to shorten the tests. It gets no times for `make test`, so this rule cannot start. `make e2e` has a median of 94 s, below the line.
- It cannot fix this bug in werk itself. Its tickets change only `werk-v0`. This needs a fix before the next run.
- The other "overseer" ends stuck agent sessions. It does not judge slow tests.

### One action

**Split the three slow test files into smaller files, as one commit on `werk-v0` `main`.**

- It needs no change in werk and no restart of the loop.
- Effect (estimate): 45 to 80 s less per full run, about 5 to 10 minutes less per ticket, and 1 to 2 hours less for the rest of the run. It also moves the suite away from the 300 s limit.
- Risk: tickets in progress also edit these files (at least 40 commits touch them), so some merges will conflict.
- I found no command in `src/cli.ts` that adds a ticket by hand. An agent must make the commit outside the run, after you agree.
