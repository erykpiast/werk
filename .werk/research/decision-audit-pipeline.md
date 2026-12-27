# Decision audit: `#pipeline` and `#measure` against the prototype code

249 decided cards. `#v0` is not in scope. The nine items in `pipeline-impl-plan.md` are not gaps.
Method: code reading only. No test ran. Other agents changed `src/` during the audit, so find a line by its symbol.

| Class | Count |
| --- | --- |
| met | 131 |
| partly met | 80 |
| not built | 12 |
| contradicted | 21 |
| not verified (waits for a plan item) | 5 |

`*` marks a row that one audit agent read and that the lead did not read again. All other rows were read twice.
Size: S, M, L. `card` = the card text must change, not the code (Eryk accepts it).

## Contradicted (21)

Build and judges

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `build-machine-healthy` | The wait for a healthy machine stops after one poll. The ended build moves its ticket to `ready`, and the run loop aborts each build whose ticket is `ready`. Also breaks `build-watchdog`. | `src/run.ts:684,715`; `src/build.ts` (`ticket.moved` to `ready` on `error`) | S |
| `pipe-grader` | The grader runs at the same time as the stage-two checks. The card says after green checks. The code implements `build-stages`, a card that was discarded with its amends. | `src/build.ts` (`runStage(stages.run, ...gates)`) | M, or card |
| `build-ticket` | Same order problem. Also: a broken review uses one of the 2 review runs, so a third green pass merges with no review. | `src/build.ts` (`finalReviews++`) | M |
| `pipe-grader-converge` | A forgiven low score stays low in `record.grade`. The next grade reads that line as failed, so it can fail the pass. | `src/grade.ts:55-68`; `src/build.ts` (`earlier =`) | S |
| `val-heldout-rebind-red` | A second binding that gives no test replaces the red verdict with "not run". The card says the step stays red. | `src/heldout.ts` (`return n`) | S |
| `val-heldout-unbuilt-no-owner` | A missing capability with no known owner ends red. The card says "not run". A code comment says this is intentional for the own ticket. | `src/heldout-text.ts` (`parseVerdicts`) | S, or card |
| `val-heldout-feedback` | The builder gets the raw test-runner tail. It can hold test names and code. Same clause in `val-heldout-own`. | `src/own-steps.ts` (`What the test saw`); `src/heldout.ts` (`detail: r.tail`) | M |
| `build-target` | A folder inside a git repository passes as target. `master`, and HEAD of an empty repository, never pass. | `src/target.ts` (`setTarget`); `src/merge.ts:33` | S |
| `pipe-agent-board-env` | Test writers and step authors get the run's environment, with `WERK_LOG` and `WERK_BOARD`. The card says they get none. | `src/instructions.ts` (`agentEnv` with no `werkBin`) | S |
| `build-decision-card-refused-proposed` | A card that cannot become decided is discarded, not proposed as undecided. | `src/decision-cards.ts` (`cli(['discard', id])`) | S |

Plan, board and command line

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `plan-writer-rights` | Spec and ticket writers have `Write` with no path limit, and no restricted tool set. The card says the runtime refuses a write outside their files. | `src/plan.ts` (`SPEC_TOOLS`); `src/plan-ticket-step.ts:37`; `src/prototype.ts` (`toolArgs`) | M |
| `plan-ticket-watch-place-keeps-block` | `ticket place` writes `ticket.cites` for each open ticket, and that lifts the `cited-changed` hold. | `src/ticket-place.ts:183`; `src/board.ts:568` | S |
| `plan-extend` | A rewrite that fails its checks twice stops the plan. The old ticket text is not put back. | `src/plan-ticket-step.ts` (`writeAllBodies`); `src/plan.ts:515` | S |
| `plan-stage-archived-files` | An archived ticket is not in the set, so a ticket that it blocks fails `blocked_by`. The outline check counts archived files as cover. | `src/ticket-place.ts` (`offBoard`); `src/plan-ticket-step.ts` (`outlineProblems`) | M |
| `plan-answers` | Answers enter as open ghosts, not as decided proposals. A duplicate id does not stop the plan. A malformed entry is dropped with no message. | `src/plan.ts` (`readProposals`, `propose`) | M |
| `agents-cli-plan` | A stopped plan exits 1. The card says 2. | `src/cli.ts` (`if (!result.ok || ...) process.exitCode = 1`) | S |

