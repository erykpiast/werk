# Gap fix plan (328 cards)

Starts after pipeline step 9 and after the urgent agent's work is committed. No file changed. Spot checks read the code; I ran no tests and opened no page.

## Totals
| Part | Gaps |
| --- | --- |
| U: urgent, other agent | 6 |
| W0: green base | 7 |
| W1: verdicts, data loss, security | 51 |
| W2: the rest, code only | 184 |
| (b) need your choice | 18 |
| (c) very large | 62 |
| Total | 328 |

r11 (subagent log view, not a card) is extra.
U is my assumption: map-local-ignore, build-board-local, proj-list, proj-address, proj-display, proj-serve-trust (the tree already shows edits for them). Confirm the list. chat-context-pie is not in it: `clearContext` in src/agent.ts still deletes the chat log.

## #how rules that fight the order
1. A red suite hides every later verdict. pipeline-impl-plan.md records 3 failing tests, one of them how-test-limit-fixed. Fix first.
2. how-lint: `biome format` reports 151 errors. Format before any parallel work.
3. how-test-fake and how-test-store: decide the one test harness before W2, or W2 writes tests twice.
4. how-modules and how-verb-registry: split cli.ts and server.ts before W2. This is what lets lanes run at once.
5. how-typecheck: 881 errors with the array/map rule (the card measured 394), so it touches nearly every file. Add an error-count ratchet in W0 and fix last.
6. how-stack (React): decides whether 61 view gaps (3D2, 3E2, 3F1, 3F2, 3G2) are fixed now or once, in the rewrite. Ask before W2.
7. how-devex-docs: many card ids in code name no card (audit: 1093 of 2016). Remap in W0. The mapping is .context/map-rework/out/final/mapping.tsv, which git ignores, so it exists only on this machine.

Every batch brief should say: cite existing card ids; new behaviour goes in a new module; no new `any`; format; `WERK_` prefix; theme colour roles only; run `bun test --timeout=30000`, not `bun run test`.

## Batches, in order
"1x" = audit rows read by only one agent (`*`).

**W0, alone (7):** how-test-limit-fixed, how-test-coverage, how-test-e2e-name, how-lint, how-checks, how-toolver, how-devex-tasks. Also fix the 2 other red tests, add the ratchet, remap card ids.

**W1. 1A ∥ 1B ∥ 1C ∥ 1D, then 1E.**
- **1A judges, 11.** build.ts, grade.ts, grade-parse.ts, loop.ts, failure-record.ts. pipe-grader, build-ticket (grader after green checks), pipe-review, pipe-visual-review, build-judge-reask, pipe-grader-converge, build-archive-ends, build-no-progress, build-heldout-main-clash, build-grade-defer, build-budget-money-hard. 1x: 1.
  - Second check: a grader reply of `[]` is re-asked, then every line is dropped and the pass is green. build-judge-reask allows a missing line; build-ticket forbids a broken grader passing.
- **1B run and board lifecycle, 11.** run.ts, run-state.ts, board.ts, board-routes.ts, stage.ts. build-machine-healthy, build-watchdog, build-column-live, build-retry-cap (keep a limit on queue returns), build-run-guard, build-run-guard-plan-blocks, pipe-ticket-moves, build-run-restart, build-died, build-run-budget, ui-board-plan-stop. 1x: 4. Steps 3-9 edit these files, so locate by symbol.
- **1C map integrity, 11.** cli.ts, amend.ts, fold.ts, log.ts. map-reopen-only-leaves-decided, map-wait, map-review-confirm, map-paused, agents-cli-review, map-contract, map-frozen, map-restore (merge after 1D; also server.ts), map-links, agents-cli-args, map-log-refuse (only: set a bad line aside).
- **1D chat safety and data, 7.** agent.ts, server.ts, permission.ts, app.js. chat-context-pie, chat-always-allow, chat-images, chat-approval (Escape also denies an ask), chat-open-card, chat-model, chat-tabs-park.
- **1E held-out and agent write limits, 11.** heldout*.ts, own-steps.ts, instructions.ts, plan.ts, prototype.ts, target.ts, sysdiag-sync.ts. val-heldout-rebind-red, -unbuilt-no-owner, -feedback, -binder, -notrun-time-limit, -final-followup, pipe-agent-board-env, plan-writer-rights, build-target, ui-diagram-sync-agents, proj-many.

**Between W1 and W2, each alone:** C1 module split, then the C2 one-fake and fresh-project parts (see (c)).

