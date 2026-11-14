### 02.1

Ticket: v0/02

Scenario: Every listed pure file is at or above 90%
Given a project with a list of pure files
And each listed pure file has its own test file in the same folder
And each own test file runs at least 90% of the lines of its pure file
When the builder runs `make test-coverage`
Then the builder sees one line for each listed pure file with its line coverage
And no line shows a coverage under 90%
And the command exits with code 0

### 02.2

Ticket: v0/02

Scenario: A pure file under 90% fails the gate
Given a listed pure file has an own test file
And the own test file runs only 60% of the lines of the pure file
When the builder runs `make test-coverage`
Then the builder sees a line that names the pure file with 60% coverage
And the lines of the other files still show their own coverage
And the command exits with a non-zero code

### 02.3

Ticket: v0/02

Scenario: A pure file with no own test file fails at 0%
Given a pure file R is on the list
And its own test file was deleted
When the builder runs `make test-coverage`
Then the line for R shows 0% coverage
And the line names the test file that is missing
And the command exits with a non-zero code

### 02.4

Ticket: v0/02

Scenario: A caller's test does not cover a file with no own test
Given pure file K is on the list and has no own test file
And pure file R is on the list and has its own test file at 100%
And the test of R calls every line of K
When the builder runs `make test-coverage`
Then the line for R shows 100% coverage
And the line for K shows 0% and names the missing test file for K
And the command exits with a non-zero code

### 02.5

Ticket: v0/02

Scenario: A file with only type declarations passes, and the plain test target skips coverage
Given a pure file that holds only type declarations is on the list
And the other listed files are at or above 90%
When the builder runs `make test-coverage`
Then the line for the type-only file shows that it passes
And the command exits with code 0
When the builder then runs `make test` on a project where one listed file is under 90%
Then the tests run and pass
And the builder sees no coverage line and no coverage failure

### 03.1

Ticket: v0/03

Scenario: A plain agent launch reaches the fake and records its role
Given the test run has started with the cleaned environment
And a test project holds a script where the role "builder" has one reply: an output event line, then an edit that writes "hello.txt"
When the test starts the agent by its plain name with the role "builder" in its environment
Then the output shows the scripted event line
And "hello.txt" exists in the test project folder
And the launch record beside the script shows one launch with the role "builder" and the arguments the test gave

### 03.2

Ticket: v0/03

Scenario: Settings of werk, the agent and git do not reach a test's child process
Given the person's shell sets one setting with a werk name prefix, one with an agent name prefix, and one with a git name prefix
And the shell also sets a setting with an unrelated name
When the test run starts and a test starts a child process that prints its settings and its home folder
Then the printed settings contain none of the three prefixed settings
And the printed settings still contain the unrelated setting
And the home folder is empty and is not the person's real home folder
And the fake agent is the first match when the child process looks up the agent by its name

### 03.3

Ticket: v0/03

Scenario: A launch with a missing script or role fails and names what is missing
Given the fake agent is started by its plain name
When the test starts it with no script in its environment
Then it exits with a non-zero code and its error names the missing script
When the test starts it with a script but no role
Then it exits with a non-zero code and its error names the missing role
And no launch is recorded as played

### 03.4

Ticket: v0/03

Scenario: Each launch of a role plays its next reply, and a launch past the last reply fails
Given a test project holds a script where the role "grader" has two replies
And reply one prints the event "first" and reply two prints the event "second"
When the test starts the agent with the role "grader" for the first time
Then the output shows "first"
When the test starts the agent with the role "grader" for the second time
Then the output shows "second"
When the test starts the agent with the role "grader" for the third time
Then the launch exits with a non-zero code and the error says the role has two replies
And the launch record lists three launches for the role "grader"

### 03.5

Ticket: v0/03

Scenario: An edit that leads outside the start folder fails the launch and writes nothing
Given a test project holds a script where the role "builder" has a reply with an edit to a path that leads outside the project folder
And a second script has an edit to a path that goes through a link inside the project folder to a folder outside it
When the test starts the agent with the role "builder" for each script in turn
Then each launch exits with a non-zero code
And no file is written outside the project folder
And no file from that reply is written inside the project folder

### 03.6

Ticket: v0/03

Scenario: Server and component tests share a process, and each project folder is removed after its test
Given a component test renders a button, checks it, and removes it
And a server test runs after it in the same test process and calls the runtime's own network function against a local test server
And a third test gets a fresh project folder with a git repository and an empty map, then fails on purpose
When the test run executes the three tests
Then the server test reaches the local test server and passes
And the third test fails with its own error
And the project folder of the third test is gone after the run

Notes for the binder of group B (02.x coverage gate, 03.x test environment): 02.x is about `make test-coverage` (`scripts/coverage/*`, `scripts/coverage/pure-files.txt`) run in a copy of the checkout (copy with `node_modules`, without `.git` and `.werk-heldout`; run `git init` in the copy), where the test edits the pure-file list and plants/removes pure files and own test files. 03.x is about the test environment in `tests/` (`tests/setup.ts`, `tests/support/*`, `tests/fake-agent/*`, `bunfig.toml`): a 03.x test is a bun-test file (`hd-03.N.test.ts`, run `CI=true bun test ./.werk-heldout/hd-03.N.test.ts`) or a script that spawns `bun test` on a throwaway test file it writes into a copy of the checkout (needed for 03.2 and 03.6, which are about what a run of the test runner does: for 03.6 the run has a deliberately failing third test, so the OUTER script passes when the run behaves as the step says: the first two pass, the third fails with its own error, and its folder is gone afterwards). Read `tests/*.test.ts` to see how the product's own tests do this. The outer command must exit 0 only when the step passes.
