# Spec: the ticket board (#ui-board)

## Problem Statement

A person who builds software with werk starts a build from the map and then watches it on the board. Today the board shows five columns, small ticket cards, a drawer per ticket, and one line per subtree with Resume and Restart. Several things the person needs are missing:

- A map card has no Build button. To plan a subtree and then run it, the person must use the command line twice, or ask the chat agent, whose background commands have a two-hour limit and die in the middle of a long build.
- A plan leaves no trace on the board. While the spec writer and the ticket writer run, the board shows nothing. When a plan fails, its cause shows only in a terminal. When every ticket is merged, the final held-out run on the merged tree still works, but nothing says so, and the run looks finished.
- A ticket card has no fixed size. A long title is cut to one line, the counts and the controls have no place, and the live dot takes a slot of its own.
- A person who wants to know why a ticket failed or why it waits opens a log or asks the chat. The ticket shows a state but not its cause.
- A person cannot see the passes of a build. The drawer shows a retry count, but not which check, grader line or review finding decided each pass, and not how long each step took.
- A failed pass does not always name the gate that failed it, so the cause of a failure cannot be shown in one sentence.

## Solution

The person presses Build on a decided map card. One detached process plans the subtree and then runs its tickets, with no pause between, and it outlives a server restart. While a subtree has unfinished work, Build is replaced by Resume and a confirmed Restart, on the map card and on the plan card alike, and no press starts a second run.

Each subtree gets one lasting plan card in a row above the columns. The card is coloured by its state: creating, building, final check, done or stopped. It shows the running step or the ticket count, and it holds the stop. A click opens the plan's drawer with both writers' logs, the live log of the final held-out run, the spec, the tickets and how the plan ended. While a plan runs, the subtree's root card on the map carries a planning marker that links to the plan card.

Each ticket card has two rows: the live dot, the ticket id and a row of small icons on top, and the title on up to two lines below.

Each ticket has a full view at its own address. A left rail holds the brief, a small graph of its blockers and the tickets it blocks, the cited cards, the files and the checks. The wide pane holds a status line that says in one sentence what the ticket does now and why it waits or failed, and below it one flat row of tabs, one per pass of every build. A tab draws the pass's steps as boxes, and a click on a box shows the lint issues, failed tests, grader scores or review findings that decided it.

Every failed pass records the gate that failed it and its cause, so the status line and the pass boxes can name both.

## User Stories

