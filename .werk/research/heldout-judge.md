# A judge for red held-out steps

The changes are in the working tree. They are not committed. `make typecheck` and `make lint` pass.

## What works now

1. A held-out step that is red for the second time in a ticket's build goes to a judge. The judge is a read-only arbiter session.
2. The judge reads every red step of the final run. Then one more arbiter session groups the steps by cause.
3. The judge gets the step, the test output, the cited cards and the builder's report. In the final run it also gets the commits since the step was last green.
4. A follow-up with too many steps becomes more than one ticket. Each ticket is under the size limit.
5. A held-out step shows "running" only while its test runs. A step that a test writer works on shows "waiting". It gets its result when that session ends.

| The judge says | In a ticket's build | In the final run |
| --- | --- | --- |
| product fault | The step leaves the gate. A follow-up ticket waits for the merge. | A follow-up ticket |
| wrong step, with a card quote | The step is rewritten and runs again, or is dropped | The same |
| question | The step leaves the gate. You get a question. | You get a question |
| test fault | The step leaves the gate. The next run writes a new test. | A group in the digest |
| environment | The step leaves the gate | A group in the digest |

The program checks that the quote is in the card. The quote has at least 20 characters. The digest lists each rewritten and dropped step.

## Choices that I made

1. A product fault never holds a ticket. You decided this. The follow-up's builder gets the step text, not the judge's reason.
2. I kept two more results, "test fault" and "environment". The proposed card for the final run keeps them as causes.
3. A question does not park the ticket. It becomes no card, and no builder gets it.
4. The judge asks one question for one text of a step.
5. If the quote check fails two times, the step becomes a question.
6. The judge does not rewrite a step two times. A second "wrong step" drops it.
7. A dropped step stays in its file. `.werk/heldout/<run>/judged.json` records it. The step ids do not change.
8. A replay has no judge. A step that is red twice leaves the gate there, as before.

## Follow-ups from a build

1. The build files the follow-up when the judge gives the ruling. The follow-up waits for its source ticket to merge.
2. The build files it one time. `judged.json` records it, so a later pass or a later build does not run the step.
3. The first red of a step still fails the pass.
4. The digest lists each follow-up that a build filed.
5. If the source ticket parks, the follow-up stays blocked.

## Can a follow-up of a follow-up repeat?

Not without a limit through held-out steps:

1. A follow-up runs no build gate for steps and no judge. Its merge gate sends it back to its builder, and the pass cap stops it.
2. The final run does not file a step that an open follow-up carries. So a run files one follow-up for each step.
3. One exception: the diagnosis at the cap can archive a follow-up. Then the final run can file the step again. The loop diagnoses a step one time. A restart of the loop resets that count.

One other chain has no limit in the code, and it is older than this change. A ticket that merges with small grader gaps files a gap follow-up. That follow-up can also merge with gaps and file the next one.

## What I did not build

1. The merge gate of a follow-up ticket has no judge.
2. The diagnosis at the cap and the rewrite after a card change can still change a step with no quote.
3. `extendFollowUp` does not split. No code calls it.
4. A single step that is longer than the limit still makes a ticket that is too long.
5. I did not shorten the acceptance lines of a follow-up.
6. I did not run the browser tests. I did not start a real model session, so no real model has read the judge prompt.

## Cards that need a change

1. `val-heldout-own-leaves` (proposal): the code now does what its "product fault" line says.
2. `val-heldout-final-followup`: it says that each group files one follow-up. A large group now files more than one.

## Main files

- `src/step-judge-text.ts` (new): the prompts, the quote check and the answer parser.
- `src/step-judge.ts` (new): the judge session and the action for each result.
- `src/final-sort.ts`, `src/final-sort-text.ts`: the final run.
- `src/own-steps.ts`, `src/run.ts`: the build gate and the run.
- `src/heldout.ts`, `src/heldout-evidence.ts`: rewrite, drop, split and the "waiting" state.
- `src/digest.ts`, `web/ticket-view.js`: what you see.

The tests for the "running" fix are in `src/heldout.test.ts` and `src/heldout-evidence.test.ts`.

## Check results

| Check | Result |
| --- | --- |
| `make typecheck` | pass |
| `make lint` | pass, with 9 old warnings |
| Related tests (20 files) | 549 pass, 1 fail |
| Line coverage of `step-judge-text.ts` and `final-sort-text.ts` | 100% |

The one failure is the `--stop` test in `src/run.test.ts`. It passed 3 times in 4 later runs. The stop can come while `git worktree add` runs.

`bun src/test/ratchet.ts types --update` records a lower count of strict type errors. I did not run it.


## Two faults that a real run showed

1. The judge could not read the map. Its session reads only its tree. The judge now gets each decided card as a file in a temporary folder, with `--add-dir`. The quote check did not change.
2. A parked follow-up held its step, and no builder got it. A parked follow-up that no builder had does not count now. The final run files one more, and no third one. A follow-up that had a builder and then parked still counts.
3. A rewritten step had the same fault, because the run matched a follow-up by step id. It now matches by step text.
4. A question was not at risk. It stays on the source ticket, and every digest lists it.

`val-heldout-followup-once` needs the exception in item 2. A loop that runs now keeps the old code until it starts again.

## The judge decides what no card settles

- When no card settles a step, or cards disagree, the judge picks an answer if it can rank them. The pick is a decision of the run that blocks nothing. The end-of-run review and the digest get it, and the builders hold to it.
- It asks the person only when it cannot rank the answers, or the choice is hard to undo (data, money, security, anything public).
- A rewrite that rests on a pick needs no quote, because it claims no card. It never drops a step. A step that was rewritten once, or that its author finds empty, stays as it is.
- A later verdict on a step closes its open question (`ticket.decision.superseded`). A question asked again in the same words files nothing. A step that is not judged again keeps its question open.


## A wrong test is written again once

The card is `val-heldout-judge-wrong-test`. It waits for Eryk to accept it. The changes are not committed.

### What works now

1. The judge says "test fault". The test writer gets the judge's reason and writes the test again.
2. The program runs the new test one time. That run is the result, not the report of the writer.
3. This happens in a ticket's build and in the final run. It happens one time for one text of a step (`repaired` in `judged.json`).
4. A green step in a build stays in the gate. A step that is still red goes to the digest as before.
5. The digest lists each test that was written again, with its result.
6. For a run that ended: `werk heldout repair <run> <step>`. It refuses a run in progress, a step that is not red, and a step with no "test fault" verdict.

### Step 52.4 of run v0

- Result: green. The session cost $0.30.
- The final record now shows 0 red and 2 not run (06.6 and 87.5). Those 2 are still not green.
- The gate G2 still waits.
- The new test accepts a cut chip label that has an ellipsis and its full text on hover. At 320 px the ids are cut ("chat" gets 22 px). An earlier judge called this a product fault. Look at the strip before you accept it.

### Choices that I made

1. A repaired test that is still red stays in the kept tests. The next final run runs it.
2. A writer that keeps no test gives "not run".

### Check results

| Check | Result |
| --- | --- |
| `make typecheck` | pass |
| `make lint` | pass, with 9 old warnings |
| Related tests (run, build, held-out, judge, digest, run view, command line) | pass |

I did not run the browser tests or the full unit suite.

### Server

The server on port 4000 did not load the new `src/run-view.ts`. Its held-out view shows only step 52.4. New code shows 600 steps: 598 pass, 2 not run. Restart the server.
