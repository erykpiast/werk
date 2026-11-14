### 39.1

Ticket: v0/39

Scenario: A repository top with a main branch is accepted and printed back
Given a git repository with a branch named main and at least one commit
And the project has no target
When the person runs "werk target" with the path of that repository
Then werk accepts the path
When the person runs "werk target" with no path
Then werk prints the path of that repository

### 39.2

Ticket: v0/39

Scenario: A folder inside a repository is refused and the earlier target stays
Given the project target is a git repository with a main branch
And that repository has a sub folder
When the person runs "werk target" with the path of the sub folder
Then werk refuses the path and says it is not the top folder of a repository
When the person runs "werk target" with no path
Then werk still prints the earlier target

### 39.3

Ticket: v0/39

Scenario: A repository with no main line, and a path in werk's store, are refused
Given the project target is a git repository with a main branch
And a second git repository whose only branch is named dev
When the person runs "werk target" with the path of the dev repository
Then werk refuses the path and says the repository has no main line
When the person runs "werk target" with a path inside werk's store
Then werk refuses the path and says it overlaps werk's store
When the person runs "werk target" with no path
Then werk still prints the earlier target

### 39.4

Ticket: v0/39

Scenario: A fresh repository with no commit is accepted when HEAD names main
Given a new git repository with no commit
And HEAD of that repository names the branch main
When the person runs "werk target" with the path of that repository
Then werk accepts the path
When the person runs "werk target" with no path
Then werk prints the path of that repository

### 39.5

Ticket: v0/39

Scenario: A build, a run and a gate refuse without a target until one is set
Given a project with a planned ticket and no target
When the person runs "werk target" with no path
Then werk reports that the project has no target
When the person starts a build of the ticket
Then the build does not start and werk says the project needs a target and names the target operation
When the person starts a run of the plan
Then the run does not start and werk gives the same refusal
When the person runs the gate of the plan
Then the gate refuses and werk gives the same refusal
When the person runs "werk target" with the path of a git repository that has a main branch
And the person starts a build of the ticket
Then the build starts

### 51.1

Ticket: v0/51

Scenario: A build miss found after merge is recorded and listed
Given the ticket app/01 is done after a build and merge
And no change request exists for app/01
When the chat agent runs `werk change-request app/01 --class build --found after-merge --catchable yes --why "the link expires after 1 minute, the card says 15"`
Then the command succeeds
And the agent sees that one record was added for app/01
When the chat agent runs `werk change-request app/01 --list`
Then the list shows record 1 for app/01 as a build miss
And the record shows it was found after merge, that a check could have caught it, and the reason "the link expires after 1 minute, the card says 15"
And the list shows no other record

### 51.2

Ticket: v0/51

Scenario: A build miss without the catchable answer and a plan miss with one are refused
Given the ticket app/01 is done
And no change request exists for app/01
When the chat agent runs `werk change-request app/01 --class build --found review --why "the export drops the last row"`
Then the command exits with code 2
And the agent sees a message that a build miss needs `--catchable`
When the chat agent runs `werk change-request app/01 --class plan --found review --catchable no --why "the card never said which currency to show"`
Then the command is refused
And the agent sees a message that a plan miss takes no `--catchable`
When the chat agent runs `werk change-request app/01 --list`
Then the list shows no record for app/01

### 51.3

Ticket: v0/51

Scenario: A correction changes the class in the list, and a correction of a correction is refused
Given the ticket app/01 is done
And record 1 for app/01 is a build miss found after merge with `--catchable yes`
When the chat agent runs `werk change-request app/01 --class plan --found after-merge --why "the card never said 15" --of 1`
Then the command succeeds
And the agent sees that a correction was added and it has number 2
When the chat agent runs `werk change-request app/01 --list`
Then the list shows record 1 as the original build miss
And the list shows record 2 as a correction of record 1
And the list shows the class in force for record 1 as a plan miss
When the chat agent runs `werk change-request app/01 --class build --found after-merge --catchable no --why "second thoughts" --of 2`
Then the command is refused
And the agent sees a message that a correction of a correction is not allowed
When the chat agent runs `werk change-request app/01 --list`
Then the list still shows two records
And the class in force is still a plan miss

### 51.4

Ticket: v0/51

Scenario: A request about a ticket that is not done is refused
Given the ticket app/02 is ready and its build has not finished
When the chat agent runs `werk change-request app/02 --class plan --found review --why "the card is silent on empty input"`
Then the command is refused
And the agent sees a message that app/02 is not done
When the chat agent runs `werk change-request app/02 --list`
Then the list shows no record for app/02

### 51.5

Ticket: v0/51

Scenario: Records of two tickets stay apart and each ticket has its own numbering
Given the tickets app/01 and app/03 are both done
And app/01 has one record, a build miss
When the chat agent runs `werk change-request app/03 --class plan --found review --why "the plan did not say who can delete"`
Then the command succeeds
When the chat agent runs `werk change-request app/03 --list`
Then the list shows record 1 for app/03 as a plan miss
And the list does not show the record of app/01
When the chat agent runs `werk change-request app/01 --list`
Then the list shows only the build miss of app/01

Notes for the binder of group J (39.x target, 51.x change requests): `werk target` and `werk change-request` are verbs (`src/cli/verbs/target.ts`, `src/target/*`, `src/cli/verbs/change-request.ts`, `src/board/*`). "werk's store" in 39.3 is the per-user store folder (read `src/projects/user-dir.ts`, `src/target/rules.ts`; the test sets `WERK_USER_DIR` to a temp folder and uses a path inside it). A "done" ticket (51.x) is made by writing board events into the board log (see `src/board/fold.ts`, `src/board/moves.ts`, `src/board/log-file.ts`; the product's own tests show how) or by verbs if they exist. "Ready" ticket in 51.4 likewise. 39.5: "starts a build / a run / the gate": look for verbs `build`, `run`, `gate` (they may not exist: builds belong to v0/42, runs to v0/45; the gate to ...: decide from the code and the unbuilt list; the "target" refusal itself is the job of v0/39, so a refusal that does not exist because the verb does not exist is "unbuilt" with the owner of that verb). Be precise per Then line in `detail`.
