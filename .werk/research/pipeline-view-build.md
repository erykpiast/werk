# The pipeline view is in the product

Restart `werk serve`. The server on port 4000 did not load the new server code.

1. Press Ctrl+C in the terminal of the server when no chat turn runs.
2. Start it again with `node src/cli.ts serve`.
3. Open the Board view. The page shows the map of the run.

Before the restart, the Board view shows the plan card and the columns, without the map. I did not restart the server. I updated the file time of `src/board-routes.ts` to start a reload, and it did not reload. I do not know why.

The run loop started at 22:10 and runs the old code. It does not write the new start records until it starts again.

In the views:

1. Click a box to open its drawer at the bottom.
2. Click a row in a drawer to open its details on the right.
3. Click ⤢ to make a drawer large. Click the teaser or press Escape to close it.

![The map of the run](pipeline-view-build/map.png)

## What the views hold

| Place | What you see |
| --- | --- |
| Map | Each of the 30 pipeline steps as one box, with its state and count. |
| Plan | Each planner session with start, end, time, cost, model, log and tickets. |
| Build + Merge | Tickets, Merge queue, Full test run, Overseer and Run monitor. |
| Tickets | The board. A ticket opens under it with the tabs Ticket, Pipeline and Report. |
| Final held-out run | The passes, the list, the matrix by ticket, and one drawer for each step. |
| Validator, Follow-up loop, Decision review, Gates | One drawer for each step, with its rows and sessions. |

One fold of the logs (`src/run-view.ts`) gives all costs and counts. Thus two views cannot disagree.

## Held-out passes

The "Run the steps" drawer now shows progress and regress between passes.

1. A table shows each pass: start, time, passed, red, not run, and a red bar.
2. The table counts fixed, new red and still red steps against the passes before.
3. The filters "New red" and "Fixed" list those steps.
4. The matrix puts a ring on a new red step and on a fixed step.
5. The drawer of a step shows its result in each pass.

The view marks a step whose text was rewritten. In pass 3 of `v0`, all 6 fixed steps had a new text. That is not progress of the product.

Rules for a pass:

- A "-judged" folder is a part of its pass. Its results replace the first results.
- A folder where no step ran is not a pass.
- "Fixed" compares with the last pass that gave the step a result.

Limits:

- The matrix shows the newest pass. Older results are in the drawer of each step.
- The view marks a new text. It does not mark a test that an agent bound again.
- While a pass runs, the red counts come from that pass only.

![The passes and the matrix](pipeline-view-build/heldout.png)

![One step in each pass](pipeline-view-build/heldout-item.png)

## Weak points of the mockup

1. A parked ticket has the mark ‖, an amber border and a "parked" badge. A waiting ticket is grey.
2. The word is "pass" everywhere. The word "row" is gone.
3. A bottom drawer opens large when the window is lower than 1100 px.
4. Costs and session counts come from one fold.
5. The drawer behaviour is in one component (`web/drawer.js`).

## Differences from the mockup

| Difference | Reason |
| --- | --- |
| The map uses two rows beside the chat pane. | The chat pane takes 400 px. |
| Some fields say "not recorded", "no session" or "no agent". | Old records do not hold the value. |
| The held-out list opens on "All" when nothing is red or running. | An empty list says nothing. |
| The overseer drawer shows the reply, not the question. | No record holds the question. |

## Records that I added

| Record | Use |
| --- | --- |
| `step.started` for planner, held-out and build sessions | The view shows a session that runs, with its start time. |
| `run.full-suite.started` on the board | The view shows a full test run that runs. |
| `startedAt` and `endedAt` of each held-out step | The drawer of a step shows its times. |

## Cards that the design contradicts

I did not edit the map.

| Card | What conflicts |
| --- | --- |
| `#ui-board` | The board is now the drawer of the Tickets step. |
| `#ui-board-plan-drawer` | The five tabs are gone. |
| `#ui-board-ticket-view` | Three tabs replace the rail beside the pipeline. |
| `#ui-board-report` | The report is now a tab. The card rejected that option. |
| `#ui-board-live-log` | The rail and its hide control are gone. |
| `#ui-board-plan-approve` | The G2 control is in the G2 drawer. |
| `#ui-board-plan-heldout` | The tab is now a step drawer, with passes. |
| `#ui-board-plan-digest` | The digest is in the Run digest and G2 drawers. |
| `#ui-board-address` | `/board` shows the map. The address also holds the open drawers. |
| `#ui-board-status` | The status line uses the word "pass" for a count. |

The proposed cards `#ui-board-plan-stages` and `#ui-board-views-one-structure` agree with the design. The held-out passes have no card.

## Changes of another session

Another session changed `src/` and `web/ticket-view.js` during this work. I merged its changes. There were no conflicts. A question that a later verdict replaced now shows "replaced".

## Check results

All checks ran on the merged state, in a copy of the repository.

| Check | Result |
| --- | --- |
| `make typecheck` | Pass. |
| `make lint` | Pass. |
| Unit tests that reach changed code (94 files) | 1667 pass, 0 fail. |
| All browser tests | 78 pass, 0 fail. |

Three tests failed once when the machine had a high load, and passed again later:

- A test in `src/run.test.ts` about a parked follow-up.
- A chat browser test about a refused message. It also failed once without my changes.
- A map browser test about the `#` search.

## Screenshots

The data is a copy of the run records. A pass that runs now thus shows as stopped.

![Planner](pipeline-view-build/plan.png)

![Body writers: a list and one session](pipeline-view-build/body-item.png)

![A ticket: the Pipeline tab](pipeline-view-build/ticket-pipe.png)

![A ticket: one session log](pipeline-view-build/sess.png)

![Full test run](pipeline-view-build/full.png)

![Overseer](pipeline-view-build/overseer.png)

![Judge](pipeline-view-build/judge.png)

![G2](pipeline-view-build/g2.png)
