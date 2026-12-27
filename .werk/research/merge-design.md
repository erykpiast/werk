# Merge design: agent conflict resolution and the merge queue

Research and design only. No code changed. Times and counts are from the v0 run of 26 December.

## Recommendation

1. **Delete the add-only merge.** A small Haiku session resolves every conflict. It is a session inside the pass, not a new pass.
2. **Check the result with all the checks of the ticket**, not with a syntax check. Static checks run first.
3. **Keep the merge queue of werk.** Change one rule: a red check on a new tree does not move `main`.
4. **Do not run the checks again on a fast-forward.** `main` gets the same commit that the pass checked.
5. **Do not adopt an external queue tool.** No full queue that I read about works as it is with no remote.

## New findings

These change items 2 and 3 of `v0-run-analysis.md`.

- The add-only merge did more damage than one red `main`. In 4 other merges it left 12 files that do not parse in the worktree of the builder. The brief of the builder did not list these files. The code stages them as resolved.
  - A builder of `v0/40` wrote: "The merge had concatenated `features/pipeline/cli/package.json` into two JSON objects without a conflict marker."
- 36 of 40 green merges were fast-forwards. The queue ran the checks again on the same commit. This used 73 of its 80 minutes.
- 5 of the 7 red merges were on such a commit. All 5 builds were green on every check in their last pass. The merge did not cause these 5 red results.
- The queue did see the break of `main`. All 4 checks were red on `9ec137bf`. The rule `#build-merge-red` moved `main` anyway.

## a. An agent session instead of merge rules

### What exists

| Part | Today |
| --- | --- |
| `/merge` skill | A Haiku subagent reads each conflicted file, combines both sides, stages it, and asks a person if the two sides compete. Then `tsc` and the related tests run. |
| Tip merge in a pass (`build.ts`) | A conflict fails the pass. The next pass is a full builder session. |
| Merge queue (`merge.ts`) | A conflict sends the ticket back to the builder. |
| `union-merge.ts` | Keeps both sides when both only added lines. An add/add file has an empty base, so the rule always applies. |

### Trials

I ran 3 Haiku subagents (`claude-haiku-5-5`) on scratch copies of 2 real conflicts from the run.

| Trial | Brief | Result | Time |
| --- | --- | --- | --- |
| 1: `9ec137bf`, 4 files | The `/merge` skill text | 2 files resolved. It stopped on 2 files and asked for a person: two tickets gave the name `board.ticket` to two contracts. It also found the duplicate key that git merged with no conflict. | 56 s |
| 2: `1d8008c6`, 9 files | The `/merge` skill text | All resolved. `tsc` 0 errors. 1 lint error that `biome --write` repairs. 68 tests of the merged files pass. It edited `bun.lock` by hand. | 92 s |
| 3: `9ec137bf`, 4 files | The brief below | Complete. `tsc`, `biome`, boundaries, coverage (317 of 317) and 60 related tests pass. It chose the same new name (`board.ticketFile`) as the repair on `main` (`f46139b6`). | 115 s |

- Each trial used 100,000 to 113,000 tokens.
- For comparison, 36 passes started with a list of conflicted files. Their builder sessions had a median of 7.7 minutes. These passes took 9.7 h and $108. They also did other work.
- The sample is small: 3 trials, 2 conflicts. I did not run the full suite or the browser tests.
- The agent in trial 3 did not read any commit after the two merge parents. I checked its commands.

### Design

1. The tip merge stops on a conflict.
2. A Haiku session starts in the same worktree. It gets the conflicted files and the two sides (ticket ids, titles, commit messages).
3. The program checks the result: no unmerged path, no marker, static checks green.
4. If a check is red, the same session gets the output one time.
5. The program commits the merge, and the pass continues with its normal checks.

If the session cannot keep both behaviours, or stays red, the builder gets the work. This is the behaviour of today.

The brief is the `/merge` text plus these rules. Trial 3 used this form.

```text
Both tickets are accepted work. Keep the behaviour and the tests of both. Never drop a side.
If the two tickets gave one name to two different things, rename one and update its callers.
Never edit a lock file by hand. Take one side and run the package manager's install.
Git can merge a file without a conflict and leave it wrong. Run the static checks and fix
every error, in any file.
Do not change what a test asserts to make it pass.
If both behaviours cannot hold at the same time, stop, leave the markers, and say why.
```

- Rule 2 is necessary. No person is present in a run, so "ask a person" stops the ticket.
- The lock rule is not tested. Trial 3 had no lock conflict.
- You do not need code for special cases. Remove `union-merge.ts` and its 3 calls.
- A list file (`coverage-pure.txt`) was in 20 of 44 conflicts, but alone in only 2. The agent can handle it. A `.gitattributes` rule is not necessary.

## b. Is a syntax check enough?

**For the double export: yes. In general: no.**

### The real failure, `9ec137bf`

Both parents pass `tsc`. I resolved the conflicted files again in a scratch copy, with one side and then with the other side.

| Check | Time | What it finds |
| --- | --- | --- |
| Parse only | under 1 s | The 3 pasted files (duplicate export and import) |
| `tsc` | 1.0 s | Also a duplicate object key in `features/board/client/src/index.ts`, and type errors in 2 more files |
| `biome check` | 1.2 s | Fails on the pasted files |
| Boundaries | 0.3 s | Nothing |

The duplicate key is the important case. Git merged that file with no conflict. JavaScript accepts it, and the second key replaces the first one. The 3 files with type errors are outside the conflict. So **a resolver that gets only the conflicted files, and a check of only those files, is not enough.**

### A resolver that drops one side

I resolved all 44 conflicted merges of the run two times: all hunks from one side (`git merge -X ours` and `-X theirs`). 84 of the 88 results lost lines.

