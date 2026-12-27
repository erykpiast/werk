# Run monitor: a design for problems that the run finds in itself

Design only, 2026-12-26. No code or card changed. No run started.

## Answer

1. Build a **run monitor**: a small program inside the merge loop. It reads the run's logs after each check, build and merge. For each problem it files one ticket that builds first, or it tells you.
2. It needs no model to find the problems of this run that matter: slow checks, a red main line, and flaky tests.
3. Tell each builder the time limits, with numbers that the program fills in. This is prevention. The monitor is repair.
4. The monitor can repair **the project only**. A ticket builds in the target repository. It cannot repair a werk bug (the add-only merge) or the machine. The monitor sends those to you.

The name "overseer" is taken. `#build-overseer` ends stuck agent sessions. This design uses "run monitor".

## Part 1: the builder sees the limits

The program adds this block to each builder brief. It reads the numbers from the check settings and from the last green runs.

```
## Check limits
- `make test`: the run stops it at 300 s. It takes 133 s on the main line now.
- One unit test: 15 s.
- Your tests add to these times.
```

The prompt holds the words. The program holds the numbers.

A limit alone is not enough. It hits the ticket that goes over the line, not the 30 tickets that filled the time. So the monitor acts at a lower line, before the limit.

Two facts make the limit soft today:

| Card | What it does |
| --- | --- |
| `#build-check-load-limit` | A busy machine gets up to 3 rounds, so 300 s becomes 900 s |
| `#build-test-limit-load` | The limit for one test grows from 15 s to 45 s with load |

## Part 2: what the monitor watches

All signals are counts or comparisons.

| Signal | Source | Recorded today | Response |
| --- | --- | --- | --- |
| Median of the last 5 green runs of a check is over 40% of its limit | check duration | duration yes; limit and load no | ticket |
| Main line is red: a merge was red, **and** one new run on the tip is red | merge record, one rerun | merge record yes | ticket |
| One test is flaky in 3 tickets | red, then green on rerun | yes, on the pass record | ticket |
| A check stops at its limit, but its median is far below it (a hang) | check output, median | yes | tell you |
| A process is left after a check or a build | the path match that `#build-agent-reap` uses | no | the program stops it, then tells you |

Three more signals are cheap. Add them after the first run.

| Signal | Response |
| --- | --- |
| A single test uses more than a third of its limit (`slowTests` exists on the pass record) | add it as evidence to the slow-check ticket |
| The ticket check refuses a ticket | board record, tell you |
| No merge for N hours, or a high share of red passes | tell you |

Each project gets these signals with no setup. They use only checks, times and test results. A check can also print its own lines, as `slow test:` does now.

## Part 3: what it may and may not do

**May**

1. File one ticket for each problem, at the front of the queue.
2. Add new evidence to that ticket while it is open. `fileDecisionFollowUp` does this today for a rework ticket.
3. Write a finding to the board log, and show it on the board and in the digest.
4. Stop processes that werk's own checks left behind, by the existing path match.
5. Hold merges while the main line is red (decision 4).

**May not**

1. Change code, checks, limits or cards.
2. Stop, restart or re-plan a run.
3. Archive or move another ticket.
4. File more than the cap.
5. Write the map. A decision in the fix ticket takes the normal route.

## Part 4: no duplicates, no endless loop

The key of a problem is its kind plus its subject, for example `slow-check:make test`.

| Rule | Effect |
| --- | --- |
| One open ticket for each key | New evidence goes into that ticket |
| After its merge, the monitor needs 5 new measurements | Old numbers do not file a second ticket |
| At most 3 tickets for each key in a run | Repeated repair is allowed, but it ends |
| 2 merged tickets in a row that do not bring the number under the line | The monitor stops for that key and tells you |
| A monitor ticket never files a second key from its own build or merge | No chain of repair tickets |

A parked monitor ticket also closes its key, and the monitor tells you.

The check is the judge, not the builder. The monitor measures again after the merge.

## Part 5: three traps in the current code

The monitor does not work if these stay.

1. **The baseline hides a red main line.** A test that is red on the base commit does not fail a pass (`#build-baseline`). A ticket that repairs a red main line can then merge with no repair. Turn this rule off for the tests that the ticket names.
2. **A front ticket can wait for a long time.** A ticket with no module list overlaps each ticket, so it builds alone. `nextToBuild` then takes other tickets first. A speed ticket touches many test files.
3. **Quoted output can get the ticket refused.** This happened to `v0/87` and `v0/88`. `#plan-ticket-checks` already allows a `stack` block. The code does not.

A fourth point is small. A monitor ticket has no source ticket. It needs its own mark, so that no held-out test writer starts for it and no quality measure counts it as an escape.

## Three options

### A. Rules in the program (recommended)

The program finds the signal and fills a ticket from a template. The builder does the research, as it does for each ticket.

Example, with the times of this run:

