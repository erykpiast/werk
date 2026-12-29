# Decision review at run end

## Stop and restart of the live run loop (written 2026-12-29 17:55)

State at 17:50: the final held-out pass `final-1798557652071` runs. 403 of 600 steps ended
in 89 minutes. The loop is pid 90844 (`cli.ts run v0 --check-timeout 450 --wait`). Its
output goes to `.werk/runs/run-v0.log`.

**(a) Can a held-out pass stop and resume? No.** A new loop does not reuse a verdict of a
finished step. It gives the pass a new label and runs all 600 steps again (about 2.2 hours
at this rate). Only the written test files stay (`.werk/heldout/v0/bound-kept`).

**(b) What does a new loop do after a stop at the end of the tests? It runs the tests
again.** "The final run ran" is a variable in memory (`rechecked` in `src/run.ts`). It is
not read from the board. So the new loop does not go to `finish()`. This is also true
after the old loop recorded the result.

The order in the old loop is:

1. All tests end. The log gets `held-out set: 600 step(s) on main: ...`.
2. The sort sessions run.
3. The loop files the follow-ups and records `ticket.heldout` on the board.
4. With follow-ups: the loop builds them. Without follow-ups: `finish()` starts at once and
   proposes one card for each decision.

**(c) What does the watcher wait for?** Two choices.

| Choice | Wait for | Then | Result |
| --- | --- | --- | --- |
| A, recommended | A new `ticket.heldout` event in `.werk/board.jsonl` (seq above 2961) | The two commands below, at once | The sort and the follow-ups stay. If a follow-up builds later, nothing is lost: the set runs again after its merge in any case. |
| B | The second line `held-out set: 600 step(s) on main:` in `run-v0.log` (the first one is from the last pass). The same moment: `endedAt` appears in `.werk/heldout/v0/evidence/final-1798557652071/index.json` | `werk run v0 --stop` | No sort, no follow-up, no card. The verdicts stay in the evidence folder only. |

The commands for choice A:

1. `werk run v0 --stop &`
2. `sleep 5; kill -0 90844 2>/dev/null && kill -KILL -- -90844`

Step 2 is necessary. If no follow-up is ready to build (none filed, or all parked for size),
`finish()` starts at once. It proposes the cards in a synchronous loop, so the loop does not
handle SIGTERM until that loop ends. A SIGKILL of the process group stops it. Some ghost
cards (less than about ten) can appear before the kill. The new review reads pending cards
too, so it takes them.

Restart with `werk run v0 --check-timeout 450`.

**(d) Does `bun --hot ... serve` start a stopped loop again? No.** The server starts a loop
by itself only for a ticket with a live build whose process is gone, and after a click on
Build, Resume or Restart. A stop with `--stop` leaves no live build. A SIGKILL during the
held-out pass or `finish()` leaves none either. So: do not click those buttons.

**Possible change, not made:** the new loop can read the recorded `ticket.heldout` of the
last merge and skip the second final run. Then choice A without follow-ups goes to
`finish()` with no new test run. It is one condition in `src/run.ts` and one test.

**Update after the build (18:16).** The old loop still runs the final pass. It holds the old
run code in memory. Its `finish()` still proposes one raw card per decision. Its review then
fails, because the old prompt file is gone. So stop it as choice A says. If raw cards appear,
nothing is lost: the new review reads them and reworks them.

Restart the loop with `env -u WERK_ROLE -u WERK_CONVO werk run v0 --check-timeout 450`. An
agent shell carries `WERK_ROLE=assistant`, and the loop inherits it. At plan time the program
writes proposals, and that role refuses them.

## What works now

At the end of a run, one review session reads all decisions with no card. It places each one
and proposes. The program no longer proposes raw cards. It accepts nothing.

| A decision ends as | Board record | Digest line |
| --- | --- | --- |
| A new proposed card | `ticket.decision.carded` | `proposed as #x` |
| A proposed amend of a card | `ticket.decision.carded` with `amend` | `in a proposed amend of #x` |
| No card | `ticket.decision.no-card` | `no card: <why>` |
| Nothing (the session failed or ran out of time) | none | listed under `Decisions with no card and no reason` |

The next end of the run reviews the decisions that have no record. A retry needs a new end of
the run, and that runs the held-out set again.

