# v0: why `make test` is slow

Measured on 2026-12-26, 18:25 to 18:35 (CET), while the run was live. All times below are CET.

## Answer

The number of tests is not the main cause. About 150 tests (9%) start the werk program as a new
process, many times each. These tests use more than 80% of the test time. High machine load makes
them 2 times slower or more. The check kills have a second cause: a test run stops to make progress.

## Urgent: v0 `main` is red

- `main` is at `9ec137bf` (merge of `v0/35`, 18:00).
- `features/board/server/src/index.ts` exports `ticketOperation` two times (lines 12 and 14).
  The program does not load: `Multiple exports with the same name "ticketOperation"`.
- The merge record has `green: true` and 4 failed checks: `make test`, `make typecheck`,
  `make lint`, `make e2e`. The `make test` result was 221 fail, 71 errors.
- Follow-up `v0/89` is planned to fix it. It had not started at 18:32.
- Inference: each build that merges `main` now gets red checks.

## Size on `main`

| Item | Number |
| --- | --- |
| Unit test files (`*.test.ts`, `*.test.tsx`) | 373 |
| `test(` and `it(` lines | 1,266, plus 62 `each` tables |
| Tests in the last green run (`v0/38` branch, 17:36) | 1,671 in 366 files |
| Browser test files (`e2e/*.e2e.ts`) | 17, with 86 `test(` lines |

There is no green test count for `9ec137bf`. The red merge run loaded 1,509 tests in 373 files.

## Where the time goes

Run of 17:36: 238 s wall time, 802 s summed test time.

| Kind of test file | Files | Tests | Seconds | Share |
| --- | --- | --- | --- | --- |
| Starts werk processes (`testProject`, `copyApp`) | 21 | 153 | 674 | 84% |
| Starts other processes or a server | 17 | 80 | 54 | 7% |
| Fixed waits (`lock.test.ts`) | 1 | 12 | 25 | 3% |
| Runs in one process | 320 | 1,182 | 13 | 2% |
| Not on `main` (branch files, not classified) | 7 | 32 | 37 | 5% |

Run of 17:16: 152 tests take 1 s or more, 596 of 639 s. 1,215 tests take less than 100 ms, 4 s in total.

Slowest files (run of 17:16, then the lowest time in any run with the same test count):

| File | Tests | Seconds | Lowest |
| --- | --- | --- | --- |
| `features/pipeline/cli/src/run.cli.test.ts` | 9 | 69 | 53 |
| `core/program/src/removal.test.ts` | 8 | 67 | 28 |
| `core/program/src/main.test.ts` | 27 | 52 | 27 |
| `core/program/src/decide.test.ts` | 9 | 45 | 17 |
| `features/pipeline/cli/src/verbs/heldout.test.ts` | 7 | 38 | 33 |
| `core/program/src/marks.test.ts` | 3 | 34 | 19 |

## The causes, one by one

**Process starts (main cause).**
- `project.werk(args)` starts `bun core/program/src/main.ts` for each command.
- One `werk show` call: 470 to 580 ms wall, 390 to 420 ms CPU (5 calls, load 17 to 20).
  An earlier probe gave 240 to 260 ms. An empty `bun -e 0` takes 7 ms.
- `removal.test.ts` alone: 8 tests, 125 calls, 69 s. The calls take 68.8 s.
- `marks.test.ts` alone: 3 tests, 82 calls, 53 s. The calls take 52.4 s.

**Test count.**
- From 06:37 to 17:36: wall time 29 s to 238 s, tests 227 to 1,671, summed time 57 s to 802 s.
- The 179 tests that are in both runs went from 57 s to 94 s.
- New tests add 706 s. Most of that is new tests that start processes (inference from the table above).

**Machine load.**
- 10 cores. Load average 16 to 26 during the measurement.
- Same tests, 17:36 run against their lowest recorded time: 2.5 times slower. Many new tests ran
  only under load, so this number is a lower limit.
- `lock.test.ts` waits on timers. It takes 24.5 s all day. Load does not change it.

**Serial execution (not a cause).**
- `make test` runs `bun test --parallel=4`. In green runs, summed time / wall time is 3.2 to 3.7.
- Tests in one file run one after the other. The longest file (70 to 95 s) is shorter than the run.

**Fixed waits (small).** `lock.test.ts` uses 25 s. A few other tests sleep 1.1 to 2.5 s.

**Other checks (not a risk now).** Highest green time: `make e2e` 77 s, `make test-coverage` 57 s,
`make lint` and `make typecheck` 2 s.

## Kills at the check limit: a test run stops to make progress

5 killed `make test` outputs, compared with a green run. A green run has a ratio of 3.2 to 3.7.

| Kill | Limit | Files with output | Summed time / wall time |
| --- | --- | --- | --- |
| 08:27 `v0/14` | 600 s | 186 of 199 | 0.29 |
| 11:15 `v0/21` | 300 s | 295 of 296 | 0.87 |
| 13:22 `v0/32` | 900 s | 316 of 320 | 0.43 |
| 15:20 `v0/37` | 300 s | 338 of 339 | 1.08 |
| 16:36 `v0/38` | 300 s | 352 of 366 | 1.20 |

Verified:
- PID 40479, a test worker of the `v0/38` builder, ran for 19 minutes with 12.5 CPU minutes. It
  had 2 dead child processes that it did not collect for 16 minutes. It was gone at 18:32.
- PID 90160, left from an earlier merge check, had 163 CPU minutes at 18:32 and still ran.
- Each `bun test` worker has its own process group.

Inferred:
- The worker's event loop is blocked, so the per-test time limit cannot fire.
- A kill of the check's process group does not reach the workers, so they stay.
- A higher check limit does not help a stopped run. The 900 s limit also killed it.

Not known: which test or which Bun fault blocks the worker. The missing files differ from kill to kill.

## Fixes, ranked (not made)

1. **End stopped runs fully, and record the file.** At the limit, kill the whole process tree
   with `SIGKILL`, workers included. Log the file that each worker runs, to find the block.
2. **Run most command tests in one process.** Call the command entry inside the test against one
   core. Keep a few tests that start the real program. This targets the 674 s (84%). The gain is
   not measured.
3. **Lower the load until fix 2 is in.** Run 2 builds at a time, not 3. Stop PID 90160 (the
   user decides). The gain is not measured.

## Method

- Times come from the check outputs in `.werk/runs` and `.werk/pipeline.jsonl`. "Summed time" is
  the sum of the per-test times that `bun test` prints.
- I ran 3 test files one after the other in a copy of `main` in `/tmp/v0tt`, with the duplicate
  export line removed and a timer added around each call. The copy is still there.
- I took a 1 s `sample` of PID 90160. It did not name the test.
- I did not change `werk-v0`, its worktrees or the run.
