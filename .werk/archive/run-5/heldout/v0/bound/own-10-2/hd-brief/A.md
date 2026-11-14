### 01.1

Ticket: v0/01

Scenario: A newcomer finds every task from the help list
Given a clone of the repository whose main line started with no files
When the newcomer runs `make` with no target
Then the output lists every target with a one-line description
And the list has the unit tests, tests with coverage, typecheck, lint, end to end, the run of all checks, the fix target, and the dev target
When the newcomer runs `make dev`
Then the output says that no server exists yet
And the command does not start a server

### 01.2

Ticket: v0/01

Scenario: A wrong Bun version stops every target
Given a clone of the repository with the pinned Bun version in its version file
And the installed Bun has a different version
When the newcomer runs `make`
And the newcomer runs `make lint`
And the newcomer runs `make test`
Then each command stops with an error
And each error shows the installed version and the pinned version
And each error shows how to install the pinned version
And no lint, no test and no install of packages runs
When the newcomer installs the pinned Bun version and runs `make lint` again
Then the command runs the lint check

### 01.3

Ticket: v0/01

Scenario: The checks pass on a fresh tree and fail on planted errors
Given a fresh clone with the pinned Bun version installed
When the newcomer runs `make lint`, `make typecheck` and `make test`
Then all three commands pass
And the second run of a check does not install the locked packages again
When the newcomer adds a type error to a source file and runs `make typecheck`
Then the command fails and names the file and the error
When the newcomer removes the type error and adds a use of the `any` type
Then `make typecheck` or `make lint` fails on it
When the newcomer removes that code and adds a lint error and runs `make lint`
Then the command fails and names the rule
When the newcomer adds a test file that ends in `.e2e.ts` and runs `make test`
Then the unit runner does not load that file
And the unit test run still passes

### 01.4

Ticket: v0/01

Scenario: A newcomer starts work from the documents alone
Given a fresh clone of the repository
When the newcomer opens the README
Then it says what werk is and how to start it
When the newcomer opens the agent instruction file
Then it says how to run development, which make target runs each check, and where to find things
And it tells the agent to list the build-rule cards and follow every one before it changes code
And it lists no modules and no source files
And it includes the shared werk agent instructions
When the newcomer opens the Claude Code instruction file
Then it has one line that imports the agent instruction file
And the repository has no project skills and no MCP servers

### 01.5

Ticket: v0/01

Scenario: An agent works under the shared Claude Code settings
Given a Claude Code session in the repository with the shared settings
When the agent runs a make target or a werk command
Then the session runs it with no permission question
When the agent runs `werk accept`, `werk remove` or `werk restore` on a card
Then the session asks the person first
And an allow rule in the personal settings does not turn this question off
When the agent saves a source file with wrong indentation and an unused import
Then the format-and-lint hook runs on that file only
And the file is formatted and the unused import is gone
And the hook does not block the edit
And an error that the hook cannot fix is shown to the agent

Notes for the binder of group A (steps 01.x): the steps are about the repository itself (Makefile, README, AGENTS.md, CLAUDE.md, `.claude/settings.json`, `scripts/lint-edited.ts`). A test works in a copy of the checkout (without `.git` and without `.werk-heldout`; run `git init` in the copy). Copying `node_modules` is fine (cpSync/`cp -R`) and avoids network installs; if a step needs `bun install --frozen-lockfile` offline, check whether the cache makes it work. For 01.2 make a fake `bun` on PATH that reports another version (put it first in PATH in a temp dir) or change the copy's `.bun-version`; for "installs the pinned version" use the real bun with the real pinned version. "No server exists yet" in 01.1 is what the step says; the merged product may have moved on (`make dev` now starts the dev server): if so the step is "fail" with that detail, and your test must not leave a server running (give `make dev` a bounded timeout and kill the process group). `make dev` should be run with a fake/real bun in a way that can not leave processes behind. For 01.5 the "session asks the person" part is checked against the permission rules in `.claude/settings.json` (allow / ask rules, and the hook) by reading the settings and, where possible, running the hook command from the settings with the file on stdin as Claude Code would (look at `scripts/lint-edited.ts`).