- New command: `werk card-decision <ticket>:<dN>... --card <id> | --no-card "<why>"`, and
  `werk card-decision --open <run>`. It writes to the board only.
- The session gets files in `.werk/runs/<run>-review/`: `decisions.md`, `brief.md`, `rules.md`.
- **Time limit: 2 hours** (before: the pass limit). Change it with
  `werk run --review-timeout <seconds>`. The silence limit is 10 minutes (before: 3).
- The model is Opus. A session of 2 hours with subagents can cost much.

On the live data (read only): 454 open decisions in 21 parts of the map, 11 pending cards.
The largest part has 195 decisions. The decisions file has 455,000 characters.

## Subagents

**Result: the session gets the `Agent` tool. I did not prove it with a real session.**

- Proven: 195 recorded builder sessions started subagents. Their messages show in the session
  stream, so the silence limit sees them.
- Changed: the review tool list now holds `Agent`. Background tasks are off
  (`CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`), so the session waits for each subagent.
- Not proven: `Agent` with the restricted mode of the review. A local test model did not work:
  the managed settings of this machine require a first-party login. I did not work around that.
- Safety: the program reads the tool list of the session. With no `Agent` tool, the log and the
  digest say so, and one agent does all the work.

## The 14 test failures

**Cause: the shell, not the code. A real run is not affected.** An agent shell carries
`WERK_ROLE=assistant`. The tests passed it to the command line, and `werk add` refused.
The same files pass without the variable. The live loop and the server have no `WERK_ROLE`.

Fix: `src/test/setup.ts` now removes `WERK_ROLE` and `WERK_SESSION`. The card #how-test-env
asks to remove every `WERK_` setting. The setup file still keeps some. I did not change that.

## Check results

| Check | Result |
| --- | --- |
| `make typecheck` | pass |
| `make lint` | pass, with 9 old warnings |
| `bun test --changed` (57 files, my copy) | 1116 pass, 0 fail |
| Line coverage: `card-review.ts`, `decisions.ts`, `digest.ts`, `web/ticket-view.js` | 100%, 100%, 96%, 96% |
| Browser tests | not run |

No file in the repository changed during my work after the judge change, so there was no
merge conflict. Nothing is committed. I did not stop or start the loop or the server.

## Sources for the prompt

The criteria come from your earlier requests to the chat agent.

| Conversation | Words | In the prompt |
| --- | --- | --- |
| `build-run-budget` (2026-11-07) | "Search for duplicates with existing cards (even outside this subtree), and for contradictions. For cards that should stay, ensure the best place on the map - maybe they're not only about v0." | Rules 1 and 5 |
| `val-heldout-rebind-red-2` | "Decide whether they're really local to the prototype or if it's more generic ... reword, reposition, merge, etc. and only after that show me." | Rules 3, 5, 6 |
| `build-agent-decisions` | "are they all about the product, really? please reword them for me so I understand each better" | Rules 2 and 6 |
| `how-3` (2026-12-15) | "they sound cryptic and don't clearly state why the decision they make is important and how it works in practice; process each and everyone of them in a separate subagent" | Rule 6, subagents |
| `align-two` | "Can we consolidate this decision under a single card?" | Rule 3 |
| `what` | "validate whether they don't duplicate or contradict something already present on the map and if they're placed in the right subtree" | Rules 1 and 5 |

All files are in `.werk/conversations/<name>/chat.jsonl`. Rule 4 (the later choice holds)
comes from the same `how-3` session: the agent checked claims against the built code.

The prompt is `prompts/agents/decision-reviewer.md`. The role name stays `card-reviewer`.

## Cards that need a change (through the map manager)

1. `build-run-review`: the review now reads all decisions, not only proposed cards. It has its
   own time limit and can start subagents.
2. `build-agent-decisions`: a decision no longer becomes a card by program at run end.
3. `build-decision-card`: the review writes the card. A decision can end in an amend or in no
   card.

## Main files

- `prompts/agents/decision-reviewer.md` (new, replaces `card-reviewer.md`)
- `src/verbs/card-decision.ts` (new)
- `src/card-review.ts`, `src/card-review-run.ts`: the brief and the session
- `src/run.ts`, `src/digest.ts`, `src/board.ts`, `web/ticket-view.js`
- Removed: `src/decision-cards.ts` and its test