1. As a person on the map, I want a Build button on a decided card, so that one press plans the subtree and runs its tickets.
2. As a person on the map, I want the Build button grey with the names of the blocking cards when the plan's first tier holds an open or proto card, so that I know which card to decide first.
3. As a person who starts a long build in the evening, I want the plan and the run to happen in one process with no review between them, so that the build runs overnight without me.
4. As a person, I want the build process to survive a restart of the werk server, so that a code reload or a crash of the server does not kill a build that takes hours.
5. As a person, I want the Build press to fail with a plain message when a run is in progress on the subtree or an ancestor, so that I never start a second run.
6. As a person, I want Build replaced by Resume and Restart… while a subtree has unfinished tickets, so that I continue or end the work that exists instead of creating a second set.
7. As a person, I want Resume to be the larger default action, so that the press that loses no work is the easy one.
8. As a person, I want Restart… to show what it ends and keeps before it acts, so that a press by habit does not cancel running builds.
9. As a person, I want disabled start actions to stay visible, name the blocking run and link to its plan card, so that I can tell a blocked button from a broken one.
10. As a person, I want the map card and the plan card to show the same state and the same actions, so that the two places never disagree.
11. As a person watching the board, I want one plan card per subtree in a row above the columns, so that I see each plan and each run at a glance.
12. As a person, I want a second plan of the same subtree to use the same plan card, so that a ticket keeps its link to the plan that made it.
13. As a person, I want the plan card to name its subtree and link to it on the map, so that I can read the cards the plan built from.
14. As a person, I want the plan card to be at most four lines high, so that the row of plan cards does not push the columns off the screen.
15. As a person, I want the plan card to say "creating" and pulse with the current step while the plan's agents run, so that I see the plan working before any ticket exists.
16. As a person, I want the plan card to say "building" with its ticket count while a ticket is not done, so that I see how far the run is.
17. As a person, I want the plan card to say "final check" while every ticket is done or archived and the final held-out run still works, so that a run is not shown as done before its last check ends.
18. As a person, I want the plan card to say "done" only when the run has ended, so that done means nothing more will happen.
19. As a person, I want the plan card to say "stopped" with the reason when the plan stops on an open card, an agent error or an invalid spec, or when its process is gone with no end, so that a failed plan leaves a visible cause on the board.
20. As a person, I want a stop control on the plan card that ends the whole plan and run process, so that I can end a build from the board.
21. As a person, I want a click on the plan card to open its drawer with both writers' logs, so that I can see what the spec writer and the ticket writer did.
22. As a person, I want the plan drawer to show the live log of the final held-out run while it works, so that I can watch the last check.
23. As a person, I want the plan drawer to show the spec, its tickets and how the plan ended, so that I can judge the plan without a terminal.
24. As a person, I want each ticket to link to its plan card, so that I can go from a ticket to the plan that made it.
25. As a person on the map, I want the subtree's root card to carry a planning marker while its plan runs, linked to the plan card, so that the map tells me a plan works on this subtree.
26. As a person scanning a column, I want every ticket card to keep one small size, so that a column holds many tickets and stays easy to scan.
27. As a person, I want a ticket title on up to two lines with an ellipsis after that and the full title on hover, so that a long title does not make its card tall.
28. As a person, I want the live dot right before the ticket id, so that a running build shows without taking space from the title.
29. As a person, I want the retry count, the blocked count, the held-out marks, the plan link and the build button as icons on the first row, so that every small fact of a ticket has one fixed place.
30. As a person, I want to open a ticket's full view at its own address, so that a reload, Back, or a shared link opens the same ticket.
31. As a person in a ticket's full view, I want the brief and its criteria in a left rail that is always visible, so that I read what the ticket asks while I look at its build.
32. As a person, I want a small graph of the tickets that block this one and the tickets it blocks, each with its state, so that I see which blocker still builds and which only waits.
33. As a person, I want an empty slot where a ticket has no blocker, so that I know the graph is not missing.
34. As a person, I want the cited cards, the touched modules and the checks in the rail, with a click on a cited card opening it on the map, so that I can read the decisions behind the ticket.
35. As a person, I want a status line at the top of the wide pane, coloured by state, so that I see at once whether the ticket builds, failed, waits or is done.
36. As a person, I want the status line of a building ticket to name the running stage of the live pass, so that I know what the builder does now.
37. As a person, I want the status line of a blocked ticket to name its blockers with their states, so that I know what it waits for.
38. As a person, I want the status line of a failed ticket to name the pass by its label, the gate that failed it, and the card or check it failed on, so that I can act without opening a log.
39. As a person, I want a second line with the detail and how long the ticket has been in its state, so that I see how long it waits or has failed.
40. As a person, I want the status line of a done ticket to name the merge, so that I know which commit carries it.
41. As a person, I want every pass of every build as one tab in one flat row, oldest first, so that any pass is one click away.
42. As a person, I want each tab labelled with its build number and pass number only, such as 1 - 2, so that the row stays short and needs no words.
43. As a person, I want each tab coloured blue, red, green or grey for running, failed, passed or not started, so that the row reads as a history at a glance.
44. As a person, I want a small gap between the tabs of different builds, so that I see where the merge loop sent the ticket back.
45. As a person, I want the running pass selected first, otherwise the last one, and a live refresh to keep my selection, so that the view follows the build without jumping away from what I read.
46. As a person, I want the selected pass drawn as boxes in columns, joined by lines, each with its name, state and wall time, so that I see the order and the cost of each step.
47. As a person, I want a step that never started drawn dashed, so that I see where the pass stopped.
48. As a person, I want the columns of boxes to come from the steps the log records, so that a new pipeline layout draws without a change to the view.
49. As a person, I want a click on a box to show its details below: a check's issues or failed tests, the grader's score and comment for each card, a reviewer's findings, and for a red box its gate and cause, so that I learn why a pass failed in one click.
50. As a person, I want a building ticket's live log above the tabs, so that I watch the running pass in the same view.
51. As a person reading measures, I want every failed pass to record the gate that failed it and its cause, so that a fix goes to the right stage.
52. As a person, I want a pass that an archive stopped to count no retry and not to be the last failure, so that an archive does not look like a failure of the ticket.
53. As a person reading measures, I want the first-pass success rate, the cap-hit rate, the passes per build as median, 90th percentile and maximum, and the fails by cause and by gate, so that I see where the loop spends its passes.
54. As an agent on the command line, I want a plan followed by a run in one call, so that I start the same process the Build button starts.
55. As an agent on the command line, I want the same run guard on that call, so that I cannot start a second run that the button would refuse.
56. As a person, I want every new screen to have a designed empty, loading, running and failed look in light and dark, so that each state reads clearly.
57. As a person, I want every control to stay whole at each pane's minimum width, and every text to wrap or truncate inside its box, so that the board stays usable on a small screen.