**W2. Lanes P, B, V, W, S, A run at once; batches inside a lane run in order. Lane M starts after P and B.**

Lane P, plan and tickets:
- **3A1 writers, 10.** plan*.ts, ticket.ts. plan-extend, plan-answers, plan-stage-archived-files, -new-numbers, -shape-open-only, -index, -retry-answers, plan-scope, plan-ticket-shape, plan-ticket-watch-place-keeps-block. 1x: 4.
- **3A2 watch and ticket verbs, 10.** ticket-watch.ts, ticket-verbs/, decision-cards.ts. plan-ticket-watch, -watch-folder, -watch-seen, -set-checks, plan-archive, plan-files-place, plan-stage-archive-shown, ui-board-ticket-check-no-spec, agents-cli-plan, build-decision-card-refused-proposed. 1x: 4.

Lane B, build:
- **3B sessions, overseer, offline, 13.** prototype.ts, connection-text.ts, build.ts, final-sort.ts. build-overseer, -asks, -inflight, -loop, -silence, -review-asks, build-offline, -resume, -class, pipe-agent-scratch-write, build-stateless (low confidence), build-map-pinned, build-died-continue-new-build. 1x: 7.
- **3C2 records and follow-ups, 12.** follow-up.ts, digest.ts, card-review.ts, loop.ts. build-merge-red-follow-ticket-paths, build-failure-record, -person-gap, build-budget-money, build-run-review-all-proposed, build-followup-file, build-main-red, build-arbiter-count, pipe-board-replan, agents-cli-run, agents-cli-loop, agents-build-rule-titles. 1x: 7.
- **3C1 held-out reporting, 6.** val-heldout-final-steps-recorded, -own, -evidence, -fresh, -notrun, how-test-heldout-folder. 1x: 4.

Lane M, measures:
- **3D1 data, 12.** measures.ts, cost*.ts, fails.ts, pipeline.ts, replay.ts. ms-cost-history, -cost-total, -cost, -cost-model, -fail, -fail-cause, -store, -store-detail, -replay, -outcome-chat-wait, -col-time, pipe-review-severity. 1x: 10. Recheck the cost figures first.
- **3D2 panels, 19.** web/measure*.js. ms-kill-state, -review-unchanged, -fold-time, -outcome-escape, -followup, -interv, -trend, -visual-cost, build-ticket-passes with ui-measure-passes, ui-measure, -waits, -effort, -ref, -gauges, -cost, -stage, -fails, -fold. 1x: 3. Needs map cards first: several reader and threshold ids name no card.

Lane V, board (after 3A2, shared board.ts):
- **3E1 control, 8.** board-routes.ts, board.ts, pipeline-layout.ts. ui-board-control, -trigger-waits, -one-write, ui-board-plan, -plan-events, -plan-id, ui-board-stop-while-alive, ui-board-pass-number.
- **3E2 view, 9.** board.js, ticket-view.js. ui-board-failed-state, -box-columns, -stop-confirm, ui-board, -status, -ticket-no-empty-slots, -control-archived-list, -drawer, ui-routes.

Lane W, web page (serial: all share app.js and style.css):
- **3F1 behaviour, 13.** ui-remove-btn, -header-index, -tabs, -layout-resize, -kill-rows, -reflink, -render, -card-hero, -card-links, -flow, -flow-loop, -flow-list, how-stack-view-with-route.
- **3F2 look, 11.** ui-theme, how-ui-neutral, -colour-roles, -ref, -text-fits, -states, ui-marks, -subcards, -layout, -crumbs, -search.
- **3G2 chat page, 9.** chat-command-source, -tabs-park-menu-row-shows-first, -stream, -render-in-page, -tabs-signal, -stop-hover, -tabs-reap, -tabs-signal-parked-no-pane, -assistant-topics.

Lane S, server and map:
- **3G1 chat server, 8.** agent.ts, convos*.ts. chat-log, -tool-collapse, -turns, -crash-retry-success, map-log-actor, chat-tabs-recall, agents-cli-convos, chat-title-small-model.
- **3H1 map commands, 10.** map-proposal-reason, -trace, -ghost-thread, -excerpt-pointer, -excerpt-frozen, -rollup, agents-cli-propose, -read, -convos-inbox-after-number, -convos-recall-thinking.
- **3H2 projects and setup, 9.** map-local-ignore-map-folder-werk-holds, map-folder, -tree, -root-titles, proj-add, -names, -locks-machine, agents-cli-name, how-cc-perms.