Measures and views

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `ms-cost-history` | The Measure tab counts each terminal turn as plan cost, also a turn that wrote no card. The log has 270 such turns, $115.84. | `src/measures.ts` (`spend`) | S |
| `ms-cost-total` | Same turns in the total. A headless session in the project root counts twice. `cost import` reads worktree folders of all projects. A restarted chat is two chats. The panel shows no tokens, time or unpriced list. | `src/measures.ts`; `src/cost-history.ts:215-235,373` | M |
| `ui-board-pass-number` | The ended events repeat `pass`. The fallback for a step with no pass is not built. The held-out writer sessions of a ticket have no pass, so the view drops them. | `src/ticket-pipeline.ts:610`; `src/heldout.ts:125` | S |

Stale card text (the code is correct, per `val-heldout-own`)

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `val-stage` | The card says the held-out set runs after each merge. It runs once at the end of the run. `build` says the same. | `src/run.ts:850` | card |
| `pipe-rubric` | The card says the held-out set runs after the merge, and judgements after green checks. | `src/build.ts`; `src/run.ts` | card |

## Not built (12)

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `build-merge-red-follow-ticket-paths` | A path is cut to its file name. There is no `<path>` placeholder and no `stack` block. | `src/follow-up.ts` (`bareFileNames`); `src/ticket.ts` (`filePaths`) | M |
| `plan-stage-new-numbers` | No new number. A new ticket on a used number goes back to the writer, then is dropped. | `src/plan-ticket-step.ts:109-126` | M |
| `plan-stage-shape-open-only` | The shape check reads done and archived tickets too. | `src/plan-ticket-step.ts` (`existingFiles`) | M |
| `val-heldout-final-steps-recorded` | The pipeline log has no record per step of the final run. | `src/pipeline.ts:21` (`StepKind`); `src/run.ts:440` | M |
| `build-main-red` | The digest has no "main line red" count. | `src/digest.ts` (`## Measures`) | M |
| `build-arbiter-count` | The digest has no arbiter count by cause. | `src/digest.ts` (`## Measures`) | S |
| `build-ticket-passes` | No passes-per-story median, no 20% trigger, no reader for the card. | `web/measure-panels.js`; `web/measure.js` (`READERS`); `src/measures.ts:230` | M |
| `plan-stage-archive-shown` | The board keeps no archiver. `ticket list` prints no actor and no reason. | `src/ticket-verbs/list.ts`; `src/board.ts:552` | M |
| `plan-ticket-watch-seen` | The block event names no decision log. `seen` is only on `ticket.decision-changed`. | `src/ticket-watch.ts:127`; `src/log.ts:122` | S |
| `how-test-heldout-folder` | The browser test run reads `e2e` only, not the test writer's folder. | `playwright.config.ts:12` | S |
| `build-overseer-review-asks` | No ask of the card reviewer goes to an overseer. The card is conditional. | `src/mark-review.ts:85` | M |
| `how-arch-harness-per-role` | No harness setting per role. This can be a product card, not a prototype card. | `src/prototype.ts` (`spawn('claude')`) | L |

## Partly met (80)

