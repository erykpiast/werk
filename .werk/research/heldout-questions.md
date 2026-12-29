# The 8 held-out questions of run `v0`

Answer 2 questions. The decision map answers the other 6.

In all 6 settled cases, the product is correct and the step is wrong.

Source of the questions: `.werk/board.jsonl`, events `ticket.decision` with source `heldout` (seq 3021 to 3042).

## Questions for you

### 1. Step 55.4: does a drawer on the board have a close button?

Example:

1. You send the address `/board/checkout` to a colleague.
2. The colleague opens it. The drawer of the plan of `checkout` shows under the columns.
3. The drawer has no ✕ button. The Escape key does nothing. Back leaves werk.

A click on the Board tab closes the drawer. The ticket drawer behaves in the same way.

| Option | Result |
| --- | --- |
| A. Add ✕ and Escape to the ticket drawer and to the plan drawer | The product changes. The step stays. |
| B. Keep no close button. Back and the Board tab close a drawer | The step loses its last two lines. |

Recommendation: A.

- The prototype has both (`web/board.js`: the button "Close (Esc)" and the Escape key).
- `#v0-bar`: "a gap between v0 and the prototype first shows a missing or unclear card". No card decides this, so add one.
- The highlighted Board tab does not look like a close button.

### 2. Step 30.2: what shows at the address of a plan that does not exist?

Example:

1. You type `/board/extra`. No plan has the name `extra`.
2. Today you see the board, its columns and the message "That plan is not there".
3. The step expects a not-found page with no columns.

| Option | Result |
| --- | --- |
| A. The board with the message | The product stays. The step changes. |
| B. A not-found page with no columns | The product and its own browser test change. The step stays. |

Recommendation: A.

- A missing ticket already behaves this way. `#ui-board-address`: "An address that names a ticket the board does not hold opens the board with a message that the ticket is not there."
- The proposed card `#v0-plan-address` already says it for plans. It waits for your ✓. Its text is: "An address of a subtree with no plan opens the board with a message that there is no such plan."
- The body of that proposal also holds an alternative and a review condition. Propose it again with clean words before you accept it.

With A, the step can use `/board/a/b/c` for the not-found page. No board view owns that address (`board/web/src/island.tsx`). I did not run it.

## Settled by a card

| Step | Verdict | Card and quote | The step must expect |
| --- | --- | --- | --- |
| 09.2 | wrong step | `#agents-cli-read` (command `werk show [<id>]`): "no id \| the first real card that has no parent" | `werk show` with no id prints that card. Use a command that needs an id for the "missing id" case. |
| 38.1 | wrong step | `#ui-tabs-last-place`: "The Map tab opens the card last open on the map." | The map tab stays on the card. The Home breadcrumb opens the home view. |
| 126.2 | wrong step | `#ui-board-plan-drawer`: "The G2 control and the running-state bar stay above the tabs." | The G2 box is above the tabs. |
| 29.4 | wrong step | `#plan-stage-archived-files`: "the place operation skip each file that the board holds as archived" | Archived ticket 03 keeps its old title. |
| 36.3 | wrong step | `#map-contract-basis`: "open, proto or stale \| no". `#map-reopen-postponed-ends`: "A postponed card stays open". `#map-review-confirm`: "It is also refused when ... the basis of C does not hold." | The confirm is refused while `C` depends directly on postponed `P`. |
| 55.3 | wrong step | `#ui-build-button`: "No pause comes between the plan and the run, so the tickets build with no review first." | No gate before the build. G2 shows after the run ends. |

Notes:

- 36.3: the refusal prints two commands, `werk status p decided` and then the confirm. The test ran only the second one. To keep the intent of the step, let `C` depend on `P` through a decided card `M`. The confirm then passes and `C` reads paused (`#map-paused`: "A paused card ... is still a basis that holds").
- 126.2: `#ui-board-plan-approve` still says "under the agent log". The card is from before the tabs existed (2026-12-17). The tabs rule is newer (2026-12-19).

## What to do with the steps

The follow-up tickets `v0/141` and `v0/142` carried 126.2, 30.2, 38.1, 55.3, 55.4 and 29.4. Both are archived. The next held-out run can file these steps again. Rewrite the 6 settled steps before that run.

## Card text to fix later

These texts conflict with the settling card. They can mislead the next judge.

1. `#ui-board-plan-approve`: "under the agent log" and the title "under the plan log".
2. `#pipe-gates`: it gives the plan stage a gate G1 that waits for a person. `#ui-build-button` has no pause there.
3. `#agents-cli-args-exit`: "a missing id" does not name the commands where the id is optional.
4. `#pipe-board-replan`: it does not say that a second place skips an archived ticket.

## Limits

I read the cards, the step texts, the test output and the source. I did not run tests or the product.