1. At 11:33 the median of `make test` is 133 s. This is over 120 s (40% of 300 s). 23 tickets are merged.
2. The program files "Make `make test` take less than 120 s", with the last timings and slow tests.
3. The next free slot builds it. An average build of this run took 42 minutes.

A 50% line fires at 16:07, with 35 tickets merged. The watcher wrote down this risk at 16:45. These times come from the logs of this run. The gain of the fix ticket is not known.

The first stop at the limit, at 07:26, is a different signal. The median was less than 60 s then, so it was a hang, not a slow suite.

- Good: no model cost to watch. The same input gives the same ticket. Tests can replay this run's logs.
- Bad: it finds only the problems that someone listed.

### B. Rules, plus one short agent for each finding

The program finds the signal. A read-only session gets the evidence and answers: file, ignore, or tell you. It also writes the ticket text.

Example:

1. The same signal fires at 11:33.
2. The agent reads the check output. It sees that a few test files that start the program use most of the time.
3. It writes "Run these command tests in the test process", and the program files it.

- Good: a better ticket, and it can reject a false signal.
- Bad: one more session and one more thing that can fail. The builder reads the same files again.

### C. A watcher agent

A session wakes every 30 minutes, reads the logs, and files tickets through one command. This is the hand watcher of this run, with the right to file.

Example:

1. At 18:40 it reads that merge `9ec137bf` failed all four checks.
2. It files a repair ticket for the main line.
3. It also sees that the add-only merge made the fault. It cannot repair werk, so it tells you.

- Good: it can find a problem that no rule lists.
- Bad: the cost grows with the hours, not with the problems. Two runs can give two results. The watcher can stall or reach a usage limit. `#build-overseer` rejected an AI watcher for similar reasons.

### Comparison

| | A | B | C |
| --- | --- | --- | --- |
| Model cost to watch, 14 h run | $0 | under $1 for each finding | $6 to $30 |
| Finds an unlisted problem | no | no | yes |
| Same result each time | yes | no | no |
| Work to build | M | M, plus a prompt | M, plus a schedule |

The costs of B and C are estimates. I did not measure them.

Each fix ticket costs about one build. The median build of this run cost $6.66. With 3 tickets for one key, the cost is about $20 (estimate). The run's budget counts it.

**Recommendation: A.** Make each finding one board record. You can then add B later for signals that need judgement, such as "no merge for 3 hours", without a change to A.

## Relation to follow-ups

| Name | Who starts it | About | Change |
| --- | --- | --- | --- |
| Follow-up ticket: red merge check (`#build-merge-red`) | the merge loop, one for each merge | the run's health | the monitor takes it over: one ticket for each problem, at the front |
| Follow-up ticket: grade gap or held-out step | the pipeline | what one ticket built | none |
| Change request (`#ms-outcome-followup`) | you | finished work that you want changed | none |
| Monitor ticket | the monitor | the run's health | new |

Today red-check follow-ups build after all other ready tickets. In this run, 0 of 5 built.

## Cards that a yes changes

- A new card under `#build-merge` for the monitor.
- `#build-merge-red`: the follow-up goes by problem, not by merge.
- `#build-baseline`: it does not apply to the tests that a monitor ticket names.
- `#build-check-load-limit`: only if decision 2 makes the limit hard.
- `#build-run-digest`: the digest lists the findings.

A change to a card that an open `v0` ticket cites blocks that ticket (`#plan-ticket-watch`).

## Decisions for you

**Before a build**

| # | Question | Options | My recommendation |
| --- | --- | --- | --- |
| 1 | Which design? | A, B or C | A |
| 2 | Where are the lines? | Act at 40% or 50%. Limit hard at 300 s, or keep the rounds for a busy machine | Act at 40%. Keep the rounds. Tell the builder 300 s. A hard limit at a load of 31 stops good code |
| 3 | How does a fix ticket get a slot? | (a) No new build until it starts. (b) It takes the next free slot and ignores module overlap | (b). Conflicts cost time, not passes, and you accept repeated repair |
| 4 | Do merges wait while the main line is red? | (a) Hold other merges until the repair merges. (b) Merge as now | (a). This changes "a red check does not stop the merge" for this one case |
| 5 | Does the monitor replace the red-merge follow-up? | (a) Yes. (b) Keep both | (a). Two filers make two tickets for one problem |

**Can wait**

| # | Question | My recommendation |
| --- | --- | --- |
| 6 | Cap for each problem | 3 tickets, and stop after 2 with no effect |
| 7 | How does "tell you" reach you? | Board and digest first. A phone message later: the product has no channel today |
| 8 | Name | "run monitor" |

## Not verified

- The 40% line comes from one run. Another project can need another line.
- The record does not hold the load of each check. The monitor cannot separate a slow suite from a busy machine until it does.
- I did not test whether a speed ticket can pass its checks when the suite is already near the limit.
