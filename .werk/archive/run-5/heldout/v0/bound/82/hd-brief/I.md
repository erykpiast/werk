### 31.1

Ticket: v0/31

Scenario: A folder of valid tickets passes
Given a folder with the tickets "01-login" and "02-logout"
And both tickets have a title, all five header lines, and the three sections in order
And "02-logout" is blocked by ticket 1
And each ticket has text under What to build, one acceptance criterion, and only `make test` as a check
When the person runs the ticket check on the folder
Then the person sees a count line that reports zero failures
And no failure line is printed
And the exit code is 0

### 31.2

Ticket: v0/31

Scenario: A ticket that names a file path fails and the other tickets still pass
Given a folder with the tickets "01-login" and "02-logout"
And "02-logout" names a file path in the text under What to build
And "01-login" is valid
When the person runs the ticket check on the folder
Then the person sees one failure line for "02-logout", with the check "no-file-paths"
And that line shows the path and the line where the path appears
And no failure line names "01-login"
And the count line reports one failure
And the exit code is 1

### 31.3

Ticket: v0/31

Scenario: A spec story that no ticket delivers fails under ticket set
Given a spec that lists stories 1, 2 and 3
And a folder with the tickets "01-login" and "02-logout"
And "01-login" delivers stories 1 and 2
And "02-logout" delivers story 2 and names story 9
When the person runs the ticket check on the folder with that spec
Then the person sees a failure line that starts with "ticket set" and the check "stories"
And one failure line says that story 3 has no ticket
And one failure line says that story 9 is not in the spec
And no ticket is named as blocked by these failures
And the exit code is 1

### 31.4

Ticket: v0/31

Scenario: Two tickets that block each other fail as one cycle
Given a folder with the tickets "01-login", "02-logout" and "03-profile"
And "01-login" is blocked by ticket 2
And "02-logout" is blocked by ticket 1
And "03-profile" is valid and has no blockers
When the person runs the ticket check on the folder
Then the person sees one failure line with the check "blocked_by"
And that line names both "01-login" and "02-logout"
And no failure line names "03-profile"
And the count line reports one failure
And the exit code is 1

### 31.5

Ticket: v0/31

Scenario: A missing folder cannot be checked
Given no folder exists at the path "no-such-tickets"
When the person runs the ticket check on "no-such-tickets"
Then the person sees a message that the checks cannot run
And the output does not report a pass or a zero failure count
And the exit code is 2

### 32.1

Ticket: v0/32

Scenario: An agent moves a ready ticket to blocked and sees it in the list
Given a project whose board has the tickets v0/01 and v0/02 in ready
When the agent runs `werk ticket move v0/01 blocked --reason "waits for the API key"`
Then the agent sees one line that says v0/01 is in blocked
When the agent runs `werk ticket list`
Then the agent sees v0/01 under blocked with the reason "waits for the API key"
And the agent sees v0/02 under ready
When the agent runs `werk ticket move v0/01 ready --reason ""`
Then the command is refused because the reason is empty
And the list still shows v0/01 under blocked

### 32.2

Ticket: v0/32

Scenario: A move to done from the command line is refused
Given a project whose board has the ticket v0/01 in ready
When the agent runs `werk ticket move v0/01 done --reason "finished"`
Then the command exits with code 1 or 2
And the agent sees a message that the move is not allowed
When the agent runs `werk ticket list`
Then v0/01 is still under ready
And the list shows no set-aside lines

### 32.3

Ticket: v0/32

Scenario: An agent archives a blocked ticket and restores it
Given a project whose board has the ticket v0/03 in blocked with the reason "waits for v0/01"
When the agent runs `werk ticket archive v0/03`
Then the agent sees one line that says v0/03 archived from blocked
When the agent runs `werk ticket list`
Then v0/03 appears last, in the archived part of the list
When the agent runs `werk ticket restore v0/03`
Then the agent sees one line that says v0/03 is in blocked
And the list shows v0/03 under blocked with the reason "waits for v0/01"
When the agent runs `werk ticket restore v0/03` again
Then the command is refused because the ticket is not archived
And the list is unchanged

### 32.4

Ticket: v0/32

Scenario: A restore by a number that fits two archived tickets is refused
Given a project whose board has the tickets v0/02 and werk/02 in ready
And the agent has archived both tickets with their full ids
When the agent runs `werk ticket restore 02`
Then the command is refused and the message says the number fits more than one archived ticket
And both tickets are still in the archived part of the list
When the agent runs `werk ticket restore werk/02`
Then the agent sees one line that says werk/02 is in ready
And v0/02 is still archived

