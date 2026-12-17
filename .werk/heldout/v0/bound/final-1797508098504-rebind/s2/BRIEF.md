# Brief for a binder helper (read all of it)

You bind held-out test steps for the werk v0 product. The checkout root is the git worktree that holds `.werk-heldout/`
(your shell starts there; run everything from the checkout root). The code is in `core/`, `client/`, `adapters/`, `headless/`,
`testing/`, `tools/`. Stack: Bun 1.4.1, TypeScript, Playwright (chromium is installed in ~/Library/Caches/ms-playwright), vite client.
Read `AGENTS.md` and `core/program/agents/instructions.md` once for the vocabulary (cards, ghosts, tickets, board, runs).

## Your job
For each step given to you: read the code, find what the step names, write a test for it, run it, record the result.
* Write each test under `.werk-heldout/s2/` (only there). Name the entry `NN_M.sh` for step `NN.M` (shell entry; it may call a
  `.ts` file with bun, or playwright, in the same folder). Prefix your own helper files with your group name to avoid clashes.
* Never change any file outside `.werk-heldout/s2/`. Do not edit other files in `.werk-heldout/` (they belong to other steps).
  Do not edit `.werk-heldout/s2/lib.sh` (read it: it is shared; you may add your own `<group>_lib.sh` that sources it).
* You cannot change the step text. You only map it to actions and checks.
* You do NOT make a test pass. If the product does not do what the step says, the result is "fail": record what the test saw.
  Fix only your own errors (wrong name, typo, wrong assumption about the interface). No waits/reloads/retries that a user would not do
  (polling for an asynchronous event to appear is fine; a fixed generous deadline is fine).
* The command of a step is a shell command run from the checkout root that exits 0 only when the step passes, for example
  `sh .werk-heldout/s2/05_4.sh`. A test that fails must exit non-zero and print why. A step you cannot bind gets no command and
  result "binder-error"; say whether "not found" is your error or a missing feature.
* Each test must be self-contained, deterministic, finish in < 3 minutes, and leave no process behind (lib.sh `cleanup` trap kills
  the servers it knows; kill your own extra processes too).

## Environment rules (from the binder rules)
* `$WERK_BASE` is already built (an empty-ish project: a git repository with a map, made by `.werk-heldout/setup.sh`). A test copies it
  with `newproj <name>` (lib.sh) into its own `mktemp -d` folder and works in the copy. Never change the base, never build your own base.
  If a step needs a state the base lacks, build it in the copy with werk commands (or log files) inside the test.
* Servers: every server takes its port from `$WERK_PORT_FIRST..$WERK_PORT_LAST` (the product picks one itself: `werk serve` does;
  other servers you start, such as vite, must pick from that range too). Never fix a port. Other binders run at the same time.
* Never use a fixed name in `/tmp`, never use a `werk` from PATH, never use a script left behind by an earlier run. Start this checkout's
  own command line: `bun "$CLI" <args>` (lib.sh sets `CLI`, `ROOT`, and `BUN_OPTIONS` with the tsconfig override that makes the
  `@werk/*` imports resolve to this checkout; the override makes bun print one harmless "Internal error: directory mismatch" line on
  stderr, `w` in lib.sh filters it). Any `bun` child you start inherits `BUN_OPTIONS`.
* Every scratch project must be a git repository (`git init`) before the first command; the base copy already is one.
* A werk command in a project starts a background core server there (its lock is `.werk/core.json` with pid and port); a later
  `werk serve` in the same folder refuses while it lives. lib.sh `serve_bg <log> [args]` stops it first, then starts `werk serve` in the
  background and sets PORT. HTTP API: look in `core/program/src/web.ts`, `core.ts`, `client/src/server/`, `headless/`.
* lib.sh unsets every `WERK_*` variable of your environment except the port range and WERK_BASE (the session has WERK_ROLE=binder and
  WERK_DEV=1, which a test must not inherit). Set what a test needs explicitly.
* Fake agent: `testing/fake-agent/` (`bin/claude`, scripts via `WERK_FAKE_SCRIPT` + a role setting; read `src/script.ts`, `src/run.ts`
  and how `core/program/src/agent-launch.ts`, `adapters/harness-claude-code` use them). Put `$FAKE_BIN` first on PATH and set the script
  env in the environment of the `werk serve` process. Existing product unit tests (`*.test.ts` next to the code, e.g.
  `core/program/src/run-testkit.ts`, `testkit.ts`) show how the product itself scripts the fake agent; read them for the wire formats
  but your test must drive the real command line / HTTP server / browser, not import internals when a user-level path exists.
* Older files in `.werk-heldout/` (b_*, t*_*, h_*, ...) were written for other steps or other layouts (some refer to
  `server/cli/main.ts`, which does not exist here). Do not rely on them; do not run them.
* Use only machine-local things; no network beyond 127.0.0.1.
* Other helpers run in parallel on the same machine: keep CPU use modest, do not run `make check`/the whole unit suite.

## Report
Write `.werk-heldout/s2/res_<group>.json`: a JSON array of `{"id","command","result","detail"}` (command is null for binder-error;
result is "pass" | "fail" | "binder-error"; detail says what the test did and what it saw, 1-3 sentences). Your final answer is the same
JSON array only (no prose). Run every command once more at the end to confirm the recorded result.
