# Brief for a held-out test binder (read all of it)

Checkout root: /private/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-heldout-wt-8J18HP (a git worktree; run every command from it; never `cd` elsewhere for the product).
The product is `werk` (Bun + TypeScript). Read `AGENTS.md`, `Makefile`, `package.json`, `src/**`, `tests/**`, `client/**`, `scripts/**` to learn it. Run `bun src/cli/werk.ts` (with `--preload scripts/verbs-plugin.ts`, see `.werk-heldout/hd-lib.ts`) to see the verbs.

## Your job
You get a file of Given/When/Then steps (`.werk-heldout/hd-brief/<group>.md`). For each step: read the code, find what the step names, write ONE test for it, run it, and record the result.
- Tests go ONLY under `.werk-heldout/`. Use file names `hd-<id>.ts` (for example `hd-06.1.ts`); browser tests end in `.e2e.ts` (`hd-18.1.e2e.ts`, run with `bunx playwright test .werk-heldout/hd-18.1.e2e.ts`); bun-test style tests end in `.test.ts` and run with `CI=true bun test ./.werk-heldout/<file>` (note the `./`). Plain scripts run with `bun .werk-heldout/<file>.ts`.
- Do NOT modify any file outside `.werk-heldout/`. A change there voids everything. Do not touch other binders' files in `.werk-heldout/` (anything not named `hd-*` or `hd-lib*`). Old files from earlier binders are in there: they are STALE and often wrong (for example they call `werk accept` without `--actor you`). Do not trust or reuse them as tests; you may read them for ideas.
- Shared helpers: `.werk-heldout/hd-lib.ts` (node/bun side, copy of the base project, `werkIn`, `serve`, `check`/`need`/`finish`) and `.werk-heldout/hd-lib18.ts` (browser side `site()`). Read-only for you. If you need more helpers, put them in your own `.werk-heldout/hd-lib-<group>.ts`.
- Base project: `.werk-heldout/setup.sh` builds it in `$WERK_BASE` (empty folder; git repo with `werk init` run). Every test COPIES `$WERK_BASE` into its own `mktemp -d` folder and works in the copy; it never changes the base and never builds its own base. Exception: a step that truly needs a different starting state (no map, no repo history, a non-git target, etc.) may make its own folder with `git init` as its first action. Every scratch project is a git repository (`git init` first). Do not change `setup.sh` unless the whole group really needs a state the base lacks; if you do, tell the lead in your report and keep the base a superset (never remove what it builds).
- To run a test: `B=$(mktemp -d); WERK_BASE=$B sh .werk-heldout/setup.sh; WERK_BASE=$B bun .werk-heldout/hd-06.1.ts`. Reuse one base `B` across your runs.
- A test starts THIS checkout's command line from the checkout root: `bun --preload scripts/verbs-plugin.ts src/cli/werk.ts <verb> ...` (that is what `hd-lib.ts` `werkIn` does). Never use a fixed name in /tmp, never a leftover script from an earlier run, never a `werk` found on PATH. Make folders with `mktemp -d` / `mkdtempSync`. Use a fresh `WERK_USER_DIR` per test (an empty temp folder) so the per-user project list never touches the real home. Other binders run at the same time, so tests must not use fixed ports (use `--port 0`) and must stop every server/process they start (also on failure).
- A test exits 0 only when the whole step passes (every Then/And of the step, in order), and exits non-zero otherwise, printing what it saw. Use soft checks (`check`) for the Then lines so one run shows every failing line, `need` where later lines make no sense after a failure.
- Rule 1: you cannot change the text of a step. You map it to actions and checks.
- Rule 2: you do NOT make a test pass. When a test fails because the product does not do what the step says, record that and move on. Fix only YOUR errors (wrong name, typo, wrong flag spelling you misread, a quoting mistake). Do not add a wait, a reload, or a retry that a user would not do (waiting for the thing the step itself says to wait for, like "waits for the reload", is fine, as a bounded poll for that thing only). Do not weaken a check so it passes.
- Tests must be fast and robust: no sleeps beyond a bounded poll; 60 s budget per test when possible.