### Can change a build result or lose work (fix first)

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `pipe-review` | A silent or unreadable review counts. After two, a candidate merges with no review. | `src/build.ts` (`finalReviews++`) | S |
| `pipe-visual-review` | The visual judge is inside the same two-run limit. After two reviews it never runs. | `src/build.ts` (`MAX_FINAL_REVIEWS`) | S |
| `build-judge-reask` | A grader reply with no usable line passes the pass. | `src/grade.ts:40-59` | S |
| `build-watchdog` | A throw at the merge step ends the whole run. | `src/run.ts:752` | S |
| `build-archive-ends` | After an archive, later checks still run to the end. `runCheck` does not test a signal that is already aborted. | `src/loop.ts` (`addEventListener('abort')`) | S |
| `build-column-live` | A green, unmerged ticket can get a new builder pass before its merge. | `src/run-state.ts` (`resumeOf`) | M |
| `build-retry-cap` | Green passes count against the cap. | `src/run-state.ts:74` | S |
| `build-no-progress` | The repeat ladder starts empty in a later build. Free passes also seed it. | `src/build.ts` (`ladder`, `priorFingerprints`) | S |
| `build-heldout-main-clash` | The pass commit is read before the tip comes in, so a red step can count as a main clash, which is free. | `src/build.ts` (`stepClashOf`) | S |
| `build-map-pinned` | Each build reads the map as it is at its start. A card change in a run changes later briefs. | `src/run.ts:611` | M |
| `build-died` | `*` The Build and Resume exit does not reap. The restart loses `--cap` and `--budget`. A moved main line drops the dead branch. | `src/board-routes.ts:169-182,456` | M |
| `build-died-continue-new-build` | `*` The new build does not name the dead one, and opens a new card obligation. | `src/build.ts:390` | M |
| `val-heldout-binder` | The write check is `git status`. A writer that commits hides an edit. | `src/heldout.ts:737` | S |
| `val-heldout-notrun-time-limit` | A writer that hits its limit ends all steps as not run. The code does not read the report file. | `src/heldout.ts:733` | M |
| `val-heldout-final-followup` | A capped follow-up is archived, so the same step can be filed again. | `src/run.ts:296,463` | S |
| `val-heldout-own` | `*` A step that left the gate is not in the digest. Red history does not cross builds. | `src/own-steps.ts:68,104`; `src/digest.ts` | S |
| `val-heldout-evidence` | `*` No whole output for a newly bound step. Folder labels repeat and overwrite. Only two file kinds are kept. | `src/heldout.ts:883`; `src/own-steps.ts:75`; `src/heldout-evidence.ts` | M |
| `val-heldout-fresh` | `*` A card version is a text print, not a log position. A link change does not mark steps stale. | `src/heldout.ts:202` | S |
| `val-heldout-notrun` | `*` Not-run steps of a ticket build get no badge. The tooltip says "G2 waits". | `src/run.ts:442`; `web/board.js:227` | M |
| `build-grade-defer` | `*` `deferred` is not reset per pass, so a follow-up can quote closed gaps. | `src/build.ts:719,1074` | S |
| `plan-ticket-watch` | `*` A change and a revert during a run leave no mark. The watch does not run when the server opens a project. | `src/ticket-watch.ts`; `src/server.ts` (`openProject`) | M |
| `plan-ticket-watch-folder` | `*` `place` can compare a scratch map with the real board. | `src/ticket-place.ts:207` | S |
| `build-run-guard` | A run on `#what` does not block a start below it. | `src/stage.ts` (`ancestorsOf`) | S |
| `build-run-guard-plan-blocks` | Same root gap for a plan that works. | `src/stage.ts` | S |
| `pipe-ticket-moves` | `*` Archive overwrites the reason. The merge loop undoes an agent's move to `blocked` at once. | `src/board.ts:552`; `src/run.ts:726` | S |

### Agent sessions, overseer, offline

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `build-overseer` | `*` Only the builder gets the loop classifier. Plan writers have no watch. | `src/build.ts` (`watch`); `src/plan.ts` | M |
| `build-overseer-asks` | The builder does not start in the automatic permission mode. | `src/prototype.ts` (headless args) | S |
| `build-overseer-inflight` | The probe samples all children of the agent, not the tree of the call. | `src/prototype.ts:441` | M |
| `build-overseer-loop` | The limit of 5 agents at once is not held (6 body writers). | `src/plan-ticket-step.ts:35` | S |
| `build-overseer-silence` | `*` The card reviewer and red sorter get 180 s. A plan writer's long tool call counts as silence. | `src/run.ts:117`; `src/final-sort.ts` | S |
| `build-offline` | `*` A step outside `build.ts` does not run again after an outage. | `src/build.ts:713` | M |
| `build-offline-resume` | `*` Same: plan, held-out, review and classifier steps fail on an outage. | `src/plan.ts`; `src/heldout.ts`; `src/final-sort.ts` | M |
| `build-offline-class` | The patterns do not match "Request timed out". The exact text of the command line is not checked. | `src/connection-text.ts` | S |
| `pipe-agent-scratch-write` | `*` No empty scratch map for a builder. | `src/session-werk.ts`; `src/project.ts` | M |
| `pipe-model-per-role` | Arbiter, visual judge, card reviewer, red sorter and titler are not in the card's table. | `src/instructions.ts` (`modelArgs`) | card |
| `build-stateless` | The builder prompt has no rubric section. Low confidence. | `src/build-prompt.ts` (`buildPrompt`) | S |
| `build-failure-record` | `*` No record for a died pass. An unreadable visual judge is `infra`, not `judge-defect`. | `src/failure-record.ts` (`classify`) | S |
| `build-failure-record-person-gap` | `*` A mixed grade never sends its flagged lines to the arbiter. | `src/build.ts:1185`; `src/decision-pass.ts` | S |

