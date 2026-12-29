# Held-out follow-ups: the grouping of v0/141 and v0/142

## Answer

Do not split v0/141 and v0/142 into 4 tickets. The grouping is wrong, and most of the 12 steps are not product faults.

- 1 step is a product fault: 52.4.
- 2 steps sit between two decided cards that disagree: 126.2 and 29.4. A person decides.
- 1 step asks for a control that no card asks for: 55.4. A person decides.
- 8 steps ask for behaviour that a card or the v0 spec rules out: 30.2, 30.4, 36.2, 38.1, 55.1, 55.3, 76.2, 77.2.

The causes ask for **1 ticket now**, and for **at most 3** after the decisions.

A builder cannot merge v0/141 or v0/142 as written. The merge gate runs each carried step. To pass 8 of them, the builder must work against a card or the spec.

## Why the grouping is wrong

The grouping key is the last output line that names an error (`errorLine` and `groupReds` in `src/final-sort-text.ts`). `finalFollowUps` in the same file then makes one ticket for each group with the cause "product".

| Ticket | Grouping key | What the key means |
| --- | --- | --- |
| v0/141 | `Error Context: ../../../../../../..<tmp>` | The last line of each red browser test. It names no error. |
| v0/142 | `- Expected - 1` | The header of an assertion difference. It names no error. |

The sort agent reads only the output of the first step of each group (`sortPrompt`). So it judged 126.2 and 29.4. The other 10 steps got the cause "product" with no check.

The paths in each ticket share no cause. v0/141 covers the plan card, the plan drawer, board addresses, the command line, page navigation, the tab strip and composer menus. v0/142 covers ticket placement, card marks and card counts.

The same fault can hide results in other groups. Step 99.1 got the cause "step" from the output of 31.2. Nobody checked 99.1.

## The 12 steps

"Confirmed" means that I read the output and the card, spec or source that decides it. I did not run a test.

| Step | Cause | Status |
| --- | --- | --- |
| 52.4 tab strip | Product. With 4 tabs in the narrowest pane, the chip cuts off the card id. The first test also failed on a 1 px limit; the fresh test allows it. | Likely. From the fresh test report and `tabs/web/src/strip.tsx`. |
| 126.2 G2 box | `#ui-board-plan-approve`: the box is under the agent log. `#ui-board-plan-drawer`: the G2 control stays above the tabs. The product follows the second card. | Confirmed conflict. |
| 29.4 second place | `#pipe-board-replan`: a replan replaces the title and keeps the archive state. `#plan-stage-archived-files`: a place skips the file of an archived ticket. The product follows the second card. The v0/142 cites do not include it. | Confirmed conflict. |
| 55.4 close control | The drawer has no close control. I found no card that asks for one. Back closes the drawer. | Confirmed. A person decides. |
| 30.2 unknown board address | The step wants "not found" for `/board/<x>`. The v0 spec makes `/board/<subtree>` the plan drawer address. The product says that the plan is not there. The card for this address, `#v0-plan-address`, is still a proposal. | Confirmed against the spec. |
| 30.4 move to done | The step moves a ticket to done from the command line. `#agents-cli-tickets` allows only `blocked` and `ready`. The test stops here, so the rest of the path is not checked. | Confirmed. |
| 36.2 `werk stale m` | The step wants Q in the list. Q depends on M but is not below M in the tree. `#agents-cli-review` lists a card and everything below it. | Confirmed. |
| 38.1 map tab | The step wants the map home. `#ui-tabs-last-place`: the Map tab opens the last card. The first test also waited for an old empty-chat text (`#chat-pane-empty` replaced it). | Confirmed. The steps after the map tab are not checked. |
| 55.1 gate on the plan card | The step wants a waiting gate after a plan. The v0 spec says that only G2 exists. The rest of the path passed. | Confirmed against the spec. `#pipe-gates` still lists G1. |
| 55.3 gate on the plan card | Same as 55.1: the step wants a passed gate before the build. The first test also did not see a ticket in done. The fresh test does not report that. | Gate: confirmed. Ticket in done: a test fault (guess). |
| 76.2 open count | The step counts a postponed card as not open. `#map-out-of-scope`: it counts as open. | Confirmed. |
| 77.2 command menu | The step wants one command list for all conversations. `#chat-command-source`: each conversation keeps the list of its own latest agent. | Confirmed. |

## Overlap with v0/137 to v0/140

| Ticket | Files it changes now | Overlap |
| --- | --- | --- |
| v0/137 | `board/web/src/plan-drawer.tsx`, `board/logic/src/detail.ts`, `digest-parts.ts`, `e2e/plan.e2e.ts` | **126.2 and 55.4 change `plan-drawer.tsx`.** Wait for the merge. |
| v0/138 | `e2e/support.ts`, screenshot files | No product overlap. |
| v0/139 | `chat/web/src/pane.tsx`, `conversation.tsx`, `client/search.tsx`, `e2e/chat.e2e.ts` | No overlap with 52.4. The v0/141 "composer menus" scope touches the same pane. |
| v0/140 | Not started. Search result titles. | No overlap. |

## Proposed regrouping

### Now

1. **A chip keeps its card id readable in a narrow chat pane.** Path 52.4. About 1900 characters. No overlap, so it can build now.

### After a decision (only if the product must change)

2. **The plan drawer places the G2 box and closes by a control.** Paths 126.2 and 55.4. About 2900 characters. Both change the same drawer file. Start after v0/137 merges. First amend one of the two drawer cards.
3. **A second place rewrites the title of an archived ticket.** Path 29.4. About 2000 characters. First amend `#plan-stage-archived-files` or `#pipe-board-replan`.

### No ticket

Rewrite the steps for 30.2, 30.4, 36.2, 38.1, 55.1, 55.3, 76.2 and 77.2. If you want the behaviour of a step, change the card first, then make a ticket.

## Ticket size

| | v0/141 | v0/142 |
| --- | --- | --- |
| Total | 9129 | 4821 |
| Path text | 5666 | 2610 |

- The template repeats one acceptance line for each path (about 190 characters for each). One shared line, "A user can follow each path above...", saves about 1500 characters in v0/141 and 400 in v0/142.
- The path text stays word for word. So v0/141 cannot fit in one ticket. v0/142 also stays over 4000 characters with one shared line.
- The "Before you build" block (646 characters) appears one time in each ticket.

## Faults in the tool

1. The grouping key accepts `Error Context:` and `- Expected - N` lines.
2. The sort agent judges one step and gives its cause to the full group.
3. The follow-up writer does not split a ticket that is over 4000 characters.
