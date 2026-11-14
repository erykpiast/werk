# Spec: Build — a builder loop for each ticket and a merge loop for each run

## Problem Statement

A person has a decided subtree and a set of tickets that slice it into small, end-to-end pieces of work. Today the tool can hold the map and talk to an agent about it, but nothing turns those tickets into merged, checked code. The person must start an agent on each ticket by hand, watch it, judge its diff, run the checks, merge it, and restart it when it stalls, crashes or meets a clash with another ticket. A run that should go on overnight stops at the first stuck agent, the first flaky check or the first git failure under load, and stands still until the person wakes up. When it does finish, the person cannot tell which choices the agents made that no card gave, what failed and why, or what it cost.

## Solution

The person names a target git repository for the project once. The person then starts a run on a planned subtree, from the command line or from the board. The run builds the subtree's tickets in the target repository with no person in the loop:

- Each ticket builds in its own worktree through fresh builder passes. A pass implements, merges the main line's tip in, runs the ticket's checks, and then a grader and one reviewer judge it. A red pass gives its failure to the next fresh pass. A retry cap that counts only the ticket's own faults ends a ticket that cannot go green.
- A merge loop schedules up to three non-overlapping tickets at once, and merges each green ticket onto the main line, one at a time, with a guarded move.
- A plain-code overseer ends stuck agents. A dead build process is restarted by the server. A broken machine makes the run wait and build again, not stop.
- Choices that no card gives become decisions on the board, bind the rest of the run, and become proposed decided cards when the run ends. A review agent reworks those proposals.
- A held-out set of user-path steps, which the builder never sees, runs in each ticket's own build and once at the end.
- The run ends by itself when nothing more can build or merge, and G2 opens on a digest: questions for the person, parked tickets, every agent decision, merged tickets with passes and cost, held-out evidence and the run's measures.

The board shows every ticket in one of five columns, a drawer with each ticket's brief, live log and decisions, and Resume or a confirmed Restart for a subtree with unfinished work.

## User Stories

