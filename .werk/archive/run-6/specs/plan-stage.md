# Spec: the plan stage — one decided subtree becomes one spec and a set of tickets

## Problem Statement

A person has decided a subtree of the map and wants it built. The build loop, the merge loop, the
board, the ticket checks and the place operation exist, but nothing writes the tickets. Today a
person (or an agent in a chat) must write a spec and a folder of ticket files by hand, run the ticket
checks, and place the folder on the board. That work is slow, and it is easy to get wrong in ways no
check sees at once:

- A decision two links away from the subtree reaches the writer only as a title, and the writer
  invents its content.
- A question that no card answers gets an answer inside the spec text, where no person sees it and
  nobody can reopen it.
- A second plan over the same subtree puts a second ticket set on the board beside the first, or
  rewrites a ticket that is already building.
- A plan built in long layers lets one stuck ticket hold up most of the run.
- A plan written from the cards alone counts a part as covered because a done ticket cites it, even
  when the code in the target repository does not have it.

## Solution

One command, `werk plan <subtree-id>`, turns a decided subtree into one spec and one ticket set, with
no person in the loop (#plan-stage, #agents-cli-plan).

1. The program walks the plan scope: the subtree, every decided card it depends on and the subtrees
   of those cards, never upwards, and stopping at built cards and at open, proto, stale or postponed
   cards (#plan-scope, #plan-scope-built). An open or proto card in the first tier stops the plan
   before any agent runs.
2. A spec writer agent reads every scope card in full and the target repository's code, and writes
   one spec: the problem, the solution, numbered user stories, implementation and testing decisions
   (#plan-reads-target).
3. A ticket writer agent splits the spec into tickets in the fixed ticket structure
   (#plan-ticket-shape), also reading the target code.
4. Each writer returns the answers it gave that no card gives. The program proposes each one as a
   ghost card under the subtree root, for a person to accept or discard (#plan-answers).
5. The program measures the ticket set's shape and runs the ticket checks. A bad shape or a failed
   check sends the set back to a fresh ticket writer, at most twice (#plan-shape).
6. The program places the tickets on the board through the place operation (#build-place-tickets).
   A failed set check is reported, blocks only the tickets it names, and makes the command exit 1.

A second plan over the same subtree extends the one spec and the open tickets in place, archives the
open tickets the new spec no longer needs, and never changes a ticket that is building, merging or
done (#plan-extend, #plan-archive).

## User Stories

1. As a person, I want to run one command on a decided subtree and get a spec and tickets on the board, so that I do not write tickets by hand.
2. As a person, I want the plan to refuse to start when a first-tier card is open or proto, and to name each such card, so that no agent plans on an unsettled decision.
3. As a person, I want an open, proto, stale or postponed card below the first tier to stay out of the plan without stopping it, so that unrelated open work elsewhere does not block my build.
4. As a person, I want to postpone a card to keep its feature out of a plan, so that I control the scope through the map.
5. As a spec writer agent, I want every card in the plan scope in full, with the first tier before the second tier, so that I never invent the content of a decision I only saw as a title.
6. As a spec writer agent, I want a built card in full but nothing below it, so that I see the interface I build on and the prompt does not hold the whole map.
7. As a spec writer agent, I want the id and title of every other card as a reference index, so that I can see where a question may already be settled.
8. As a spec writer agent, I want the path of the project's target repository, so that I describe the current state of the code and not only the cards.
9. As a person whose project has no target or an empty target, I want the plan to work from the cards alone, so that the first plan of a new project still runs.
10. As a plan writer agent, I want to write only the files my task names and to read any file, so that I cannot change the map, the board or the target repository by mistake.
11. As a plan writer agent, I want every permission question refused without a person, so that a headless plan never waits for an answer.
12. As a plan writer agent, I want to return every answer that no card gives as a list of id, title, why and body, so that the program can propose each one.
13. As a person, I want each such answer to appear as a ghost card under the subtree root, decided by the agent, so that I can see, accept or discard every decision the plan made.
14. As a person, I want an empty answer list to mean "cards settled every question", and a missing or malformed list to stop the plan before the next writer, so that an unfinished writer never reads as a clean one.
15. As a person, I want an answer whose id already exists in the map to stop the plan with an error that names it, so that the plan never overwrites or duplicates a card.
16. As a person, I want a spec with no numbered user story to stop the plan, so that tickets are never split from a spec with nothing to deliver.
17. As a ticket writer agent, I want the spec, the scope cards, the target path, the existing tickets with their board column, and the next free ticket number, so that I extend the current set instead of writing a duplicate.
18. As a person, I want every first-tier card that is not built to be cited by at least one ticket, so that no linked decision is planned and then forgotten.
19. As a person, I want no ticket to have to cite a second-tier card or a built card, so that context does not inflate the ticket set.
20. As a person, I want a plan whose blocked_by chain is longer than six tickets to go back to a fresh ticket writer with the problem named, so that a deep layered plan does not reach the board.
21. As a person, I want a plan of eight or more tickets in which one non-root ticket holds back more than half of the others to go back to a fresh ticket writer, so that one stuck ticket cannot stop most of the run.
22. As a person, I want a root ticket that waits on nothing to be exempt from the reach limit, so that a new project can have one scaffold ticket.
23. As a person, I want a ticket set with a failed own or set check to go back to a fresh ticket writer with every failure named, so that the writer fixes its own mistakes before the board sees them.
24. As a person, I want at most two such rewrites, after which the plan places whatever it has, so that a plan never loops and never waits for me.
25. As a person, I want the tickets that pass their own checks to go on the board through the same place operation a person uses, with the version of each card they cite, so that the watch can see a later change to those cards.
26. As a person, I want a ticket that fails its own checks to stay off the board and be reported, so that a malformed ticket is never built.
27. As a person, I want a failed set check reported and the command to exit 1, so that a caller sees the failure without reading the output.
28. As a person, I want a failed blocked_by check to block only the tickets it names, and the cards-cited and stories checks to block none, so that one gap does not stop every good ticket.
29. As a person, I want a second plan over the same subtree to update the one spec and change the open tickets in place under their own numbers, so that the board holds one ticket set per subtree.
30. As a person, I want a story that still holds to keep its number and a new story to take the next number after the highest, so that the story lists of built tickets stay true.
31. As a person, I want a ticket that is building, merging or done to stay exactly as it was, and the plan to put back its old text and report it when the writer changed it, so that a plan never rewrites work under a running build.
32. As a person, I want an open ticket whose rewrite fails its own checks to keep its old text, so that a bad rewrite does not take a good ticket off the board.
33. As a person, I want the plan to archive each open ticket that the ticket writer lists as no longer needed, with the plan as actor and a one-sentence reason, so that a ticket no spec asks for cannot be built.
34. As a person, I want to see who archived a ticket and why before I restore it, so that I can tell a plan's archive from my own.
35. As a person, I want a restore to put an archived ticket back exactly where it was, and a restore of a ticket that is not archived to be refused, so that each archive pairs with one restore.
36. As a person, I want new tickets of a later plan to take numbers after the highest number the board holds for the subtree, so that an archived ticket's id is never written again.
37. As a person, I want a replan to keep each open ticket's column and to clear the cited-card mark when the ticket is planned against the new card versions, so that a re-plan is how a marked ticket becomes buildable again.
38. As a person, I want the plan to refuse to start while a run is in progress on the subtree or an ancestor, and to name the blocking run, so that a plan never changes tickets under a running build.
39. As a person, I want to plan a subtree while other subtrees build, so that plan, build and validate repeat in small slices.
40. As a person, I want to cap a writer's wall-clock time and its time without output, so that a stuck writer ends the plan instead of hanging it.
41. As a person, I want a writer that times out, crashes or exits with an error to stop the plan with a message that names the writer and the cause, so that I know which step failed.
42. As a person, I want the spec and the ticket files to stay in werk's own store for the project, never in the target repository, so that the target's main line gets no pipeline files.
43. As a person, I want each writer session recorded in the pipeline log with its time and cost, so that a plan's cost shows in the measures.
44. As a person, I want the watch to block an open ticket when a card it cites changes after the plan, only for changes from the ticket's own project, and with the decision log it read named on the event, so that a stale ticket never builds and a false batch is easy to trace.
45. As a person, I want a card change to leave the tickets of a running run alone until the run ends, so that a run builds against the map as it was at its start.
46. As an agent with a shell, I want the plan to be a command-line verb with a help line, so that I start a plan the same way a person does.

## Implementation Decisions

**Plan command (#agents-cli-plan, #agents-cli).** A new verb, `plan`, registers itself like every
other verb (#how-verb-registry). It takes the subtree id and two optional numbers: the wall-clock
cap and the silence cap of each writer, in seconds, default 600 and 60. It runs the stages below in
order and prints one line per stage result. Exit codes: 0 when the tickets are placed and every check
passes, 1 when the tickets are placed and a check failed, 2 when the plan stopped before it placed
anything (an open first-tier card, a running run, a writer failure, a missing answer list, a spec
with no stories, an answer the map refuses).

**Run guard.** Before anything else the plan runs the existing run guard: a run in progress on the
subtree or an ancestor refuses the plan and names the run (#build-run-guard). A plan over a subtree
while another subtree builds is allowed (#pipe-iterative).

**Scope walk — a new pure module (#plan-scope, #plan-scope-built).** Input: the folded map, the
board's done tickets with their recorded card versions, the current card versions, and the subtree
id. Output: an ordered list of scope cards, each with its tier (1 or 2) and a built flag, plus the
list of first-tier blockers (open or proto). Rules:
- The subtree root and every card below it through refines are first tier and are always walked, built or not.
- A first-tier card's links add cards: each depends_on target, and each card id written in its title, why or body. Those cards are first tier.
- Every further card that comes in, through a depends_on edge or as a descendant of a card that came in, is second tier.
- The walk never follows a card to its parent.
- Only decided, real (non-ghost) cards come in. The walk stops at an open, proto, stale or postponed card and does not go below it. An open or proto card in the first tier is a blocker; anywhere else it is only left out.
- A card is built when a done ticket cites it at its current version. A built card comes in full, but the walk does not go below it or past its dependencies.
The card versions come from the existing card-version scan of the decision log (#plan-ticket-watch).

**Writer roles (#how-agent-role, #pipe-agent-runner, #plan-answers).** Two new roles join the
runner's role list: spec-writer and ticket-writer. Each starts through the one agent runner, with its
role in its environment, no project settings (so it cannot reach the map or the board), and no
agent instructions. Each runs one-shot with a fixed tool list and no way to ask: it may read any file
and run read-only git commands, and it may write only the files its task names. The runner takes the
wall-clock and silence caps from the plan command. The overseer ends a stuck writer as it ends any
pipeline session (#build-overseer).

**Where the writers work (#plan-stage, #build-target, #proj-many).** The spec and the ticket folder
live in the project's own map store, in one plan folder per subtree, keyed only by the subtree id
(#plan-extend): the spec file and a tickets folder, which the build, the place operation and the
restart already read. Each writer starts in that plan folder and reads the target repository by the
path in its prompt (#plan-reads-target). With no target, the prompt says so and the writer plans from
the cards.

**Prompt builder — a new pure module (#prin-logic, #plan-scope).** It builds each writer's prompt
from data: the task, the output files, the first-tier cards in full, then the second-tier cards in
full, each with its status and built flag, then the id and title of every other card as a reference
index, then the target path. The spec writer's prompt adds the existing spec, when there is one, and
the story-number rule of #plan-extend. The ticket writer's prompt adds the spec, the fixed ticket
structure (#plan-ticket-shape), each existing ticket file with its board column and archive state,
the next free ticket number, and on a retry every problem the last attempt had (#plan-shape). The
prompt holds no control flow.

**Answer lists (#plan-answers).** Each writer writes its answers as a JSON file in the plan folder:
an array of objects with id, title, why and body. The ticket writer also writes a JSON list of the
open tickets it drops, each with its number and a one-sentence reason (#plan-archive). A pure parser
reads each list and rejects a missing file, bad JSON, or an entry without its fields. A missing or
malformed list stops the plan before the next stage. The spec writer's answers are proposed right
after it ends, before the ticket writer starts. The ticket writer's answers are proposed once, from
the attempt whose tickets go on the board. Proposing uses the existing answer proposal: each answer
is a ghost card under the subtree root, decided by the agent role "me", and an id that exists stops
the plan (#map-ghost).

**Spec gate.** A spec with no numbered user story under its user stories heading stops the plan
(#plan-stage). The existing story reader decides it.

**Extend in place (#plan-extend, #pipe-board-replan).** Before the ticket writer starts, the plan
takes a snapshot of every ticket file in the folder. After each writer attempt the plan:
- puts back the text of each file whose ticket is building, merging or done, and reports each one it put back;
- puts back the old text of an open ticket whose new text fails its own checks;
- removes a new file that reuses the number of a ticket the board holds, by moving every file the board does not hold to the numbers after the highest number the board holds for the subtree; the existing renumber helper also rewrites the blocked_by numbers that name a moved file.
A ticket file whose ticket is archived on the board stays in the folder, and the checks and the
placement skip it, so an archived ticket never counts as cover and its file is still there for a
restore.

**Shape check — a new pure module (#plan-shape).** Input: the tickets of the folder that are not done
and not archived, with their blocked_by numbers. Output: the longest blocked_by chain, and for each
ticket that waits on another, how many tickets wait on it directly or through others. A chain longer
than six tickets, or, in a set of eight or more, one non-root ticket that holds back more than half
of the others, is a shape problem. A root ticket, which waits on nothing, is never counted. The plan
also runs the own checks and the set checks. Any shape problem or failed check starts a fresh ticket
writer with every problem named, at most twice. After that, whatever the folder holds goes on the
board.

**Checks and placement (#plan-ticket-checks, #plan-ticket-set-checks, #build-place-tickets).** The
plan runs the existing folder checks and the existing place operation. The cards-cited set check
takes the list of cards that must be cited as an input: for a plan, every first-tier card that is not
built; for the ticket check and the ticket place verbs, the subtree's decided cards as today, or the
list given with the cards flag (#agents-cli-tickets). A proposed card never counts, also when
decided. The place operation records each cited card's version, starts a new ticket in blocked when
it names an open blocker and in ready otherwise (#pipe-ticket-start-column), and replans an open
ticket without moving it. A replan clears a cited-card mark (#plan-ticket-watch). A failed blocked_by
check blocks only the tickets it names (#pipe-ticket-moves).

**Archive by the plan (#plan-archive, #ui-board-control, #pipe-board-log).** After placement the plan
archives each dropped ticket that is still ready or blocked, with the plan as actor and the writer's
reason, and ignores every other listed number. The board fold keeps the actor and the reason of the
latest archive on the ticket. The ticket list and the ticket drawer show "archived by <actor>:
<reason>" for an archived ticket. A restore puts the ticket back in its column with its old reason;
a restore of a ticket that is not archived, or of a number the board does not hold, is refused and
writes nothing (#agents-cli-tickets).

**Watch (#plan-ticket-watch-folder, #plan-ticket-watch-seen, #build-map-pinned).** The watch already
ignores a decision log outside a project's map folder, names the log, its event count and its card
count on each mark, and skips the tickets of a subtree whose run is alive. The plan relies on these as
they are; a ticket in the plan cites them, and its work is to confirm each against the target code
and close any gap.

**Records (#ms-store).** Each writer session writes its start and end, time and cost to the pipeline
log through the runner. Every step of one plan shares the run id formed from the word plan and the
subtree id.

## Testing Decisions

A good test drives the plan the way a person or an agent does, and checks what a person can see: the
exit code, the printed lines, the spec and ticket files in the store, the board after the plan, and
the ghost cards in the map. It does not check how the program builds its prompt in memory, except
through the prompt text that the fake agent records.

**One seam: the command line, with the scripted fake agent (#how-pipeline-seam, #how-test-fake,
#how-tests).** Every behaviour of the plan stage is tested by running the plan verb in a fresh
project with its own map and store (#how-test-store), with the fake agent on the path and a script
per role: spec-writer and ticket-writer. The fake agent's edit steps write the spec, the ticket files
and the answer lists, relative to the plan folder where the writer starts. Its launch record shows
each launch's role, environment and prompt, so a test checks that the role is set, that no project
setting reaches the writer, that the first tier comes before the second tier, and that a retry names
the last attempt's problems. No test reaches a real model (#how-test-no-external, #how-test-env).

Behaviours at this seam include: an open first-tier card stops the plan with exit 2 and starts no
agent; an open second-tier card is left out without a stop; a built card is in the prompt but its
children are not; a missing answer list stops the plan before the ticket writer; an answer list
becomes ghost cards under the root; an existing answer id stops the plan; a spec with no stories
stops the plan; a deep chain or a bottleneck ticket starts a second ticket writer and at most three
launches happen in all; a failed set check places the passing tickets and exits 1; a second plan
keeps a building ticket's text and reports it, replans an open ticket under its own number, archives
a dropped ticket with the plan as actor, and numbers a new ticket after the board's highest; a plan
during a run on an ancestor is refused; a writer that times out stops the plan.

**Pure modules get the coverage gate (#how-test-coverage, #how-test-own-coverage).** The scope walk,
the shape measure, the prompt builder, the answer-list parser and the extend logic that decides which
files to put back and renumber are pure: a wrong line gives a quiet wrong answer. Each gets its own
test file and must reach 90% of its lines from that file alone. The scope walk test uses the worked
example of #plan-scope and of #plan-scope-built as fixtures.

**The board view.** The archive actor and reason in the drawer are covered by the existing drawer
component test in the shared test process (#how-test-globals). No browser test is needed; the board
browser tests already cover the drawer's structure.

**Prior art.** The ticket place, ticket check, restart and build verb tests run the command line in a
fresh project; the runner and run-policy tests check roles and permissions; the fake agent's own
test shows how a script and its launch record work. No unit test raises its own time limit
(#how-test-limit-fixed).

## Out of Scope

- The Build button on a map card that plans and then runs (#ui-build-button), and the Resume and Restart controls (#ui-build-resume). The plan command is what they will call.
- The plan card above the board columns and its drawer with the writers' logs (#ui-board-plan).
- Changing restart to plan from the current spec instead of placing the old folder again (#build-run-restart).
- The copy of each plan's spec and tickets beside the pipeline log, and the scope list on a plan's start event (ms-store-plancopy, ms-store-scope).
- The model each writer role runs on (pipe-model-per-role); the writers use the runner's default.
- A plan over a parent or a child of an earlier plan's subtree: the overlap case is not settled (#plan-extend).
- The merge loop, the builder loop, the held-out steps and every later stage.

## Further Notes

- Much of the first tier already exists in the target: the fixed ticket structure and its own checks, the set checks, the place operation with replan, the start column, the move table, the watch with its project and seen rules, and the pinned map for a running run. A ticket that cites one of these cards checks the code against the card and fixes the gaps it finds; it does not build the part again. Gaps found while reading: the cards-cited check cannot take a card list, the fold drops the actor and reason of an archive, and the place operation would replan an archived ticket's file.
- The restart today renumbers every file that is not done, which would bring a plan-archived ticket's file back as a new ticket. The restart change is out of scope, but the ticket that adds the archived-file skip must keep the restart's tests green.
- The decisions this spec makes that no card gives are in the decisions file beside it, and each becomes a proposed card under #plan-stage.
