# How the run monitor files a ticket that makes tests faster

Design, 28 December. No code or card of werk or `werk-v0` changed. Single tests ran on a copy. "Overseer" here means the run monitor
(`#build-run-monitor`). Times are CET on 27 December.

## Answer

**Choose B.** The monitor reads every check that the run records, gets the time of each test from a test report,
and checks the gain itself before and after on one machine.

Option A alone would have filed a ticket today. Its proof is weak (see "At 18:00").

**A builder can cut the time of the slow tests by 27% to 35%, not by 50%** (measured, see the next section).
The judge must measure before it names a change or a target. A judge that only reads gets this wrong.

## What a builder can really change (measured)

I ran single tests on a copy of `werk-v0` (`a8d44b2`) in `/tmp/werk-perf.kIHv5k`, 28 December, 00:50 to 01:35.
The load was 12 to 47 on 10 cores. I ran each version in turn, and I compare each pair of runs.

### Where the time of one test goes

| Part | `run.test.ts`, "two green tickets" (5.7 s) | `plan.test.ts`, "a cited card..." (7.9 s) |
| --- | ---: | ---: |
| Process cleanup (`ps` and `lsof`) | 35% | 20% |
| `git` calls (107 and 9) | 31% | 3% |
| Start of the program's own processes | 26% | 27% |
| Start of the hook that checks each agent tool call | 0% | 43% |
| Fake agents, `make`, waits and test code | 9% | 6% |

The trial patch is `/tmp/werk-perf.kIHv5k/out/experiment.diff`. The patch has switches for the trial. It is not a change to merge.

Waits are not the cost. Two tests are special: the idle test restarts the program on purpose (70% start time),
and the freeze test waits on purpose.

### Changes that work

| Change | Result | Weakens a test? |
| --- | --- | --- |
| Use the real `git` and `make`, not the macOS launcher in `/usr/bin` (14 ms against 6 ms for each call) | 16% less, faster in 14 of 15 pairs (`run.test.ts`) | No. It is one line in the test setup, or in werk's check environment. No effect on Linux |
| Ask the system for the folder of each process. Do not start `lsof` (0.9 ms against 71 ms) | 16% less, faster in 13 of 15 pairs (`run.test.ts`) | No. 4 cleanup tests pass, and 511 of 511 answers match `lsof`. But this code ends processes, so it needs review |
| Both together | **27% less**, faster in 20 of 20 pairs, 4 tests of `run.test.ts` | No |
| The hook loads only its own rule (250 ms against 36 ms) | 30% less, faster in 12 of 12 pairs, 3 tests of `plan.test.ts` | No, if the real change keeps the error answers. My trial did not. Real agents also get faster on each tool call |
| All three together | **35% less**, faster in 11 of 12 pairs, 3 tests of `plan.test.ts` | No |

### Changes that do not work, or that I reject

| Change | Result |
| --- | --- |
| Make the start repository one time and copy it | No gain (ratio 1.03, noise 0.69 to 1.42) |
| Run the server in the test process | Breaks tests. The server does not see the settings of one call. With a workaround, a second merge in one test fails, and the test covers a different path |
| Replace poll waits with signals | Not tried. Waits are too small to matter |
| Switch off the cleanup in tests | About 16% less in a noisy set of runs. Merge tests then do not prove the cleanup. Do not do this |

A first set of runs had more noise. There the `git` change gave 10% and the `lsof` change gave 8%.

Not tried: a system call in place of `ps`, a lighter start of the core and the worker, fewer `git` calls,
`heldout.test.ts`, and tests that run at the same time inside a file.

### Can the file reach the target?

No. The example ticket asked for 50% on `run.test.ts`. The tested changes give 27% on 4 of its 35 tests.
The changes that I did not try work on parts that are 25% to 35% of the time, so 50% is not proven.
For the whole check, I estimate 20% to 25% less, or about 170 to 210 s in place of 220 to 270 s. That is still
over the 120 s trigger.

## Why it filed nothing

| Cause | Fact |
| --- | --- |
| The slow rule reads only full runs on `main` | The full run drops `make test` when `make test-coverage` exists. So the rule has 2 times (4 s, 04:07 and 04:18). It needs 5 |
| The pass and merge times are not used | They hold 306 `make test` runs of all tests, with a time for each test |
| The hang rule uses the old time | A kill at 300 s, against 4 s, looks like a hang. A hang gets no ticket, and the monitor says it one time |
| The judge would read the old output | It gets the last green full run, which is the 04:18 one |

Two more faults in the code would stop a good design:

1. A "no ticket" from the judge closes a slow check for the whole run. A "busy machine" answer at 15:50 then hides the problem at 22:00.
2. The line that starts the ticket (120 s) is also the target of the ticket. At 15:50 the median was 120.05 s. The ticket can pass with no change.

## The design (all options)

| Part | Rule |
| --- | --- |
| Input | Every run of a test check: builder pass, merge, full run. No extra run |
| Trigger | 3 of the last 10 green runs take more than 40% of the limit. A short run of picked tests cannot hide a long one |
| Kill | A kill with output, while recent runs are long, is a slow check. A silent kill is a hang |
| Target | Lower than the trigger. Each option states its own |
| "No ticket" | It holds until the time grows by 25% |
| Effect | Count only runs on code that holds the fix. A ticket has no effect when it misses its own target. The limits of 1 open ticket and 3 tickets stay |

## Three options

### A. Right numbers