1. As a person, I want to set the project's target repository once, so that every build happens in that repository and never in werk's own store.
2. As a person, I want werk to refuse a target that overlaps werk's store, that is a folder inside a repository, or that has no main line, so that a build never merges into the wrong place.
3. As a person, I want werk to print the current target, so that I can see where builds will merge.
4. As a person, I want a project with no target to refuse to start a build, so that no default location is guessed.
5. As an agent, I want one operation to run the own checks on every ticket in a folder and the set checks on the whole set, so that I can check tickets without a plan.
6. As an agent, I want each check failure to name the ticket, the check and the field, so that I can fix the place without reading the rest.
7. As an agent, I want pass, failed check and broken call to have three different exit codes, so that a broken call never reads as a pass.
8. As a person, I want a ticket that fails its own checks to stay off the board, so that the builder never gets a malformed ticket.
9. As a person, I want a blocked_by failure to block only the tickets it names, so that one bad ticket does not hold back the good ones.
10. As a person, I want a ticket folder for a subtree to go on the board as planned tickets, so that the run has tickets to build.
11. As a person, I want placing the same subtree's tickets again to rewrite open tickets' words without moving them, so that a second plan never duplicates or moves work.
12. As a person, I want ticket state kept in its own append-only board log beside the decision log, so that build churn never fills the decision record.
13. As a person, I want every ticket move outside the allowed moves refused at the write and set aside in the fold, so that a bug can never show a ticket as merged.
14. As a person, I want a change to a card that a ticket cites to block that open ticket, with a reason that names the card and the kind of change, so that a ticket never builds an old decision.
15. As a person, I want a card change during a run in progress to mark none of that run's tickets until the run ends, so that a run stays stable.
16. As a person, I want the watch to ignore changes from any source that is not the ticket's own project, and to record which decision log a block came from, so that a scratch run never files false blocks.
17. As a person, I want to start a run on a planned subtree, and to start it again to resume, so that one operation builds and continues the work.
18. As a person, I want a run to refuse to start while another run is in progress on the same subtree or an ancestor, and to name the blocking run, so that two runs never build overlapping tickets.
19. As a person, I want a restart from the command line to list each build it cancels and each ticket it archives, and to wait for a confirmation, so that an agent cannot restart by accident.
20. As a person, I want each builder pass to be a fresh agent in the ticket's worktree with the brief, the cited cards with their rejected options, the checks, the card obligation and the last failure, so that no pass carries a degraded context.
21. As a person, I want the loop to commit whatever the agent left, so that the branch is the only memory between passes.
22. As a person, I want each pass to merge the main line's tip into the branch before any check runs, so that a clash with other tickets shows inside the pass.
23. As a person, I want a merge conflict where both sides only added lines to be merged by keeping both sides' lines, so that an append-only list never forces a rebuild.
24. As a person, I want the loop's own run of the ticket's checks to be the verdict, so that an agent cannot claim green.
25. As a person, I want a red check to run once more on the same commit, and a green rerun to count as flaky and let the pass go on, so that a flaky check does not cost a pass.
26. As a person, I want a check that crashed, timed out or lacked its tool to be recorded as infrastructure and not rerun, so that a broken check is not blamed on the code.
27. As a person, I want red tests that are also red on the base commit, under the same load, to count as green against the baseline, so that an inherited red does not fail a ticket.
28. As a person, I want each check to run in its own process group with no project settings, and every process it started killed when it ends, so that checks do not leak processes or touch the real map.
29. As a person, I want each tree the run checks in to get its own range of ports, so that two trees never collide on a port.
30. As a person, I want the grader to score each acceptance criterion, each card in the ticket's closure for contradiction, and one scope line, with a gap for each fail, so that the next pass knows exactly what to fix.
31. As a person, I want the grader to read the ticket's What to build, so that a behaviour the ticket asks for in prose is never called out of scope.
32. As a person, I want a later grade to check only the earlier gaps and regressions, and the first grade of a later build to start from the ticket's last grade, so that passes converge toward green.
33. As a person, I want a verdict the grader left out to be asked for once more and then left out, so that a grader's own error never fails a pass.
34. As a person, I want one reviewer to read each candidate whose checks and grade passed, for design, maintainability, tests, security and dependencies, and performance, so that the main line stays easy to build on.
35. As a person, I want only CRITICAL or HIGH findings to block, and at most two reviews per build, so that a review loop always ends.
36. As a person, I want every judge to run with a fixed read-only tool list, so that a judge never changes the code it judges.
37. As a person, I want the builder's permission asks answered by the overseer, with no verdict meaning deny, so that no ask waits for a person.
38. As a person, I want a session that writes no event for the silence limit cancelled, a frozen tool call cancelled, and a looping session cancelled, so that a stuck agent never stops the run.
39. As a person, I want a session's wall-clock cap extended only while a classifier says it is not looping, up to three stretches, so that a long healthy job finishes and a stuck one ends.
40. As a person, I want every red pass classified by measured facts into one class with a fingerprint, so that the ticket pays only for its own faults.
41. As a person, I want the retry cap to count only code, judge and looping failures across every build of the ticket, and six free passes to end one build, so that causes outside the ticket never park it and a broken machine cannot keep a build alive.
42. As a person, I want a pass that repeats an earlier pass's tree and failure to be told so once, and the second repeat to stop the build, so that no budget is spent on copies of the same pass.
43. As a person, I want a ticket that costs more than three times the median green ticket flagged, and one that costs ten times stopped, so that a runaway ticket is visible and then bounded.
44. As a person, I want a run started with a budget to start no new build after the budget is spent, so that an unattended run cannot overspend.
45. As a person, I want the last counted pass that fails only on small grader gaps to merge and file a follow-up ticket that quotes the gaps, so that small details do not park finished work.
46. As a builder, I want the id and title of every decided card, and a rule to search the map before I decide a question, so that I do not decide again what another branch already decided.
47. As a builder, I want to record a decision with its question, options, chosen option, rule, reason, parent card, other cards it rests on and review condition, so that my choice is visible and binds the rest of the run.
48. As a builder, I want to close the card obligation by naming the cards I followed when my diff made no new choice, so that I never write a card to meet a quota.
49. As a person, I want builders to record only choices a person can judge from the words, not names, paths, ports or settings, so that the review after the run holds real choices.
50. As a person, I want an arbiter to answer each gap the grader marks for a decision, with the recommended option, and to rule on a finding the builder disputes twice, so that the run does not wait for me.
51. As a person, I want a gap the arbiter cannot rank to park only that ticket and appear first in the digest, so that only real questions reach me.
52. As a person, I want a green build to move its ticket to merging with its branch, and every other end of a build or a loop to move its tickets out of building, so that the building column holds only live work.
53. As a person, I want the merge loop to merge each green ticket in a temporary worktree, run its checks once, and move the main line only from the value it had when the merge started, so that a merge never overwrites a moved main line.
54. As a person, I want a red check at the merge to merge anyway and file one follow-up ticket with the red checks, so that every red check becomes a visible task.
55. As a person, I want a conflict at the merge to send the ticket back to its own branch and merge it next once green, and ten conflicts in a row to park it, so that a ticket on a busy file still merges.
56. As a person, I want up to three tickets to build at once only when their module names share none, so that a run is fast and parallel tickets rarely clash.
57. As a person, I want a stuck ticket to park only itself and the tickets that need it, so that independent work goes on.
58. As a person, I want archiving a building ticket to end its build within about a second, with nothing of that build merged and no other ticket moved, so that I can stop one build without stopping the run.
59. As a person, I want the server to restart a build whose process died, as a free pass from the ticket's last commit, so that a crash at night does not stop the run.
60. As a person, I want a later build of a ticket to continue from its earlier branch when that branch sits on the tip, so that a stop, a conflict or an archive loses no work.
61. As a person, I want a git command that fails under load tried again, and a build that ends on failures outside its code built again once the machine is healthy, so that a busy machine never ends a run.
62. As a person, I want every run and build to record which pipeline code ran it, so that measures compare across pipeline versions.
63. As a person, I want every step's start, end, cost and result in one append-only pipeline log, with transcripts and check output in untracked files beside it, so that measures and debugging read the same facts.
64. As a person, I want each ticket's held-out steps written by a step author from the brief while the builder builds, bound by a binder into tests, and run on the candidate after the checks and grade pass, so that part of the bar stays out of the builder's sight.
65. As a person, I want a red held-out step to reach the builder as the step text only, and a step red twice to leave the gate, so that an unfair test cannot hold a ticket.
66. As a person, I want a step whose binder failed, or that needs a capability an unmerged ticket owns, to be not run rather than red, so that a red step always points at the ticket's code.
67. As a person, I want a step whose source card changed to be rewritten before it runs, and a kept test that goes red to be bound once more from its step, so that stale tests do not read as breaks.
68. As a person, I want the run to end by itself when nothing more can build or merge, run the whole held-out set on the final tree, and open G2 on a digest, so that I review by reading, not restarting.
69. As a person, I want the digest to list the questions for me, parked tickets and what waits on them, every agent decision, merged tickets with passes and cost, tickets not built, tests that merged red, held-out evidence, and the measures under the pipeline stamp, so that one page holds what I must judge.
70. As a person, I want the digest's measures to count arbiter starts by cause, main-line reds by where they were seen, and tickets over the money line, so that each rule can be reviewed with data.
71. As a person, I want each run decision to become a proposed decided card under its parent, with its rejected options, depends_on links and review condition, so that I can accept it as it is.
72. As a person, I want a review agent to rework the run's proposed cards before G2 opens, and the digest to present them in thematic groups, so that I judge finished proposals.
73. As a person, I want the median builder passes per story of the latest tickets compared with the first tickets, so that a rise shows the loop got worse before any ticket parks.
74. As a person, I want the board to show blocked, ready, building, merging and done columns, each at least 200 pixels wide, scrolling sideways when narrow, so that I follow each ticket through the run.
75. As a person, I want a building ticket to pulse only while its session started and its process is alive, so that a dead builder never looks busy.
76. As a person, I want a ticket's drawer to show its brief, its cited cards, blockers, retries, files and checks, a live log while it builds, and a Decisions section, so that I see what it asks, how it builds and what it gave the map.
77. As a person, I want a done ticket with a red held-out step to show a badge linked to its follow-up ticket, so that a known break is visible where it started.
78. As a person, I want a subtree with unfinished work to offer Resume and a confirmed Restart instead of a second run, disabled while a run is in progress on it or an ancestor, so that a subtree has one set of unfinished tickets.
79. As a person, I want archive and restore on a ticket to pair one to one, so that every archive can be undone exactly.
80. As an agent, I want every new verb to take ids with or without a leading hash sign, exit 2 on a malformed call and 1 on a refused one, so that I learn one convention.

