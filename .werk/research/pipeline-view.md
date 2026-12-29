# The plan view and the ticket view show the whole pipeline

**Recommendation: option A, the stage map.** Open it:

```bash
open .werk/research/pipeline-view/A-stage-map/index.html
```

All three options are static mockups with a snapshot of run `v0` (2026-12-29, 16:56 UTC).
The product code is not changed. Each file has direct links: `#plan`, `#ticket/55`,
`#ticket/141` (a parked follow-up) and `#ticket/116`.

I checked that all 12 views open with no script error. The plan view of each option has all
40 step ids.

## Option A: a stage map on top

[Open](pipeline-view/A-stage-map/index.html). Screenshots:
[plan](pipeline-view/A-stage-map/plan.png), [ticket](pipeline-view/A-stage-map/ticket.png).

![A plan](pipeline-view/A-stage-map/plan.png)

- **Idea:** one flowchart from Plan to G3. Each stage is a box. Each step is a row in the box.
  Arrows lead from the validator and from the merge stage back to Build. The selected stage
  shows below the map. The ticket view uses the same map with the same positions.
- **Gain:** you see every step and its state with no click. The loop is a drawn arrow. You
  learn one layout for the plan and the ticket.
- **Cost:** the map is about 370 px high, so the board moves down. It needs about 1540 px of
  width. With the chat pane open, it scrolls sideways.
- **Cost:** the map shows round counts, not the order of the rounds in time.

## Option B: a run tree on the left

[Open](pipeline-view/B-run-tree/index.html). Screenshots:
[plan](pipeline-view/B-run-tree/plan.png), [ticket](pipeline-view/B-run-tree/ticket.png).

![B plan](pipeline-view/B-run-tree/plan.png)

- **Idea:** one tree in time order. Each loop round is a new part of the tree: Build round 1,
  Final check 1, Build round 2, Final check 2. The ticket view is the same tree, limited to
  one ticket.
- **Gain:** the plan view and the ticket view are one view at two zoom levels. Each step has a
  time and a cost. A third round needs no new design. It works in a narrow pane.
- **Cost:** the open tree is about 1800 px high. You do not see the whole pipeline at one time.
- **Cost:** tickets that build at the same time show as a list. The board is one click away.

## Option C: a matrix of tickets and steps

[Open](pipeline-view/C-ticket-matrix/index.html). Screenshots:
[plan, first screen](pipeline-view/C-ticket-matrix/plan-top.png),
[plan, all rows](pipeline-view/C-ticket-matrix/plan.png),
[ticket](pipeline-view/C-ticket-matrix/ticket.png).

![C plan](pipeline-view/C-ticket-matrix/plan-top.png)

- **Idea:** the columns are the 40 steps. The rows are the 142 tickets. The first rows are the
  agents of the whole run. The ticket view is one row, with one sub-row for each pass.
- **Gain:** you see all tickets and all steps together. A problem that repeats in one step
  shows as a red column.
- **Cost:** the step names are vertical text. The table is wide and 3300 px high. It does not
  show the order in time. It replaces the board.

## Why A

1. You asked for a picture of the stages with a loop. A shows that picture.
2. An agent that runs is visible with no click. In B you can need a scroll. In C you must find
   one cell in 40 columns.
3. A keeps the board and the held-out tiles that the app has today.

Change one thing before the build: add a small form of the map for a narrow pane. It shows the
stage headers and only the step that runs. Take the time and cost of each step from B for the
step detail.

## Errors in the mockups

- A and C show "401" of 600 steps as ended. The correct count is 398 ended, 2 running and 1
  not run.
- A shows "Decision review" as done on the ticket view, and "Collect decisions" as done on the
  plan view. The review has not started.
- B says that there is no overseer record for each ticket. The records exist.
- No mockup shows the content of the Log and Spec tabs, or the chat pane.

## What the choice changes on the map

- All options replace the five tabs of the plan drawer as the top navigation. The card
  `#ui-board-plan-drawer` names these tabs.
- The proposed cards `#ui-board-plan-stages` and `#ui-board-views-one-structure` fit all three
  options.

## What the app must record before it can show "running"

- The spec writer, outline writer, body writers and ticket reviewer record only their end.
- The full test run on the main line records only its end.
- The merge of the main tip, the waits, the scheduler and the collection of decisions record
  nothing of their own.

## What "validator" means here

The validator is the step after the final held-out run. It reads the red steps and decides what
they mean. Follow-up tickets come from its result.

- Today it is the sort of the red steps (`red-sorter`), one session for each error group.
- The next form is the judge. The note `heldout-judge.md` says that it is in the working tree
  and not committed. It also runs in a ticket's build, on a step that is red two times.

A second reading is possible: the Validate stage (`#val-stage`), which holds the held-out set
and the later measurement (G3). The mockups use the first reading.

## Step inventory

"Sign today" is what the app shows while the step runs. **None** means that it runs unseen.
The sources are `src/`, `web/`, the cards under `#build` and the validate cards, and the
records in `.werk/pipeline.jsonl` and `.werk/board.jsonl`.

### Plan