Stale text near these cards: the builder prompt says `WERK_LOG and WERK_BOARD are already set` (`src/build-prompt.ts:373`). That is false now.

### Plan, board and command line

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `build` | The card says the held-out set runs after each merge. See `val-stage` above. | `src/run.ts:850` | card |
| `pipeline` | Only gate G2 works. G1 and G3 are types only. | `src/board.ts:219` | L |
| `build-budget-money` | The median leaves out follow-up tickets. | `src/build.ts` (`greenCosts`) | S |
| `build-budget-money-hard` | A silent red pass at the ceiling drops the "money ceiling" reason. | `src/build.ts:1253` | S |
| `build-run-budget` | `*` Uses the cost of this process, not the cost on the board. The digest does not name the budget. | `src/run.ts:665` | S |
| `build-run-restart` | `*` A ticket in `merging` is reported archived and is not. | `src/board.ts:539-548,950` | S |
| `build-run-review-all-proposed` | `*` Reads only the proposals of this run. | `src/card-review.ts:46` | M |
| `build-conflict-agent` | The session also gets commit messages and can fix other files. The plan file already lists this card change. | `src/conflict.ts` | card |
| `build-followup-file` | `*` The source drawer lists held-out follow-ups only. | `web/board.js:857` | S |
| `build-report` | `*` No pull-request text. A later build does not read the earlier report. | `src/build.ts:728` | L |
| `how-pipeline-seam` | `*` Most builder-loop tests call `build()` in process. | `src/testing/fixture.ts:142` | L, or card |
| `build-agent-decisions-plan-place` | `*` Decisions are a separate tab, which `ui-board-plan-heldout` asks for. | `web/board.js:649` | card |
| `agents-cli-loop` | `*` No `--basis`, no grader or review, builds werk's own root and not the target. | `src/loop.ts`; `src/cli.ts:1891` | M |
| `agents-cli-run` | `*` No `start`, `resume`, `stop` subverbs. | `src/cli.ts:1935` | S |
| `agents-cli-change-request` | `*` The verb is `followup`. A correction has no number. | `src/verbs/followup.ts` | S, or card |
| `plan-archive` | `*` Restore does not restore the old blocked reason. | `src/board.ts:552` | S |
| `plan-files-place` | `*` This repository tracks `.werk/specs/` in git. | `.gitignore` | S |
| `plan-scope` | `*` The walk goes through a stale card. | `src/plan-tickets.ts:45` | S |
| `plan-stage-index` | `*` The index also lists open and in-scope cards. | `src/plan-tickets.ts:177` | S |
| `plan-stage-retry-answers` | `*` The answers file is not cleared between outline tries. | `src/plan-ticket-step.ts:93` | S |
| `plan-ticket-set-checks` | `ticket check` with no `--cards` skips the cards check. | `src/ticket-verbs/check.ts` | S |
| `plan-ticket-shape` | `*` Checks presence, not the order. | `src/ticket.ts:132` | S |
| `pipe-board-log` | `*` Some event names are not in the past tense. | `src/board.ts:46` | L |
| `pipe-board-replan` | `*` An ignored replan is not set aside. | `src/board.ts:462` | S |

### Measures