| Checks | Lossy results that pass |
| --- | --- |
| Parse only | 80 of 84 |
| Parse, `tsc`, `biome`, boundaries | 15 of 84 |

### What each check misses

| Miss | What catches it |
| --- | --- |
| Type errors, duplicate keys | `tsc` |
| A lost change of one side that still type checks | The tests of that side, the held-out steps, the grader |
| A dropped test, together with its code | Only a comparison of test titles |
| A changed assertion | The grader |

A title comparison is cheap: each test title that a side added must exist in the result. On the 44 real resolutions it flags 4. All 4 are correct changes (renames, a merged test, a removed component). So the program asks the resolver for a reason. It does not fail the merge.

## c. The merge queue

### What werk does today

1. It takes one ticket at a time. A ticket back from a conflict goes first.
2. It makes a temporary worktree of the `main` tip and merges the branch.
3. It installs and runs each check of the ticket one time.
4. It moves `main`, red or green, only if `main` still has the old value.
5. It files a follow-up ticket for each red merge.

This is already a merge queue: it checks the combined tree before `main` moves. It does not use the result. The queue had at most 2 tickets. A merge step had a median of 121 s and a maximum of 314 s.

### Options

| Option | In this run | Time cost |
| --- | --- | --- |
| **Q2, recommended:** gate only a new tree. A fast-forward merges with no new checks. | Checks run on 4 of 40 merges. `v0/20` (browser test) and `v0/35` (all 4) do not move `main`. | About 73 queue minutes less. Each held merge adds one resolve session and one check run. |
| Q1: gate every merge | Holds all 7 red merges. 5 of them were green on the same commit before. | Queue time as today, plus up to 7 returns or reruns |
| Today | 7 red merges, one of them broke `main` | 80 queue minutes |

With Q2 you lose one signal: a second run of the same commit can show a flaky test. That signal filed follow-up tickets, and the run built none of them.

**One code fact for any gate:** a ticket that returns for a red check starts fresh when `main` moved (`resumeOf`, then the ancestor test in `build.ts`). The work is lost. A gate must use the conflict path: merge the tip into the branch of the ticket.

Speculative checks in parallel (Zuul, GitHub) are not necessary at this queue length.

### Existing tools

I read the documentation. I did not install or run any of them.

| Tool | Works with no remote? | Note |
| --- | --- | --- |
| [GitHub merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) | No. Pull requests on GitHub | Organization repositories only. A private one needs Enterprise Cloud. |
| [GitLab merge trains](https://docs.gitlab.com/ci/pipelines/merge_trains/) | No | Premium or Ultimate |
| [bors-ng](https://github.com/bors-ng/bors-ng) | No. GitHub app | Archived in April 2024 |
| [Zuul](https://zuul-ci.org/docs/zuul/latest/drivers/git.html) | No for gating | Its `git` driver only loads configuration and starts jobs. It needs a server installation. |
| [Worktrunk `wt merge`](https://worktrunk.dev/merge/) | Yes. It merges into the local branch. | Hooks block a red merge. The page documents no queue and no lock. It adds nothing to `merge.ts`. |

Three newer tools are queues for parallel agents: [mergetrain](https://github.com/yongjip/mergetrain), [local-merge-queue](https://github.com/megan-holstein/local-merge-queue) and [git-mq](https://github.com/stefanpenner/git-mq). All three merge by a push to a remote. A local bare repository could be that remote. They would replace the queue but not the board, the follow-up gate or the held-out steps.

For the resolver itself, [Mergiraf](https://mergiraf.org/conflicts.html) is a merge driver that reads TypeScript and JSON syntax. It leaves duplicate declarations as conflicts. Its page does not cover add/add files. It is not installed here, and I did not test it. The [`union` driver of git](https://git-scm.com/docs/gitattributes#_built_in_merge_drivers) keeps both sides and warns that the line order can be wrong.

## Decisions for you

1. **Where does the agent run?**
   - Recommended: in the pass only. A conflict at the queue returns the ticket, and the next pass starts with the resolve session.
   - Other: also in the queue. It is faster, but no grader reads the result, and the serial queue waits.
2. **What judges a pass that only resolved a conflict?**
   - Recommended: all checks, held-out steps and the grader. No new review.
   - Other: checks only (faster), or all with review (slower).
3. **What does the queue do with a red check?** Q2 (recommended), Q1, or today.
4. **Does a pass run the full suite?** Your item 5 moves builders to affected tests.
   - Recommended: the builder runs affected tests, and the checks of the pass stay full. Then Q2 holds.
   - If the checks of the pass become partial, the queue must run the full suite on every merge. The target has no remote, so GitHub Actions (`#how-ci`) never runs for `v0`.
5. **Do you accept the card changes?**
   - `#build-conflict`: a resolve session comes before the builder.
   - `#build-conflict-add-only`: remove it.
   - `#build-merge-red`: a red new tree does not move `main`.
   - `#build-merge`: a fast-forward runs no new checks.
   - `#build-conflict` and `#build-merge-red` are cited by `v0/60`. A change blocks that ticket until a new plan.

## How I checked

- **Replay:** `git merge-tree` on the merges of a clone of `werk-v0`. The 26 December set is 44 conflicted merges and 240 files: 51 add-only, 17 add/add, 172 edits.
- **Parse test:** the Bun transpiler and `JSON.parse` on the result of the add-only rule. 16 of 51 code files fail.
- **Run data:** `board.jsonl`, `pipeline.jsonl`, the pass briefs and the builder session logs.
- **Lost lines:** a line counts as lost when one side added it and the result does not have it. A one-line rewrite also counts, so this measure is for the one-side test only.
- **Not proven:** that the red test results on the same commit are flaky tests or load. That the Haiku result holds on a larger sample.
