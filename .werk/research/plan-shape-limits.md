# Plan shape: chain limits 6 to none, and a soft order edge

Analysis of the v0 plan of 26 December. No code, board, plan or card changed.

## Answer

1. A limit of 7 or 8 does not solve the problem. Of the 36 dropped edges, 7 gets 6 and 8 gets 22. No chain limit alone gets all 36.
2. With 3 build slots, the chain limit does not change the run time (estimate). The number of slots sets the time.
3. A higher limit has one cost: one stuck ticket holds back more tickets.
4. Recommendation: keep the limit at 6 and add a soft order edge. It keeps all 36 edges and blocks nothing.

## Plan version used

| Item | Source |
| --- | --- |
| Plan | plan `42030`, run from 05:00 to 05:20 local time |
| Tickets and edges before review | `.werk/tickets/v0/outline.json` (written 05:12): 82 tickets, 135 `blocked_by` edges |
| Edges the review reported | `.werk/plans/v0/42030/ticket-reviewer.jsonl`: 75 edges |
| What the program did | 38 added, 1 skipped (already held), 36 dropped |

The script runs the real `orderEdges`, `planShape` and `parseReview` on a copy of `src/`. Only the two constants became variables. At limit 6 the copy gives the same 36 refusal texts as `plan.ended`, and the same 82 `blocked_by` lists as the board.

Scripts: `/tmp/plan-shape-sim-7f3a/sim.ts` (run with `bun sim.ts`, about 3 minutes).

## Chain limits, with the "more than half" rule kept

"Fit" means that the final plan holds the edge, directly or through other tickets.

| Chain limit | Dropped edges that fit | Still out | Refused by chain / by half / both | Longest chain | Tickets lost when 1 ticket parks, average / maximum |
| --- | --- | --- | --- | --- | --- |
| 6 (now) | 0 of 36 | 36 | 33 / 2 / 1 | 6 | 7.9 / 40 |
| 7 | 6 | 30 | 27 / 3 / 0 | 7 | 8.6 / 41 |
| 8 | 22 | 14 | 13 / 4 / 0 | 8 | 9.3 / 41 |
| 9 | 24 | 12 | 9 / 3 / 0 | 9 | 10.2 / 41 |
| 10 | 29 | 7 | 5 / 4 / 0 | 10 | 10.8 / 41 |
| none | 32 | 4 | 0 / 5 / 0 | 14 | 11.6 / 41 |

- At 8, 10 and none, the "Refused" numbers are larger than "Still out". A higher limit adds early edges, and these push out 3, 2 and 1 edges that limit 6 accepted.
- The result depends on the order of the reviewer's edges. I shuffled the order 300 times. Edges that fit (minimum / median / maximum): limit 6 gives 0/2/5, limit 7 gives 7/16/19, limit 8 gives 17/23/25, limit 10 gives 24/29/30, none gives 31/32/32.
- "Tickets lost" counts the parked ticket itself and all tickets that wait on it. This is an exact property of each graph.

## The "more than half" rule

It is not the main blocker. At limit 6, a change of this rule gets at most 2 edges.

Three edges fail on it in most variants: `18 <- 03`, `30 <- 29` and `41 <- 05`. Ticket 03, 04 or 05 then holds more than 40 of the other 81 tickets.

| Chain limit | share 50% (now) | 55% | 60% | 70% | 80% or no rule |
| --- | --- | --- | --- | --- | --- |
| 6 | 0 | 1 | 1 | 2 | 2 |
| 7 | 6 | 6 | 9 | 8 | 8 |
| 8 | 22 | 21 | 21 | 23 | 23 |
| 10 | 29 | 29 | 31 | 32 | 31 |
| none | 32 | 34 | 33 | 36 (1 other edge lost) | 36 (all 75 fit) |

All reported edges fit only with no chain limit and a share of 72% or more. The longest chain is then 14, and ticket 05 holds 58 of 81. One park then loses 12.7 tickets on average and 59 at most.

## Effect on parallel builds

All times here are estimates. They compare variants. They do not predict a run.

Method: the real scheduler rules (ticket number order, no shared `touches`, 3 slots). The 40 built tickets use their real time from `building` to `done` (median 0.71 h, mean 0.90 h). The 42 others use the median.

| Chain limit | Run time, 3 slots | Longest timed chain (no slot limit) | Tickets that start before a needed ticket merges |
| --- | --- | --- | --- |
| 6 | 22.6 h | 8.0 h | 17 |
| 7 | 22.5 h | 8.3 h | 11 |
| 8 | 22.6 h | 9.8 h | 5 |
| 9 | 22.6 h | 10.5 h | 5 |
| 10 | 22.6 h | 10.5 h | 2 |
| none | 22.6 h | 12.0 h | 0 |