| Step | Who | Sign today |
| --- | --- | --- |
| Spec writer | agent | Plan card dot, "spec writer running", log |
| Outline writer (up to 2 rewrites) | agent | "ticket writer running" |
| Body writers (26 sessions in v0, at the same time) | agents | **None** of their own |
| Ticket reviewer and rewrite rounds | agent | **None** |
| Ticket checks, tickets go on the board | program | "checks running" |
| Planner decisions proposed as cards | program | **None** (dashed cards on the map) |
| G1 plan gate (the card exists, v0 did not stop) | person | **None** |

### Build and merge

| Step | Who | Sign today |
| --- | --- | --- |
| Scheduler: blockers, order, 3 builds at the same time | program | Board columns |
| Waits: machine, connection, run budget | program | Machine wait only |
| Step author writes the ticket's held-out steps | agent | **None** |
| Builder pass and commits | agent | Implement box |
| Overseer: ask and loop classifiers (1022 sessions) | agents | **None** |
| Merge of the main tip into the branch | program | **None** |
| Conflict resolver | agent | Resolve box |
| Checks: typecheck, lint, test, coverage, e2e | program | Check boxes |
| Grader | agent | Grader box |
| Code review | agent | Review box |
| Visual judge | agent | Visual box |
| Ticket's own held-out steps, rewrite of a red step | agent and program | Held-out box |
| Arbiter | agent | **None** (a decision line after it) |
| Failure cause, cost flag, build report | program | Cause line, report |
| Merge queue | program | Merging column |
| Full test run on main after each merge | program | **None** |
| Run monitor | program | "run monitor (n)" text |
| Monitor judge | agent | **None** |

### Final held-out run

| Step | Who | Sign today |
| --- | --- | --- |
| Rewrite of steps whose card changed | agent | **None** |
| Test writers, 3 groups at the same time | agents | "final check" only |
| Run of the held-out steps | program | Held-out tab dots |
| One new test for each red step | agent | **None** |
| Validator (sort today, judge next) | agent | **None** |

### Loop back to Build

| Source of a new ticket | Who | Sign today |
| --- | --- | --- |
| Small grader gaps on the last pass | program | A new ticket |
| Red main line: repair ticket | program | A new ticket |
| Run monitor: fix ticket or flaky-test ticket | program | A new ticket |
| Product fault in the final run: follow-up | program | A new ticket |
| Diagnosis of a parked follow-up | agent | **None** |
| A person files rework | person | A new ticket |

### End of the run

| Step | Who | Sign today |
| --- | --- | --- |
| Collection of the run decisions (455 in v0) | program | Decisions tab |
| Decision review (being built, places each decision before a card is proposed; today a card reviewer works after the proposal) | agent | **None** |
| Run digest | program | "digest" link |
| G2 gate | person | "G2 waits for you" |
| G3 measurement (not built) | person | **None** |

Order: Plan, then Build and merge, then the final held-out run. Follow-ups go back to Build,
and the final run runs again. When a final run files nothing new, the decision review, the
digest and G2 follow.

## Option A, second version

```bash
open .werk/research/pipeline-view/A2-stage-map/index.html
```

It uses the same 16:56 UTC snapshot as option A. Option A is not changed.

- A planner row opens a drawer on the right: start, end, duration, cost, tokens, turns, model,
  tickets, log and last message.
- The step rows are higher.
- The held-out steps show as one tile for each ticket, as on the Held-out tab. A test opens in a
  drawer at the bottom, from the list and from a dot.
- The counts are 398 ended and 2 running. The decision review shows as not started.

Ticket links of each writer:

| Writer | Source of the link |
| --- | --- |
| Body writers | The file writes and the scripts in the session log |
| Outline writer | Its last message (127 tickets). No outline file is kept. |
| Ticket reviewer | The ticket numbers in its findings |
| Spec writer | No link. It writes before any ticket exists. |

The record holds no start time for a planner session. The mockup takes the end minus the
duration. The app must record a start to show these writers as running.

## Option A, third version

Open it:

```bash
open /Users/eryk.napierala/conductor/workspaces/werk/iqaluit/.werk/research/pipeline-view/A3-stage-map/index.html
```

The drawer rules are the same in every section:

1. A click on a box of the map opens a bottom drawer.
2. A click on a row of a list opens a right drawer inside the bottom drawer.
3. A click on a ticket card opens the ticket drawer under a short board, as today.
4. Each drawer can be expanded. The content next to it becomes a teaser. A click on the teaser closes the drawer.
5. The Escape key closes the innermost drawer.

The data is one snapshot of run `v0`, taken on 29 December 2026 at 19:02 UTC.

Limits of the mockup:

- A log holds only its last lines.
- The records hold no start or end time for one held-out step, and no question of the overseer. The view says so.
- `data.js` is about 10 MB and holds local paths. Do not commit it without a decision.

To build it again, run these commands in `A3-stage-map/`:

1. `bun snapshot.mjs`
2. `python3 build.py`
3. `bun clicks.mjs`
4. `bun shots.mjs`

`bun snapshot.mjs` reads a frozen copy of the records in `/tmp/pipeline-view-data/snap-a3`. `bun verify.mjs` checks that the totals agree between the views.

The ticket drawer has three tabs: Ticket, Pipeline and Report. A merged ticket with a report opens on Report. A ticket with passes opens on Pipeline. A ticket with no pass opens on Ticket.
