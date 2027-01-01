# Rejected options and kill criteria move from card bodies to their fields

Date: 2026-12-30. Scope: all card bodies and all pending proposals.

Log before the first write: `/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/.context/card-fields/log.jsonl.before`.
Pending proposals before the first write: `.context/card-fields/pending.before.json`.

## What is not done (8 cards)

| Card | What stays | Why | What you do |
| --- | --- | --- | --- |
| `how-stack-islands`, `chat-permissions`, `ui-diagram`, `ms-outcome` | The sentence about the rejected option stays in the body. The option node exists. | The tool refuses an amend of a decided card with no kill criterion. These cards have none. | Give one review condition for each card. |
| `how-arch-fitness-io`, `how-arch-runner-pid` | The condition is now in the field, and also in the body. | The tool refuses the amend: no option and no waiver. | Say if an option was weighed. |
| `how-checks` | "No alternative was weighed." stays in the body. The pending proposal no longer has it. | The card was stale before this work. An amend of mine would clear that mark. | Accept or discard the pending proposal. |
| `build-test-limit-load` | The pending body keeps "Review condition: tests that pass on a quiet machine often fail as timeouts on a busy one." | The tool cannot stage a kill criterion in a proposal. | After the accept, record the new criterion and remove the old 45 s criterion. |

## Cards changed (35 bodies)

New option (6): `v0-role-settings-file`, `v0-worker-starts-core`, `v0-plan-in-worker`, `v0-prototypes-in-pipeline` (one each), `chat-agent-process` (two).

New kill criterion (28 cards in total, with the two that keep their body): `map-log-event-modules`, `map-manager`, `map-review-asks`, `map-review-amend`, `chat-model-ids`, `chat-context-pie-reload`, `chat-assistant`, `chat-subagent-logs`, `build-check-env`, `build-overseer-silence-tool-stream`, `plan-reads-target`, `plan-ticket-quotes`, `val-heldout-feedback`, `pipe-visual-shots`, `pipe-visual-reference`, `ui-diagram-metrics`, `how-test-runner`, `how-lint`, `how-arch-web-ssr`, `how-arch-fitness`, `how-arch-fitness-io`, `how-arch-runner-pid`, `ms-cost-model`, `chat-model-turn-record`, and the four `v0-*` cards.

- The four `v0-*` cards had the placeholder "revisit at any time". The real condition replaces it.
- `how-lint`: the fallback to ESLint is now part of the one criterion.
- `val-heldout-feedback`: the criterion is new wording of "This is watched, and fixed if the builder fits its code to them."

Body text removed because the field already held it: `val-heldout-binder-report-file`, `ui-diagram-redraw`, `build-merge`.

"No option was weighed" moved to the waiver reason: `how-tests`, `how-devex`, `build-dispute-false-finding-names-lines`, `build-dispute-spec-gap-names-question`, `build-dispute-no-record-keeps-class`.

## Pending proposals

All proposals that waited before are still pending. Six have new text:

- `v0-role-settings-file`, `v0-worker-starts-core`: no alternative and no condition in the body. The waiver "The weighed alternative stands in the body of the card." is gone, because the option exists.
- `pipe-visual-reference`: the condition is gone from the body.
- `map-fold-replay`: the 100 ms sentence is gone. The card already has this criterion.
- `how-checks`: "No alternative was weighed." is gone. The card has an option.
- `how-ci`: the macOS alternative is now the proposed option `how-ci:opt3`. Accept it together with the proposal, or discard both.

Two proposed cards were discarded and proposed again with the same words, links, option, criterion and status: `build-run-monitor-measure`, `build-failure-told`.

## Accepts and marks

- The log records 38 accepts as yours: 32 body amends of my own and 6 new options. No older proposal was accepted.
- The amends marked 53 cards stale. I read them with their link reasons and confirmed all 53. The only stale card left is `how-checks`, as before.

## Judgement calls: left in the body

No option node was invented for these.

- The body explains the rule by a contrast: `how-runtime`, `how-typecheck`, `how-arch-store`, `how-arch-own-harness-api`, `chat-agent-process` (the clipboard sentence).
- A "does not" sentence that is part of the behaviour, although an option covers it: `map-views-read-connect`, `chat-live-agent`, `build-arbiter-unreadable`, `proj-tracker-per-project`, `how-devex-docs`, `ui-board-views-one-structure`.
- Accepted risks: `val-heldout-binder`, `proj-locks-held`.
- A review trigger that is the rule itself, or a first guess for a number: `build-ticket-passes`, `ui-diagram-fold`, `chat-tabs-reap`, `build-overseer-silence`, `build-parallel`, `ms-rework-code`.
- Open questions: `val-measure`, `proj-tracker-tickets`, `chat-subagent-logs`.
- `map-wording-fields` (proposed by the map manager) shows a wrong body as its example.

## Cause

1. The map rework told its agents to keep the text in the body. `.context/map-simple-work/BRIEF.md` line 62: "If a body holds a review condition that is not in the `review-condition` field, keep it in the body and note it." Its area notes list the same cards that this work changed.
2. `prompts/agent.md`, "Frame a decision before choosing its parent", asks for an alternative and a review condition. It names no field for them. It also forbids an option for an alternative that nobody weighed. So an agent writes it in the body. The `v0-*` cards show this: they were proposed as open with "The plausible alternative is ..." and "Review when ..." in the body.
3. The run review saw those body blocks and recorded the waiver "The weighed alternative stands in the body of the card."
4. Tool gap: `propose` cannot stage a kill criterion or an option change.

## Recommended fix (not made)

1. Accept `map-wording-fields`.
2. Add to `prompts/agent.md`: "The body never holds a rejected option or a review condition. A rejected option is an option node. A review condition is a kill criterion. An alternative that nobody weighed goes in the `--unchallenged` reason."
3. Add the same rule to `prompts/agents/decision-reviewer.md`.
4. Make `add` and `propose` refuse a body with the labels "Alternative:", "Review when" or "Review condition:".
5. Let `propose` stage a kill criterion.

## Follow-up, 2026-12-31: a proposal can change a kill criterion

Steps 2, 3 and 5 of the recommended fix are done. Step 4 (refuse a body with these labels) is not.

- `werk propose <id>` takes the flags of `werk kill`, plus `--replace <n>`. Without `--replace`, the accept adds the criterion.
- The accept applies it and the discard drops it. The card view shows it in Before, Changes and After. The accept check counts it.
- A rejected option is not part of a proposal. It stays a proposed option node with its own accept.
- The body rule is in `prompts/agent.md` and `prompts/agents/decision-reviewer.md`. The map manager imports the first one.
- `build-test-limit-load`: the pending body has no "Review condition:" sentence. The new criterion waits in the place of the 45 s one. It names no fallback option. Nothing is accepted.
- The cards `map-proposal-kill` and `map-wording-fields` were already proposed and describe this behaviour.
- Log before the write: `.context/kill-proposal/log.jsonl.before`.

Checks: typecheck and lint pass. Browser tests: 80 pass. Unit tests: 2679 pass, 1 fails. `no test sets a time limit of its own` flags `src/run.test.ts:272`, a file this work did not change. The coverage gate passes.

Left behind: `/tmp/werk-killprop.rp177a` (11 GB, because the copy took `.werk/runs` and `.werk/archive`), `/tmp/werk-killprop.rp177a.orig` and `/tmp/werk-pwcache.*`. Safe to delete.

Found: `node_modules/node_modules` is a link to `node_modules` itself. It made the browser tests in a copy load the packages of this tree.