## Implementation Decisions

### The Build press (#ui-build-button, #build-run-guard, #plan-scope)

- A decided map card that is a real card (not a ghost) and whose subtree has no unfinished work shows Build in its hero. A subtree with unfinished work shows Resume and Restart… instead, from the existing subtree-run controls (#ui-build-resume, #build-run-restart).
- Build is enabled only when the first tier of the plan scope holds no open and no proto card. The check is the same pure function that the plan runs before any agent starts, so the button and the plan always agree (#plan-scope). A disabled Build names each blocking card as a link to it.
- The press is a write with the server's token. A new write route checks the run guard and the target exactly as the Resume and Restart routes do, and refuses with the same messages.
- The route starts one detached command-line process through the existing run spawner, with a new start kind. The process plans the subtree and, when the plan ends ok, starts the merge loop over its tickets in the same process. It has no time limit, and it is not a child that the server waits for, so it outlives a server restart.
- The command line gains the same operation: a flag on the plan verb that runs the merge loop after a plan that ends ok. Its form belongs on the plan command card (#agents-cli-plan); the button and an agent start the same process.
- A plan that ends failed or stopped does not start the merge loop.

### The plan record (#ui-board-plan, #pipe-board-log, #ms-store)

- The board log gains plan events: a plan start (subtree, plan id, process id, stamp), a plan step (the current step: spec writer, ticket writer, placing the tickets), and a plan end (ok, failed or stopped, with the reason). Each event is defined in the change that writes it, with its fold rule (#pipe-board-log).
- The `werk plan` operation writes these events whether a person or the button starts it, so a command-line plan also shows a plan card.
- The run started by the same process names its plan id. Every placed ticket keeps the plan id that placed it, so a ticket links to its plan card.
- A pure fold gives the plan card state of each subtree from the board log: creating while the plan runs and its process is alive; building while a ticket of the subtree is not done or archived; final check while every ticket is done or archived and the run has not ended; done when the run ended finished; stopped with the reason when the plan or run ended any other way, or when the process that holds it is gone with no end (the same process-alive check as #pipe-builder-running).
- A second plan over the same subtree updates the same card (#plan-extend): the card always shows the latest plan and run of its subtree.
- The board read returns one plan card per subtree, in the order the subtrees were first planned. It replaces the current one-line-per-subtree row, and the Resume, Restart… and digest controls move onto the plan card.
- A stop on the plan card is a write with the token. It ends the process group of the plan or run process, and the process records a stopped end with the reason "stopped by a person". A process that dies before it writes the end shows stopped through the process-alive check.
- The plan drawer reads the session logs of the plan's writer sessions and of the final held-out run from the pipeline log steps that share the plan or run id, the spec and the ticket list from the subtree's plan folder copy (#ms-store-plancopy), and the plan end.
- The map card of a subtree whose plan is creating carries a planning marker that links to the board with that plan card selected.

### The ticket card (#ui-board-ticket, #ui-board-control, #ui-board-columns)

- Two rows at one fixed size. Row one: the live dot (only while a session runs, #pipe-builder-running), the ticket id, then on the right the retry count (counted failed passes, #build-retry-cap), the blocked count (unfinished blockers), the held-out marks, the plan link and the trigger button.
- Row two: the title clamped to two lines with an ellipsis, the full title in the hover text.
- The blocked reason and the archived note leave the card body. The reason shows in the status line and the hover; an archived ticket shows a small icon in row one.
- The trigger button shows only on a ready ticket inside an active run. Its behaviour is the existing trigger (#ui-board-control) and is not planned again.

### The ticket full view (#ui-board-ticket-view, #ui-routes, #how-stack-view-with-route, #how-stack-in-page-nav)

- A ticket has its own view address under the board address, with the ticket id URL-encoded. The address enters the client in the same change that builds the view. A move between the board and a ticket view happens inside the page, so the chat pane stays open. An address that names no ticket opens a page that says so.
- The drawer keeps its place under the board (#ui-board-drawer), and its header gains a link that opens the full view.
- A header with the ticket id, the full title, a state chip with the time in that state, and the controls (archive, close back to the board).
- A left rail with the brief and its criteria, the blocker graph, the cited cards, the touched modules and the checks. The blocker graph draws the blockers on the left, the ticket in the middle and the tickets it blocks on the right. Each node is a chip with the ticket's state and links to that ticket's view. An empty side draws an empty slot with the word "none".
- A wide pane with the status line on top, the live log while the ticket builds, then the pass tabs.
- The ticket read grows to carry the passes, the blocker states, the tickets it blocks, the state time and the status line facts. The read stays a pure function of the folded board, the folded pipeline log, the folded map and the ticket text, beside the existing ticket detail.

### The status line (#ui-board-status, #ms-fail)

- A pure function turns the ticket read into two lines and a colour role: blue building, red failed, amber blocked, green done, and the neutral role for ready and merging.
- Building: the running stage of the live pass, named by the pass label. Blocked: each blocker with its state, or the blocked reason when no blocker gives it. Failed: the label of the last failed pass, its gate and the card or check it failed on. Done: the merge commit.
- The second line gives the detail and the time in the state. The time comes from the time of the board event that moved the ticket into its column (#ms-col-time).
- A pass is named only by its label, such as 1 - 2, never by the words build or pass.
- A ticket counts as failed for the status line when its latest build ended capped, broken or stuck. It stays in its column; failed is a state of the line, not a column.

### The pass tabs (#ui-board-pipeline, #ms-store, #ms-fail)

- A pure fold groups the pipeline log steps of a ticket by build (the build id, numbered in the order the builds started) and by pass number. One tab per pass, oldest first, in one row with no second level, and a small gap between builds.
- Every step that a builder pass starts names its pass number in its started event: the builder session, each check, the grader, the reviewer, the visual judge and the held-out steps. Steps that started before this change fall back to the pass number in a check's step id, and otherwise go into the pass whose time window holds them.
- A tab's colour comes from the pass record on the board log: green, red, blue while it runs, grey for a pass that has not started.
- The selected tab draws its steps as boxes in columns. The columns come from the order of the recorded steps: steps that overlap in time share a column, and later steps go right. A step that the pass never reached draws dashed, from the list of steps that an earlier pass of the same build recorded.
- A box shows its name, its state and its wall time. A click opens the details below: the output of a check from its detail file, the grade lines with score and comment, the review findings with severity, and for a red box its gate and cause.
- The running pass is selected first, otherwise the last pass. The selection is kept by the pass label across a live refresh.

### Gate and cause of a failed pass (#ms-fail, #ms-fail-cause, #build-failure-record)

- Every red pass record on the board log names its gate: a check by name, the grader with the card id of the failed line, a review area with the finding's severity, the merge loop for a conflict, or the kind of a gate that judged nothing (silent, looping, broken step). Its cause is the failure class, which already reuses the flaky and check-infrastructure causes.
- A pass that an archive stopped is marked on its record, counts no retry and is not the last failure.
- The derived numbers are a pure fold of the pipeline log and the board log, added to the measures output (#agents-cli-measure): first-pass success rate, cap-hit rate, passes per build as median, 90th percentile and maximum, and fails by cause and by gate. The thresholds of #ms-fail are printed beside the numbers with their minimum samples; a number below its sample shows as not enough data.

### Columns and live refresh (#ui-board, #ui-board-columns)

- The columns, their 200-pixel minimum and the sideways scroll stay as they are. The board, the plan cards and the ticket view redraw on the live-channel signal, and the poll keeps a dead builder's dot from pulsing.

## Testing Decisions

A good test checks behaviour from the outside: what the page shows and what the command line prints and writes to the logs. A test does not assert component internals, class names or the shape of private functions.

- **The browser seam** (#how-test-browser) carries the user-visible behaviour. The board tests already drive a real werk server over a fixture board log and append events to it. They extend to: the plan card in each of its five states (fixture plan, run and held-out events plus a dead process id for the gone case), the plan drawer, the planning marker on the map, the Build button enabled and disabled with blocking card names, Build replaced by Resume and Restart…, the two-row ticket card with a long title clamped to two lines, the ticket view address with reload and Back, the blocker graph with an empty side, the status line for building, blocked, failed and done, the pass tabs with two builds and a gap, the dashed box, and the details of a red box. Each test passes on structure and keeps light and dark screenshots as evidence, and runs the shared UI principles checks for text fit and whole controls at the minimum pane width. A fixture pipeline log is added beside the fixture board log.
- **The command-line seam** (#how-pipeline-seam, #how-test-fake) covers the plan-then-run process: a plan with the fake agent that ends ok and then runs the merge loop, a plan that stops and does not run, the plan events in the board log, the run guard refusal on the subtree and on an ancestor, and a stop that leaves a stopped end. The existing plan and run verb tests are the prior art.
- **Pure folds** get unit tests under the per-file coverage gate (#how-test-coverage): the plan card state fold, the pass grouping fold, the status line text, the box layout from recorded steps, the gate of a red pass, and the derived fail numbers. The existing tests of the board view, the subtree state and the ticket detail are the prior art.
- **Components** are tested in-process with the shared DOM (#how-test-globals) only where a browser test would be slow to set up, such as the selection kept across a refresh. The existing board, drawer and subtree-run component tests are the prior art.
- The routes for Build and Stop are tested at the route level with a swapped run spawner, as the Resume and Restart route tests do, so no real process starts.

## Out of Scope

- Reordering, archiving and triggering tickets, and the drag into building (#ui-board-control): they are built and are used as they are.
- The drawer's existing content (#ui-board-drawer): only a link to the full view is added.
- The merge loop, the builder loop, the plan writers and the ticket checks themselves (#build-merge, #build-parallel, #plan-ticket-checks, #plan-extend, #plan-archive).
- The restart semantics (#build-run-restart): the restart operation exists; only its controls move onto the plan card.
- Measure tab panels that draw the fail numbers (#ui-measure-fails): this spec adds the numbers to the command-line measures only.
- A plan over a parent or a child of an earlier plan's subtree: #plan-extend leaves that case unsettled.

## Further Notes

- The images that #ui-board-ticket-view, #ui-board-status and #ui-board-pipeline show are layout references for the full view. The structure tests decide pass or fail; the screenshots are evidence.
- #ui-build-resume names the plan card as the second place that shows the start actions. Until this spec, the board line above the columns held them. The plan card replaces that line.
- The board read and the ticket read stay reads with no token. Build, Stop, Resume and Restart are writes with the token (#proj-serve-trust).