### 32.5

Ticket: v0/32

Scenario: A hand-written event that breaks the move table is set aside and reported
Given a project whose board has the ticket v0/01 in ready
And a person appends by hand a line to the board log that moves v0/01 from ready to done
When the agent runs `werk ticket list`
Then v0/01 is still under ready
And the list reports one set-aside line and names the line that was set aside
When the agent archives v0/01 and then restores it
Then the agent sees that v0/01 is back in ready
And the set-aside line is still reported in the list

### 35.1

Ticket: v0/35

Scenario: A built step shows its start, end and cost in the pipeline log
Given a project that has a ticket on the board with one check
When the person starts a build of the ticket and the build ends
And the person reads the steps of the pipeline log
Then each step of the build shows a started event and an ended event
And all events of this build show the same run id
And each ended event shows the wall time, the cost with its token breakdown, and the result
And the pipeline log lists the steps in the order in which they ran

### 35.2

Ticket: v0/35

Scenario: The first write in a fresh project hides the detail files from git
Given a project in which no step has ever run
And the ignore rules do not name the transcript folder or the check output folder
When the person starts a build and one agent session and one check run finish
And the person looks at the git status of the project
Then the pipeline log shows as a new file that git can track
And the transcript file and the check output file do not show in the git status
And the ignore rules name both detail folders
When the person starts a second build
Then the ignore rules still name each detail folder only one time

### 35.3

Ticket: v0/35

Scenario: An ended event names the detail file and keeps a check small
Given a build in which an agent session ran and a check ran
When the person opens the ended event of the agent session
Then the event names the transcript file, and the person opens that file and reads the full transcript
When the person opens the ended event of the check
Then the event names the check output file
And the event shows only the exit code and the time of the check
And the full check output is in the named file and not in the pipeline log

### 35.4

Ticket: v0/35

Scenario: A red check that cannot run shows its gate and cause
Given a ticket whose check needs a tool that is not installed
When the person starts a build of the ticket
Then the check fails before the code runs
And the check does not run a second time
And the ended event of the check names the check as the gate
And the ended event shows the cause check infrastructure
And the pass is red

### 35.5

Ticket: v0/35

Scenario: A correction replaces the cost of a session and keeps the first value
Given a finished build with an agent session that shows a cost in the pipeline log
When a correction for the cost of that session is added with a new cost
And the person reads the steps of the pipeline log
Then the session shows the new cost
And the pipeline log still holds the first cost event of the session, unchanged
And the total cost of the build uses the new cost one time

### 35.6

Ticket: v0/35

Scenario: An ended event with no started step is set aside and named
Given a pipeline log with one complete step
And an ended event on the third line that has no started event for its step
When the person reads the steps of the pipeline log
Then the complete step shows as started and ended with its cost
And the ended event on the third line is not a step
And the person sees that line 3 is set aside, with a plain reason that no started step matches it

Notes for the binder of group I (31.x ticket check, 32.x ticket board CLI, 35.x pipeline log): 31.x: find the "ticket check" entry (`src/tickets/check.ts` and its tests; look for a CLI verb, a script, or a make target; if there is only a library function, the test may call it from a bun script; say which). Tickets are markdown files whose format is in `src/tickets/parse.ts` and `tests/support/ticket-text.ts`. 32.x: `werk ticket ...` (`src/cli/verbs/ticket.ts`, `src/board/*`); the board log location: see `src/board/log-file.ts`; the step's Given "a project whose board has the tickets ..." is built by writing board events (see `src/board/event`-like types in `src/board/fold.ts`) into the per-user board log of the project, as the product's own tests do, or via a verb if one plans tickets. 35.x: the pipeline log (`src/pipelog/*`): "starts a build of the ticket" is the job of v0/42 (build) and agent sessions of v0/36 (runner): look for any CLI verb that starts a build (`werk build`?) or any code that writes pipeline events. If steps 35.1-35.4 need a build the product cannot start yet, they are "unbuilt" with owner v0/42 (or v0/36 for the runner); but 35.5 and 35.6 use only a log file and a read of the steps (a correction event, a set-aside line): find the product's reader (`src/pipelog/fold.ts`, `writer.ts`, any verb that prints steps) and test through it; if there is no CLI/route to "read the steps of the pipeline log" at all, decide who owns it by reading the code (it may be a library only: then test through the library call from a bun script, and say so in `detail`).