Lane A, agents:
- **3I1 prompts and reviewers, 15.** prompts/, .claude/agents, mark-review.ts, sysdiag-sync.ts. map-review-model, -review, -wording-reach, -review-asks, agents-place-root, align-diff, agents-instructions, -selfcontained, prin-logic, ui-diagram-fold, -grid, -redraw, -sync-trigger, -sync-verify, how-cc-subagents.
- **3I2 samples, 5.** prototype.ts (after 3B). agents-cli-sample, -sample-build-leaves-screenshots, align-ephem, -build-options, -build-tier.
- **3J tooling, 5.** how-ci, how-test-own-coverage, how-devex, how-devex-agents, arch-identity-loop-actor.

## (b) Questions (18 gaps; Q1 and Q2 also gate (c))
1. Your yes covers React and the architecture rules (39 gaps), but v0 builds the same from zero. a) rules for code, tests and lint here, React and ports only in v0 (I recommend this) b) everything here, React first c) everything here, after the fixes.
2. Hosted, remote run, other agent programs, own harness, distribution (12; v0 excludes most): a) build here b) leave to later, listed as open gaps.
3. Prefixed, past-tense event names (2) change the log format: a) rename and still read old names b) rewrite old logs c) postpone.
4. Design documents outside the map (1): a) delete b) move out of the repository c) keep.
5. `test:live` runs the real `claude` (1): a) delete b) keep outside all checks and amend the card.
6. Seven items where the audit prefers editing the card (chat-background-agents, chat-context-pie-reload, build-conflict-agent, build-agent-decisions-plan-place, pipe-model-per-role, agents-cli-change-request, how-pipeline-seam): a) change code, per your rule b) change these cards (name which).
7. The page's restore button is a third map write (2): a) remove it b) amend the card.
8. val-stage, pipe-rubric and build say held-out runs after each merge; val-heldout-own says at the end (3): a) update the three cards b) change code.
9. G2 approval box (1): a) above the tabs (ui-board-plan-heldout) b) under the agent log (ui-board-plan-approve).
10. edit/retitle on open cards without a proposal (1): a) allowed (agents-cli-write) b) proposal required (map-proposal).
11. Five other card-against-card pairs add no gap (list at the end of decision-audit-pipeline.md). Code follows the second card in the first three: a) update the losing cards b) go through each.

## (c) Very large (62); "steps" = one-subagent steps, rough
| Item | Gaps | Size, spot-checked | Steps |
| --- | --- | --- | --- |
| C1 module split | 2 | cli.ts 2,377 lines, 45 case labels; server.ts 1,391; leave app.js to C4 | 2-3 |
| C2 test structure | 5 | 131 test files, 26.9k lines; two fakes (239 and 271 lines) | 3-4 |
| C3 strict types | 1 | 881 index errors; 2,451 with checkJs on; about 120 `any` | 3-5 |
| C4 React client | 12 | 10.9k lines JS (app.js 4,150), 1.9k CSS, 12 browser specs | 8-12 |
| C5 packages, ports, core | 27 | about 30k lines of source re-homed; log.ts imports board and follow-up; fold.ts, agent.ts, server.ts import web/; Claude flags in 8 files | 10+ |
| C6 product future | 12 | each is a new part | not sized |
| C7 other large | 3 | pipeline (G1, G3), build-report, prod-no-screen | 1 each |

Also in C7's size class: the rule-module half of map-log-refuse (counted in 1C) and r11.
C2 gaps: how-tests, how-test-fake, -store, -env, -ui-principles.
C4 gaps: how-stack, -react, -islands, -shared-ui, -ui, -ui-lint, -api, -layout, how-dev-loop, arch-client, arch-web-ssr, chat-tabs-reload.

## Do not trust without a second check
- The `*` rows: heaviest in 3D1 (10), 3B (7), 3C2 (7).
- Every view batch (3E2, 3F, 3G2, 3D2): the audits never opened a page. Each needs a browser check.
- map-review and proj-many: never run in another project.
- 1A grader case above; 1B lines moving under steps 3-9.
- Confirmed in code: grader runs beside checks; two-review limit; clear deletes the chat log; one bad log line throws; two fakes; the import directions above. Not rechecked: most other rows.
- Parallel batches need separate worktrees. Commit the current uncommitted tree first.

### Critical Files for Implementation
- /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/src/build.ts
- /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/src/run.ts
- /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/src/cli.ts
- /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/src/server.ts
- /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/web/app.js