With the mean time for unbuilt tickets, all variants take 25.2 h to 25.4 h.

The chain limit starts to count with more slots:

| Slots | limit 6 | limit 8 | limit 10 | all edges |
| --- | --- | --- | --- | --- |
| 3 | 22.6 h | 22.6 h | 22.6 h | 22.6 h |
| 4 | 17.1 h | 17.1 h | 17.2 h | 17.2 h |
| 5 | 13.9 h | 14.0 h | 14.1 h | 14.8 h |
| 6 | 12.0 h | 12.1 h | 12.9 h | 14.3 h |
| 8 | 9.9 h | 11.1 h | 12.5 h | 13.9 h |

## What the dropped edges cost in the real run

- 14 dropped edges had a dependent ticket that started. For 9 of them it started before the needed ticket merged.
- Limit 7 covers 4 of these 9, limit 8 covers 8, and limit 10 covers all 9.
- 2 red passes come from these edges. The analysis said that no failed pass was traced. These 2 are now traced.

| Edge | Recorded cause | Conflict pass |
| --- | --- | --- |
| `09 <- 08` | "Ticket v0/08 merged a board log, a per-feature log and a core log factory that overlap the ones this ticket built." | 7.8 min, $2.25 |
| `12 <- 11` | "The main line's card edit ticket built the same edit operation, the decider type and the card read after this branch did." | 20.9 min, $2.79 |

Both edges fit at limit 7. With 2 cases, this can be chance.

A second effect exists. A builder that misses a part makes a placeholder. Ticket 15 made the starter button disabled, because the chat composer (ticket 18) did not exist. I did not check that later tickets connect each placeholder.

## The soft order edge

### Property

A second line in the ticket header, beside `blocked_by`:

```
blocked_by: 05
after: 11
```

- `blocked_by`: ticket 12 cannot be built without 05.
- `after`: build 12 after 11 if 11 can merge. 11 never blocks 12 for good.

### Who writes it

The program only. It writes `after` when the reviewer reports an order edge and the shape check refuses it. The reviewer and the writers change nothing. An edge that makes a cycle of `blocked_by` stays dropped.

### What the scheduler does

1. It does not start ticket B while a ticket in `after` is in `building` or `merging`.
2. Among ready tickets, it takes the ones with all `after` tickets merged first.
3. In all other cases B starts normally. A parked or blocked ticket holds nothing.

The builder brief gets one line in two cases. If B builds first: "Ticket A builds X and is not merged. Build only what you need." If A builds after B: "B merged without X. Connect it."

### Worked example: `12 <- 11`

- Ticket 11 builds the edit verb. Ticket 12 adds flags to that verb.
- The hard edge gives the chain `01 05 11 12 24 43 65` (7 tickets), so limit 6 refuses it.

| Time | What happened | With `after: 11` |
| --- | --- | --- |
| 07:15 | 11 starts | the same |
| 07:27 | 12 starts beside 11 | 11 is in `building`, so the scheduler takes 13 |
| 07:38 | 11 merges, and the first pass of 12 ends in a conflict | 12 is free, and its tree holds the edit verb |
| 07:39 to 08:00 | 12 runs a 20.9 min conflict pass | no conflict from this cause |

If 11 parks, 12 still starts.

### Result in the simulation

With `after` for all 36 edges at limit 6, no ticket starts before a needed ticket merges (17 without it). Run time stays 22.6 h, and idle slot time stays near 2 h (estimate).

## Comparison

| | Raise the limit to 8 | No shape check on review edges | Soft order edge |
| --- | --- | --- | --- |
| Dropped edges kept | 22 of 36 | 36 of 36 | 36 of 36 |
| One park loses, average / maximum | 9.3 / 41 | 12.7 / 59 | 7.9 / 40 (as now) |
| Longest chain | 8 | 14 | 6 |
| A wrong reviewer edge | blocks a ticket | blocks a ticket | changes the order only |
| Code | one constant | small | header, plan step, board event, scheduler, brief |
| Cards to change | `#plan-shape` | `#plan-tickets-review-order` | `#plan-tickets-review-order`, `#build-parallel` |

The code size of the soft edge is small to medium (estimate).

## What the simulation does not cover

1. It applies the reviewer's edges to the existing outline. The outline writer reads the limit in its prompt, and it wrote chains of exactly 6. With limit 8 it can write a different plan.
2. It has no conflicts, retries, parks or load in the run times. At 13.8 h it finishes 45 tickets, and the real run finished 40.
3. It uses one plan. Another plan can give other numbers.