## How to classify each step (be honest and precise)
- "pass": the test ran and the product did everything the step says.
- "fail": the product lacks what the step says, or does it differently, and the capability is the job of the step's own ticket (or no ticket in the unbuilt list below).
- "unbuilt": the step fails because the product lacks a capability it reaches the product through (a CLI operation, a screen or route, a field or event kind in a log, an agent behaviour), AND that capability is the job of one of these NOT-YET-MERGED tickets. Put its id in "owner":
  - v0/17: A person opens a project in the browser and sees the home view with what and how side by side
  - v0/19: One page per card shows the hero, the kill criteria, the sub-card tiles and every neighbour with its reason
  - v0/20: The header shows breadcrumbs, counts, view tabs and a search box, and each project remembers its last place
  - v0/21: The person accepts a proposal with a click on its card and removes a real card with one confirmation
  - v0/22: A person talks to one live agent per project in the chat pane, and the reply streams with the open card sent along
  - v0/23: Every agent werk starts that can write to the map gets the werk instructions, the build-rule titles and the werk launcher
  - v0/24: werk builds into one executable for the host machine, and a clean machine reruns every check after each merge
  - v0/25: The project switcher shows the open project, opens another, adds one through the folder dialog and removes one safely
  - v0/26: The chat pane keeps each reply under its message, folds tool calls, turns a next reply into a button and scrolls with care
  - v0/27: An early crash is retried once, a dead agent is marked in the header row and on its switcher row, and an exit ends every open turn
  - v0/28: A call the permission engine cannot settle, and a question from the agent, wait in the pane for the person's answer
  - v0/29: The person picks the chat model and sees the context fill, and both survive a server restart
  - v0/30: Typing a slash or a hash opens a menu, and a pasted screenshot uploads at once and reaches the agent as a path
  - v0/33: A board view shows the tickets in five columns, pulses a ticket while its builder lives, and opens a drawer with its brief
  - v0/34: The person reorders, archives and triggers tickets on the board, and a line above the columns names what each gate waits for
  - v0/36: Every pipeline agent starts through one runner that sets its role, its model, its tools, its settings and its session log
  - v0/37: A plain-code overseer in the runner answers asks, cancels silent and frozen sessions, and ends looping ones
  - v0/38: Accepting an amend starts a reviewer agent that reads every card the amend marked stale
  - v0/40: A plan turns a decided subtree into a spec and checked tickets, and proposes every answer no card gives as a ghost card
  - v0/41: A second plan extends the subtree's spec and open tickets in place, and a changed cited card blocks its open tickets
  - v0/42: A build runs fresh builder passes on one ticket in its own worktree until its checks pass or its retry cap stops it
  - v0/43: After green checks a grader on Opus scores the diff and five reviewers read it, and later grades converge
  - v0/44: Every build opens a card obligation that its pass closes with new cards or with the cards it followed
  - v0/45: A run builds a plan's tickets and merges green ones onto the main line one at a time
  - v0/46: A run builds up to three tickets at once that share no module, and refuses to start beside a run on its subtree or an ancestor
  - v0/47: Archiving a building ticket ends its build, a dead build restarts from its branch, and building holds only live builds
  - v0/48: One Build press on a decided card plans and runs its subtree in a detached process, and the board keeps a lasting plan card
  - v0/49: A step author writes held-out steps while the builder builds, and a binder turns merged tickets' new steps into browser tests after each merge
  - v0/50: Held-out results file one follow-up per source ticket, show grey when not run, and open G2 only when every step is green
  Verify by reading the code that the capability is really missing (not just named differently): grep for it, read the verb list (`werk` with no args), the routes in `src/server`, the event kinds in `src/*/event.ts`.
- "binder-error": you could not write a working test (say what blocked you).
- "Not found" can be your error or a missing feature. Say which one you think it is, in `detail`.
- Remember the product may have changed after a step's own ticket: if the step text says X and the merged product does Y (for example a later ticket changed a message), that is "fail", with the difference in `detail`.

## What to deliver
1. The test files, and each test run at least once, with its real outcome read.
2. A JSON file `.werk-heldout/hd-brief/res-<group>.json`: an array with one object per step of your group:
   `{"id": "06.1", "result": "pass|fail|binder-error|unbuilt", "detail": "<what the test did and what it saw, one or two sentences>", "owner": "<ticket id, unbuilt only>", "command": "<shell command run from the checkout root, e.g. bun .werk-heldout/hd-06.1.ts; for browser tests bunx playwright test .werk-heldout/hd-18.1.e2e.ts; for bun-test CI=true bun test ./.werk-heldout/hd-03.1.test.ts>"}`
   Omit `command` only for binder-error. The command must work with `WERK_BASE` set in the environment and must exit 0 only when the step passes.
3. Your final message: only the JSON array (same objects, without `command`), plus one line on any setup.sh change. Keep `detail` factual.
Before you finish, double check: no file outside `.werk-heldout/` changed (`git status --short` shows only `?? .werk-heldout/`), and no server process of yours still runs.