## Implementation Decisions

All new code lives in the target repository of this plan, the werk-v0 code base, which today holds the map, the chat, the command line and the server but no board, tickets, pipeline log or build loop. Every new module is single-purpose and small, and every new command-line verb registers itself from its own module (#how-modules, #how-verb-registry). Every verb follows the argument and exit-code convention (#agents-cli-args). All logic is code; prompt files hold only the text of each agent's task (#prin-logic, #prin-product).

### Target repository

- A target module records the project's target in the board log; the latest record wins. It validates a candidate path: no overlap with werk's store, the top folder of a git repository, and a main line named main or master (or HEAD naming one of them in an empty repository) (#build-target). A target verb sets and prints it, and refuses an unfit path with exit 1.
- Every git operation goes through one git runner that retries a failed start or a lock up to four times over about 12 seconds, serialises worktree changes inside one process, and reports a failing main-line read as a git failure, never as a missing branch (#build-git-transient).

### Board log, tickets and moves

- A board log is an append-only file beside the decision log, in the same line shape. Each ticket event type and each run event type is its own module that registers its fold rule and its write check, in the same way the map's event modules do; the fold passes over lines it does not know and sets aside lines that break a rule, naming them (#pipe-board-log, #map-log-refuse).
- Board events cover planned (and replan), moved, reordered, archived, restored, build started, build ended, pass recorded, merged, held-out result, decision recorded, obligation opened and closed, followed, over-budget, target set, run started, run ended, gate opened. A run start names the process that holds it (#pipe-board-log).
- A ticket moves only along the moves that #pipe-ticket-moves names. Every other move is refused at the write and set aside by the fold. A done ticket never moves. Archive is allowed from ready, blocked and building; a restore puts the ticket back where it was; an archive of an archived ticket, or a restore of one that is not, is refused and writes nothing.
- A replan of an open ticket replaces its words and blockers and keeps its column, reason and archive state; a replan of a building, merging or done ticket is refused (#pipe-board-replan).
- A ticket file follows the fixed structure: five header lines (title, cites, blocked_by, stories, touches), then What to build, Acceptance criteria and Checks (#plan-ticket, #plan-ticket-shape). A ticket's number is the leading digits of its file name. Its id on the board is the subtree id, a slash and the number.
- A ticket-check module runs the own checks on each ticket and the set checks (cards cited, stories delivered, blocked_by) on the set, and reports each failure with ticket, check and field. Pass, failed check and a call that could not run are three exit codes (#plan-ticket-checks, #plan-ticket-set-checks).
- A ticket-place operation puts a subtree's ticket folder on the board: tickets that fail their own checks stay off; a blocked_by failure blocks only the tickets it names. Placing again over the same subtree is a replan of open tickets (#plan-extend). It records the version of each cited card. The plan stage's writer agents are out of this plan (see build-place-tickets).
- A plan-answers helper turns a list of answers into ghost cards under a given root, with the agent as decider, and stops with an error when one cannot be proposed (#plan-answers, #map-ghost). The run's end reuses it for decision cards.
- A ticket-watch module compares each open ticket's recorded cited-card versions with the current map whenever the server opens the project and whenever the decision log grows; a counted change blocks the ticket with a reason naming the card and the kind of change; it is idempotent; it acts only on changes from the ticket's own project and records the decision log path, event count and card count it read (#plan-ticket-watch, #plan-ticket-watch-folder, #plan-ticket-watch-seen). While a run is in progress on the subtree, no ticket of it is marked; the first map write after the run ends compares again (#build-map-pinned).

### Pipeline log and measures

- A pipeline log is one append-only file per project beside the decision log, tracked by git. Every step writes a started and an ended event sharing a run id; an ended event carries wall time, cost with its token breakdown, result, and for a red step its gate and cause. Measures are pure folds of this log (#ms-store). Transcripts and full check output go to untracked files in fixed folders beside it, named by the ended event (#ms-store-detail).
- The start of each run and build records the commit of the running werk code, plus a hash of uncommitted pipeline changes with the patch kept beside the board under that hash (#pipe-stamp).
- Measures folded from the pipeline and board logs: fails by gate and cause (#ms-fail), passes per story for the loop's health against the first tickets (#build-ticket-passes, #ms-trend, #ms-trend-size), the money lines (#build-budget-money, #build-budget-money-hard), arbiter starts by cause (#build-arbiter-count), main-line reds by where they were seen with their denominator (#build-main-red).

### Agent runner and overseer

- Every pipeline agent starts through one runner with its role in its environment (#how-agent-role). A builder gets all of the project's settings and a scratch map of its own for scratch runs of the tool; a binder and a judge get none (#pipe-agent-board-env, #pipe-agent-scratch-write). Agents that can write to the map get the agent instructions (#agents-instructions).
- Roles: builder, grader, reviewer, arbiter, step-author, binder, overseer classifier, and run-review.
- Judges (grader, reviewer) start with a fixed read-only tool list: read, search, find files, and git diff, log and show. No ask reaches the overseer from a judge (#pipe-judge-read-only).
- The overseer is plain code inside the runner. It answers a builder's permission ask with a classifier call, where no verdict means deny (#build-overseer-asks); cancels a session silent for 60 seconds, 3 minutes for the binder (#build-overseer-silence); samples the process tree and stream of an in-flight tool call and cancels a frozen one, never on a failed probe (#build-overseer-inflight); asks a loop classifier every 5 minutes and extends the wall-clock cap only on not looping, up to three stretches (#build-overseer-loop). Every act is a line in the session log (#build-overseer).
- A builder session's running state is its start in the board log with no end, and its process alive. The server writes the end when a builder it watches exits. Each session writes its stream to its own session log (#pipe-builder-running).

### Builder loop

- The builder loop builds one ticket in one worktree. The worktree starts from the main line's tip, or from the ticket's earlier branch when that branch sits on top of the tip (#build-ticket). Each build opens its own card obligation in the decision log before any code is written (#build-card-obligation).
- Each pass: a fresh agent runs the project's implement skill with the ticket, its spec stories, the cited cards with rejected options and reasons, the checks, the obligation, every decided card's id and title, the run's decisions, the tree's port range and the last failure cut to about 4,000 characters (#build-stateless, #build-implement, #build-missing-decision, #build-tree-ports). The loop commits what the agent left, then merges the tip in (#build-tip-in), keeping both sides of an add-only conflict (#build-conflict-add-only).
- Then check, grade and review in order, each only when the earlier is green (#build-ticket, #pipe-rubric, #pipe-check-layers). Checks are make targets of the target; a ticket with no checks runs the production roles. A red check reruns once (flaky goes on); a check that could not run is infrastructure (#ms-fail-cause); a check still red compares against the base commit under the same load, sharing one base result per commit for ten minutes (#build-baseline). Each check runs in its own process group with no project settings and is reaped when it ends (#build-check-env, #build-check-reap), with the tree's port range in its environment.
- The grader scores delivery lines, contradiction lines over the dependency closure, and one scope line that reads What to build; later grades check earlier gaps and regressions; the first grade of a later build starts from the ticket's last grade; missing verdicts are asked once more (#pipe-grader, #build-judge-scope-text, #pipe-grader-converge, #build-findings-ledger, #build-judge-reask). The grader also checks the obligation's "no new decision" record against the diff and names unrecorded choices as advice (#build-card-obligation).
- One reviewer covers the five quality areas; only CRITICAL or HIGH blocks; at most two reviews per build (#pipe-review, #pipe-review-areas, #pipe-review-one-session, #pipe-review-severity, #pipe-review-limit).
- After a green review, the ticket's held-out steps run on the candidate (#val-heldout-own).
- Every red pass gets a failure record with one class, chosen by the first fitting fact in the order #build-failure-record gives, and a fingerprint. The cap counts code, judge and looping failures across all builds of the ticket; six free passes end one build (#build-retry-cap). A repeated fingerprint gets one warned pass, the second repeat stops the build (#build-no-progress). A last counted pass that fails only on small gaps merges and files a follow-up (#build-grade-defer). Money lines are checked after each pass (#build-budget-money, #build-budget-money-hard).
- An arbiter answers a gap marked for a decision and rules on a finding disputed twice; its answers are run decisions or rulings on the board (#build-arbiter, #build-dispute). A decision pass follows a spec-gap cause or findings in one area on two passes in a row (#build-missing-decision).
- The loop reads the board about once a second and ends at once when its ticket is archived: stops the agent, commits nothing, records no retry (#build-archive-ends).
- How a build ends moves its ticket: green to merging with its branch; red at cap or broken to ready with the reason as a single build, or to blocked as stuck inside a run; worktree removed, branch kept (#build-column-live, #build-stuck-park).
- Two verbs serve the builder: a decide call records one decision on the board with question, options, chosen option, rule, reason, refined card, depends_on targets with reasons and review condition; a followed call closes the obligation naming the cards followed (#build-agent-decisions, #build-decision-card, #build-decision-scope).
- A build runs through the build verb, which the merge loop also starts as a separate process group per ticket.

### Merge loop and run

- The run verb starts or resumes the merge loop on a planned subtree. Every start, resume, restart and place checks the run guard: a live run on the subtree or an ancestor refuses with the blocking run named (#build-run-guard). The restart verb prints what it ends until it gets a confirmation (#ui-build-resume).
- Scheduling: a ticket starts when every blocker is merged and no failed set check holds it; up to 3 at once; a ticket starts beside others only when their trimmed, lower-cased module names share none (#build-parallel). A run with a budget starts no new build past it (#build-run-budget). Tickets left in building or merging by an earlier stop build first.
- Merge queue, one at a time: merge the branch with the tip in a temporary worktree; run each check once; move the main line only from its value at the start, then fast-forward a checkout of the main line, stopping the loop if local changes block it (#build-merge). A red check merges and files one follow-up ticket (#build-merge-red). A conflict or a failed guarded move sends the ticket back to building; it merges first once green; ten conflicts in a row park it (#build-conflict). A failed follow-up step gate still stops the merge.
- A build that ends outside its code (free-pass ceiling, git failure under load) waits for a healthy machine and builds again; three such ends park the ticket; only a missing main line stops the run (#build-watchdog, and build-machine-healthy for the health test).
- A merge loop that stops for any reason moves every ticket it left in building or merging back to ready with the reason (#build-column-live).
- The run ends when every ticket is merged, parked or waiting on a parked ticket. Then: the held-out set runs on the final tree; every run decision becomes a proposed decided card (#build-agent-decisions, #build-decision-card); the run-review agent reworks the proposed cards and is ended by an accept that carries its session tag (#build-run-review); the run writes its digest and opens G2 (#build-run-digest, #val-heldout-g2).
- The server looks for dead builds when a build process it started exits and when it starts; it writes the end with died, records a free red pass, and starts a fresh pass from the branch as its own process group with the build's original cap (#build-died).

### Held-out set

- A step author per ticket, with no tools, writes Given/When/Then steps from the brief while the builder builds, about what the ticket builds and never about an absence, with a side-entry step for each new entry point (#val-heldout, #val-heldout-steps, #val-heldout-no-absence, #val-heldout-side-entry). Steps live in werk's store with the version of each source card; a changed source card sends the step back to the author before it runs (#val-heldout-fresh).
- A binder binds only unbound steps, in a temporary worktree, from a scratch project and a kept setup script that builds one git-initialised base per run; the run puts the base path in its environment, installs dependencies from the lockfile once, and keeps the worktree until every bound test ends (#val-heldout-binder, #val-heldout-bind-new, #val-heldout-binder-scratch, #val-heldout-binder-base, #val-heldout-binder-git, #val-heldout-base-env, #val-heldout-install, #val-heldout-worktree-life). A binder that changed a file outside its folder voids its report.
- Each step ends green, red or not run (#val-heldout-notrun, #val-heldout-unbuilt). A red step goes to the builder as step text only (#val-heldout-feedback); a step red on two passes leaves the gate; a kept test that goes red is bound once more before the step counts red (#val-heldout-rebind-red); a test green on the base too leaves the gate (#val-heldout-own).
- The target's own browser test run also finds tests in the binder's folder (#how-test-heldout-folder).

### Board view

- The board is a view at its own address, entered with the change that builds it (#how-stack-view-with-route), built from shadcn/ui components and colour roles (#how-stack-ui, #how-ui-colour-roles). Columns are blocked, ready, building, merging, done, each at least 200 pixels, sharing extra width, scrolling sideways when narrow (#ui-board-columns). A done ticket with a red held-out step shows a badge linked to its follow-up.
- The drawer shows the header with id, running dot, archive button and full title; a brief column; a sidebar with cited cards, blockers, retries, files and checks; a fixed-height live log for a building ticket; and a Decisions section (#ui-board-drawer).
- Resume and Restart appear for a subtree with unfinished work, on the map card's hero and on the board; disabled with the blocking run named while a run is in progress on it or an ancestor. Resume, Restart and Archive are writes that carry the server's token (#ui-build-resume, #proj-serve-trust).
- The board reads the board fold and redraws on a bare signal when the board log grows, like the map (#map-views-read).

## Testing Decisions

A good test drives werk from the outside and asserts what a person or an agent sees: exit codes and printed output of the command line, board columns, events in the board and pipeline logs, commits and refs in the target repository, and what the page shows. It never asserts the order of internal calls.

Two seams, both already used by the project (#how-tests):

1. **The command line, with the scripted fake agent.** This is the main seam (see #how-pipeline-seam). Each test makes a fresh project and a fresh target git repository with a main branch and a small Makefile whose check targets pass, fail, fail once or hang as the test needs. The fake agent replays an ordered script per role (builder, grader, reviewer, arbiter, step-author, binder, classifier, run-review) and records every launch with its environment, so a test checks roles, tool lists and settings (#how-test-fake, #how-agent-role). Tests run the target, ticket check, place, build, run, restart, decide and followed verbs and the serve verb (for dead-build restarts and the ticket watch). The overseer's time limits and the money and health thresholds come from settings with the project's prefix (#how-env-prefix), so a test sets them short and never raises its own time limit (#how-test-limit-fixed). Tests never reach a real agent or the person's own data (#how-test-no-external, #how-test-env, #how-test-store).
2. **The browser, through Playwright against a real werk server.** For the board columns, the drawer, the badge and the Resume and Restart controls, with a fixture project whose board log holds tickets in every column (#how-test-browser). Tests pass on structure and keep screenshots of the empty, running and failed states (#how-ui-states, #how-ui-text-fits, #how-ui-controls-whole).

Pure modules (board fold and move rules, ticket parser and checks, failure classifier, fingerprint, retry-cap counter, scheduler overlap rule, add-only merge, measures folds, digest writer, decision-to-card mapping, port ranges) get unit tests and the per-file coverage gate (#pipe-test-scope, #how-test-coverage, #how-test-own-coverage). I/O modules (git runner, agent runner and overseer, check runner, builder loop, merge loop, server restart of dead builds, binder runner) get named behaviour tests at the command-line seam.

Prior art: the project harness that makes a fresh project with a git repository, the fake agent and its launch record, the verb tests that run the command line, the map's event-module tests, and the browser fixture server.

## Out of Scope

- The plan stage's spec writer and ticket writer agents, plan shape checks and plan copies. Tickets reach the board through the place operation (see build-place-tickets).
- The plan card above the board columns, its drawer and the Build button on the map; only Resume and Restart are built (see build-board-run-line).
- Approving G2 or any gate; this plan opens G2 only.
- The visual judge and its screenshots.
- The full ticket view, status line and pass tabs; the drawer covers what a person needs here.
- Measure tab panels; measures are folds that the digest and the command line print.
- Release, distribution and hosted CI changes.

## Further Notes

- The target of this plan is the werk-v0 code base itself, so the run builds werk's own build pipeline in a repository that is also a target. #build-target holds: the store and the target are separate.
- The v0 header has no view tabs; the board's entry point is a decision of this plan (build-board-entry).
- Which store files are tracked (build-board-local) and when the machine counts as healthy for the watchdog (build-machine-healthy) are decisions of this plan.
- Every time constant named by a card (60 seconds silence, 5 minutes loop check, 900 seconds cap clamp, ten-minute base result, one hour for the env class, port blocks of 100) keeps the card's value as its default.