- **Sees:** the time of each check run.
- **Finds the cause:** the judge as today. It can only read, has 10 minutes, and gets the newest green output and the code.
- **Target and proof:** `make test` under 25% of the limit (75 s) in the next 5 runs.
- **Guard:** the words of the ticket and the grader.
- **Cost:** small change. About $0.14 to $0.22 for each judgement (3 judgements in this run).
- **Risk:** the time changes 2 times with machine load. The proof can pass or fail for no reason. The judge can guess which tests are slow.

### B. Measured cause, measured proof (recommended)

- **Sees:** A, plus a test report. werk names a report file to the check (`WERK_TEST_REPORT`), and the project's target writes JUnit XML there.
  `parseJunit` already reads this format. A project that writes no report gets A.
- **The program records** for each run: test count, time of each file, the 20 slowest tests, and the growth of each file.
- **Finds the cause:** the same judge, with this table. The program names **what** is slow. The judge says **why**.
  The judge also times single tests in its own tree and may try one change. It names only changes that it measured.
- **Target and proof:** the slowest files lose at least the share that the judge measured, or 20% when it measured nothing. At the merge, the program runs only those files, before and after,
  two times each, in turn. werk names the files to the target (`WERK_TEST_FILES`). The load is then the same for both sides.
- **Guard (program):** each test name of the base still runs and passes, or the builder names the test that now checks the same behaviour.
  No new skip. No higher time limit. The coverage check stays green.
- **Cost:** medium change. About 4 minutes of machine time at the merge of a speed ticket (estimate, for `run.test.ts`).
  A judge that times single tests takes longer than today's 30 to 50 s. My measurement took 45 minutes by hand.
- **Risk:** the judge's runs load the machine, although they are single tests. A builder can replace a real server with a fake and keep
  the name. Only the grader can see that.

### C. A judge that runs experiments

- **Sees:** B.
- **Finds the cause:** the judge gets a shell and 20 minutes. It runs the whole slow files, and it tries each change there.
- **Target and proof:** B, with a gain that the judge saw.
- **Cost:** B plus $0.5 to $1.5 for each judgement, and 10 to 20 minutes of test runs (estimate, not measured).
- **Risk:** the runs compete with builders, at a load of 30 on 10 cores. Its times are then not reliable. The ticket comes later.

### At 18:00 (76 tickets merged)

All three start at 15:50 (68 merged), 7 hours before the first kill at 22:53. The old rule, fed with the same runs, also starts at 15:50,
but only by 0.05 s. The time then falls to 84 s and goes over 120 s again at 17:17.

| | By 18:00 |
| --- | --- |
| A | A ticket is filed: "get `make test` under 75 s". `run.test.ts` is the slowest file (36% of test time). The judge must find this in the output |
| B | A ticket is filed that names `run.test.ts`: 107 s of 296 s, 26 tests. The proof needs no quiet machine |
| C | The same ticket, filed 20 minutes later (estimate), with a tested cause |

An average build of this run took 42 minutes, so the ticket could merge before 18:00 (estimate). A pass or a merge is not sure.

`plan.test.ts` and `heldout.test.ts` were not the problem then. At 17:43 `plan.test.ts` took 18 s. It takes 116 s at 23:57.
B records this growth and can file a second ticket. No option stops new slow tests before they merge.

## Example ticket (option B)

The changes and the target come from the measurement above, not from a judge run. The times are from 15:50.

````markdown
title: Make the tests of the run loop one fifth faster
cites:
blocked_by:
stories:
touches: tests, process cleanup

## What to build

The unit test check gets faster. It took more than 120 s of its 300 s limit in 3 of its last 10 runs
(123, 120, 134 s). One test file takes 107 s of 296 s of test time, and its tests run one after the other.
The time of these tests goes into starting other programs, not into waiting.

- Tests and checks start the real version control and build programs, not the launcher of the system.
- The process cleanup asks the system for the folder of a process. It does not start a program for this.

Measured on single tests:

```
both changes: 27% less time, faster in 20 of 20 pairs
cleanup part of one test: 35%; version control part: 31%
a copied start repository: no gain
a server inside the test process: breaks tests
```

Keep each behaviour that a test checks today. Do not raise a time limit, add a retry, skip a test,
switch off the cleanup in tests, or take a test out of the check.

## Acceptance criteria

- [ ] The tests of the slowest file take at most 80% of their time on the base commit, on one machine
- [ ] Each test of the base still runs and passes, or the report names the test that checks the same behaviour
- [ ] No test is newly skipped
- [ ] The cleanup finds the same processes as before

## Checks

- `make test`
- `make test-coverage`
````

## Build order for B

1. Feed the monitor all check runs, with the new trigger, kill rule and "no ticket" rule. This is A, and it fixes today's failure.
2. Add the test report and the table.
3. Add the before-and-after proof and the name guard.

## Separate fault

The full unit suite does not run on `main` after a merge, although `#build-full-suite-main` says it does. The monitor design does not need that run.

## Decisions for you

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | A, B or C? | B, built in the order above |
| 2 | Trigger: 3 of 10 runs over 40%, or the median of 5 full runs? | 3 of 10 |
| 3 | May the merge of a speed ticket run the slow files two times before and after? | Yes |
| 4 | May the judge time single tests while the run is live? | Yes. Without this, its changes and targets are guesses |

A yes changes `#build-run-monitor-line`, `#build-run-monitor-session` and `#build-run-monitor`, and adds two settings beside `#pipe-affected-tests`.
The change is in werk, so it works from the next start of a run loop.

## Not verified

- The 40%, 25% and 20% numbers come from one run or from no run.
- I did not test that each test runner writes JUnit XML with skipped tests.
- I did not run a whole test file. The 27% and 35% come from 4 and 3 tests. A single-test run also pays the start of the
  test process (about 0.5 s), so a whole file can gain a little more.