| Card | Gap | File | Size |
| --- | --- | --- | --- |
| `ms-kill-state` | 4 of the 7 reader ids are not on the map. A card shows the recorded state, not the live state. | `web/measure.js` (`READERS`); `web/app.js:429` | M |
| `ms-review-unchanged` | The share is computed and not shown. Its two reader ids are dead. A fix also needs a metric criterion on the map. | `web/measure.js:91` | S |
| `ms-fold-time` | Some full folds are not timed. The panel reads the dead id `pr-log-snapshot`. | `web/measure.js:464`; `src/build.ts:430`; `src/log.ts` | S |
| `ms-outcome-escape` | `escapes` is computed and no view shows it. | `src/measures.ts:322` | S |
| `ms-outcome-followup` | `followUps` is computed and no view shows it. No trend alert. | `src/measures.ts:321` | M |
| `ms-col-time` | `*` The column report has no reader. | `src/col-time.ts:52` | S |
| `ms-outcome-interv` | `*` No totals per ticket or card, no trend alert. | `web/measure-panels.js` | M |
| `ms-outcome-chat-wait` | `*` A wait starts at any message with an offer. The panel links to a dead id. | `src/flow.ts:237`; `web/measure.js:323` | S |
| `ms-trend` | `*` Alerts for effort only. | `web/measure-panels.js:150` | M |
| `ms-fail` | `*` A conflict-only pass gets cause `unknown`. | `src/build.ts:842`; `src/fails.ts:80` | S |
| `ms-fail-cause` | `*` `failReport` does not read the failure record. | `src/fails.ts:90` | M |
| `ms-cost` | `*` A session with no price omits the cost. No distribution view. No merge cost per run. | `src/heldout.ts:137`; `src/card-review-run.ts:141` | M |
| `ms-cost-model` | `*` No period filter, no token share. | `src/cost.ts:449` | S |
| `ms-store` | `*` No step events for spec, tickets, resolve checks or base checks. A stopped pass has no end. | `src/plan.ts:314`; `src/build.ts`; `src/pipeline.ts` | M |
| `ms-store-detail` | `*` An old map never gets the ignore rules. | `src/pipeline.ts:250`; `src/log.ts:32` | S |
| `ms-replay` | `*` A variant cannot set a model per stage. | `src/replay.ts:77` | M |
| `ms-visual-cost` | `*` Only the median share shows. A retried judge does not count. | `web/measure.js:148`; `src/visual-cost.ts:12` | S |
| `pipe-review-severity` | `*` No count of medium and low findings per ticket. | `src/measures.ts` | M |

Also outside these cards: the `vi-flow-ms-*` panel ids in `web/measure.js` are not on the map.

## Not verified (5)

Each waits for a plan item.

| Card | Item | Note |
| --- | --- | --- |
| `build-check-reap` | 3 | Today only the process group stops. |
| `build-folder-reap` | 3 | The item text does not name the folder sweep before a tree removal. Give this to the item 3 agent. |
| `build-test-time-limit` | 5 | |
| `pipe-affected-tests` | 4 | |
| `build-full-suite-main` | 4 | |

## Decided cards that an open plan item will contradict

| Item | Cards |
| --- | --- |
| 2 | `build-merge-red` and `build-merge` ("a red check does not stop the merge"), `pipe-ticket-moves`, `build-conflict-sendback-first` |
| 5 | `build-check-load-limit` (up to 3 rounds), if a silent check stops inside a round |
| 7 | `build-conflict-sendback-first` (order), `build-merge-red` and `build-followup-file` (one shared flaky ticket) |
| 8 | `plan-ticket-checks` ("a failed ticket does not go on the board"), `build-place-tickets`, `build-followup-file`, `build-grade-defer`, `build-merge-red-follow-ticket-paths` and `-shows-tail` |
| 9 | `build-parallel`, `plan-tickets-review-order` (a refused edge is not added), `plan-ticket-shape` if the soft order is a new header line |

## Card against card (Eryk decides)

1. `build-ticket` says a later build continues the earlier branch when it is on the tip. `build-ticket-keep-branch` says it always starts from the tip. The code follows the second.
2. `pipe-grader-converge` says a new build starts a fresh grade. `build-findings-ledger` says it starts from the last grade. The code follows the second.
3. `plan-shape` says the plan goes on the board after its retries. `plan-tickets-keep-passing` says it stops. The code follows the second.
4. `build-run-restart` archives each unfinished ticket. `pipe-ticket-moves` says a `merging` ticket cannot be archived.
5. `plan-writer-rights` says a writer has no `werk` command. `plan-tickets-body-input` lets it read a card by id.
