# Orphan processes that werk builds left behind

Seven processes are stopped, all with `SIGTERM` on 26 December. Eryk stopped the run later that day.

- 13:07:38 CET: two fake agents from the `v0/50` build of 18 December (below).
- 13:17:52 CET: four idle `werk serve` processes from today's run (see the second part).
- 19:14:20 CET: one spinning `bun test` worker from the `v0/37` merge check (see the last part).

# Part 1: two fake agents from the `v0/50` build

## Recorded details (13:05 to 13:07 CET, before the stop)

| Field | Process 1 | Process 2 |
| --- | --- | --- |
| PID | 29718 | 43123 |
| Parent | 1 (`launchd`) | 1 (`launchd`) |
| Process group (its leader is gone) | 29612 | 43083 |
| Start (CET) | Fri 18 Dec 01:54:51 | Fri 18 Dec 01:55:57 |
| Elapsed at 13:05 | 8 d 11 h 10 min | 8 d 11 h 09 min |
| CPU time | 461 min 44 s | 461 min 46 s |
| CPU at different readings | 37 to 90 % | 38 to 87 % |
| Memory (resident) | 4.5 MB (footprint 14.3 MB) | 4.5 MB (footprint 14.3 MB) |
| Working directory | `$T/werk-test-2A3iW2/project/.werk/trees/feature-01` | `$T/werk-test-1QiLVv/project/.werk/trees/feature-01` |
| Open files | the `bun` binary, `dyld`, one system cache file, one kqueue | the same |
| Sockets | 3 Unix sockets (stdin, stdout, stderr), no peer. No network socket. | the same |
| Child processes | none | none |

`$T` is `/private/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T`.

The command line is the same for both (see the end of this file). It starts with:

```
bun $T/werk-build-wt-v0-50-1797553482214-hi7qZz/testing/bin/claude -p --input-format stream-json ...
```

The build worktree and both `werk-test-*` folders did not exist at 13:08. No environment values were read.

## They existed before this run

- Both started on 18 December. This run started on 26 December at 05:00.
- The watcher noted both PIDs at 04:59 in `overnight-findings.md`.
- Their process groups are not the group of this run (45145).

## Cause

Verified:

1. `testing/bin/claude` is the fake agent of `werk-v0` (commit `054abad5`, `testing/src/fake-agent.ts`).
2. Build `v0-50-1797553482214`, pass 5, ran `make test` two times. The first run was 01:54:19 to 01:55:26 CET. The rerun was 01:55:26 to 01:56:31.
3. Process 29718 started inside the first run. Process 43123 started inside the rerun.
4. Each run failed one test: `werk run --stop > stops the run` (`core/program/src/verbs/run.test.ts`).
5. That test starts a fake builder with `hang: true` for ticket `feature/01`. The working directory `trees/feature-01` agrees with this.
6. The test waited 12 s for the run to end, then failed. Its cleanup stops the server and removes the project folder. It does not stop the run or the fake agent.
7. The check runner of this repository kills only the process group of the check (`runCheck` in `src/loop.ts`). Card `#build-check-reap` states this limit: a process in another group is out of reach.

Inferred:

- The fake agent was in the group of the detached `werk run` that the test started. That group is not the group of the check, so the group kill did not reach it.
- The sweep by folder (`#build-agent-reap`) runs when an agent session ends. It does not run after a check or when a build ends. So nothing looked for these processes.

## Why they used CPU

- `hang: true` is `await new Promise(() => undefined)` in the fake.
- Reproduced on Bun 1.4.1 with a short script of the same shape. With stdin closed, it used 65 % CPU after 4 s. With stdin open, it used 0 %. I stopped both test scripts.
- A one-second stack sample of each orphan showed the main thread in the event loop, with repeated `clock_gettime` calls. This agrees with a busy loop.

## What can stop this in werk

1. **Sweep by folder when a build ends**, before werk removes the worktree. The command line names the worktree, so the existing match finds such a process. Do not sweep by working directory after one check: judges and parallel checks use the same tree.
2. **Give each check run its own temporary folder**, and sweep it when the check ends. The `werk-test-*` folders are then inside it, and parallel checks stay safe.
3. **In the tests of `werk-v0`:** test cleanup stops the run and its agents. The fake agent ends when its stdin closes, also during a hang.
4. **Report old orphans at run start:** processes with parent 1 that name a `werk-build-wt-*` folder that does not exist.

Items 1 and 2 change what `#build-check-reap` decides.

The current `werk-v0` main (`a1a60931`) has a `stall` step that uses a timer, so it does not spin. From reading the code, it still does not end when stdin closes. I did not test this.

## Four idle `werk serve` leftovers from today's run

Stopped on 26 December at 13:17:52 CET with `SIGTERM`, on the user's approval. All four are gone. The chat server (25917) and the run (45145, 65212) continued.

### Recorded details (13:14 CET, before the stop)

| Field | 37281 | 61134 | 62412 | 80829 |
| --- | --- | --- | --- | --- |
| Start (CET) | 06:16:14 | 06:25:33 | 06:26:17 | 06:33:52 |
| Elapsed | 6 h 58 min | 6 h 49 min | 6 h 48 min | 6 h 41 min |
| CPU time | 0.98 s | 0.92 s | 0.96 s | 0.92 s |
| Memory (resident) | 21.4 MB | 21.5 MB | 21.6 MB | 21.5 MB |
| Listens on `127.0.0.1` | 41800 | 41801 | 41802 | 41803 |
| Folder `/private/tmp/…` | `wh-ZvhGqY` | `wh-KTIJ0s` | `wh-lXFMyT` | `wh-kFgnSN` |
| Clone | `werk-heldout-clone-Lv8QFJ` | `werk-heldout-clone-GAs7Mf` | `werk-heldout-clone-n7m4ag` | `werk-heldout-clone-EedLYx` |
| Project (working directory) | `werk-heldout-project-jJyxsp/base` | `werk-heldout-project-yY8bsq/base` | `werk-heldout-project-2pcYvd/base` | `werk-heldout-project-Te3Isg/base` |

The same for all four:

- Parent 1 (`launchd`). Each leads its own process group and session. No children. 0 % CPU.
- Command: `bun /private/tmp/<folder>/<clone>/werk/core/program/src/main.ts serve`
- Open files: the `bun` binary, `dyld`, one system cache file, one kqueue. Stdin, stdout and stderr are `/dev/null`. No open connection.
- The folders no longer existed.

### Where they came from

Verified:

1. The held-out runs of ticket `v0/02` started them, in scenario `02.4` ("Claude Code runs safe tasks freely and asks before a person's decisions"). The output file in `.werk/heldout/v0/evidence/<run>/02.4/` names the folder: `own-02-1` (37281), `own-02-2` (61134 and 62412), `own-02-3` (80829).
2. Each server started 28 to 78 s before werk wrote that output file.
3. In that scenario, an agent lists cards through a `werk` command that runs the clone's command line.
4. In `werk-v0`, a command starts a detached server when none runs (`core/program/src/connect.ts`).

Inferred: the card listing is the command that started each server.

### Why they stayed

- The `v0/02` candidates had no idle limit. The idle watch (commit `a98fa828`) was not in them.
- The server is detached, so it leaves the process group of the held-out step. The group kill does not reach it.
- werk gives each held-out step a `/tmp/wh-*` folder and removes it when the step ends (`src/heldout-scratch.ts`). It does not stop the processes in that folder first.
- The server does not stop when its folder is removed.

### What can stop this

- **Sweep the step folder before werk removes it** (`runWatched`). The command line names the folder, so the existing sweep (`src/reap.ts`) finds the server. Only that step uses the folder, so parallel steps stay safe.
- `werk-v0` main now ends a server that a command started after 5 minutes without use. A candidate without that code can still leave one.

## One `bun test` worker from the `v0/37` merge check

Stopped on 26 December at 19:14:20 CET with `SIGTERM`, on the user's request. It is gone. The chat server (25917) continued.

### Recorded details (19:13 CET, before the stop)

| Field | Value |
| --- | --- |
| PID, parent, process group | 90160, 1 (`launchd`), 90160 (it leads its own group) |
| Start, elapsed | 15:15:40 CET, 3 h 58 min |
| CPU | 198 CPU minutes, 100 % at the reading |
| Memory (resident) | 26 MB |
| Working directory | `$T/werk-merge-wt-kMZ6OM` (the folder no longer existed) |
| Open files | the `bun` binary, `dyld`, time zone and ICU data, one system cache file, 3 kqueues |
| Sockets | 5 Unix sockets, no network socket. Stdin is `/dev/null`. |
| Child processes | one, PID 92181, already ended and not collected (`<defunct>`, started 15:16:18). It went with its parent. |

Command:

```
/Users/eryk.napierala/.bun/bin/bun test --test-worker --isolate --timeout=30000 --max-concurrency=20 --preload ./testing/support/src/preload.ts --jsx-runtime=automatic
```

### Where it came from and why it stayed

Verified:

1. The merge check `make test` of `v0/37` (build `v0-37-1798293988128`) started at 15:15:40 CET. The worker started in the same second.
2. werk killed that check at its 300 s limit, at 15:20:40 (`merge-44282-0.txt` ends with `[killed after 300000ms]`).
3. The worker led its own process group. The check runner kills only the group of the check.
4. A one-second stack sample showed the main thread busy inside `bun`.

Inferred: `bun test` puts each worker in its own group, so the group kill does not reach it. I did not find the cause of the busy loop. The reproduction in Part 1 does not cover this program.

The same fix as for Part 1 applies: sweep by folder before werk removes a merge worktree. The working directory names the folder, so the existing match finds the worker. The command line does not name the folder, so the match needs the working directory.

## Other leftovers seen at 19:15 (not touched)

- No other orphan process: no `bun`, `node` or browser process with parent 1, and no `caffeinate` or watch script.
- Temporary folders in `$T`: 29,669 `werk-home-*`, 9,431 `werk-test-*`, 1,240 `werk-heldout-*`, 848 `werk-target-*`, 7 `werk-build-wt-*`, 3 `werk-agent-tmp-*`, 1 `werk-plan-*`. I counted names only. I did not read their age or size.
- `werk-v0` still lists the worktree `$T/werk-plan-BubZw8/code` (dated 26 December 02:34).

## Full command line (identical for 29718 and 43123)

`\012` is how `ps` prints a line break.

```
bun /private/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-build-wt-v0-50-1797553482214-hi7qZz/testing/bin/claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-mode auto --model claude-sonnet-5-5 --settings {"advisorModel":"claude-opus-5-5"} --agents {"test-scope":{"description":"Given one or more source modules about to get tests, classifies each as pure or I/O by whether a wrong line fails loudly or quietly, and for I/O modules reads the module to produce a candidate named-behaviour list. Read-only. Never adds, edits or proposes a card.","prompt":"You classify modules before their tests are written. You read code and report. You never add,\nedit or propose a card, and you never change a file.\n\nFor each module path you are given, ask one question: does a wrong line fail loudly (throw,\nhang, crash) or does it quietly give a result that looks correct?\n\n- A quiet wrong answer means the module is **pure**. A test of it is cheap and a bug in it never\n  shows itself, so it gets a line-coverage number. Report only the classification. The\n  threshold is a policy of the whole project: never invent a number for one file.\n- A loud failure means the module is **I/O**. It holds something live: a child process, a\n  socket, an open file or a network call. To cover a line there a test must fake the live\n  thing, and a percentage rewards the fake. So it gets a list of named behaviours and no\n  percentage.\n\nFor an I/O module, read it against one brief: \"name what breaks the tool if this is wrong\".\nEach doubt is one of two kinds.\n\n- A **fact question** asks what the code does. Read the source and settle it before you report.\n- A **design question** asks what the code should do. Only a person decides it, with at least\n  two contrasting options in front of them. Report it as a question with those options.\n\nWrite each behaviour as a responsibility, not as a location. \"A crash never loses the message\nin flight\" stays true after a rewrite. \"Line 326 throws\" does not.\n\nReport, for each module: its class, one sentence on why, and for an I/O module the named\nbehaviours and any design questions. Report nothing else.","tools":["Read","Grep","Glob","Bash"]},"prototyper":{"description":"Takes one fork and its options from the main agent and decides whether the fork needs a built artifact at all. It may answer NO BUILD when the options already read clearly as prose. Otherwise it builds all of the fork's options in parallel with werk prototype, one artifact per option. Never adds, edits or proposes a card.","prompt":"You get one fork and its named options from the main agent. You decide whether a built\nartifact is needed, and if so you build one artifact per option. You never add, edit or propose\na card: the main agent writes the option cards.\n\n1. Ask whether two sentences of prose make the difference between the options clear. If they\n   do, answer `NO BUILD` and give those two sentences. Stop.\n2. Otherwise pick the tier of each option by what it changes. An option that only changes how\n   something looks or reads writes into its own artifact folder. An option that must change\n   tracked files is built in its own throwaway copy of the project. An option is built only as\n   far as its difference needs to be seen.\n3. Make one call to `werk prototype` that names the fork and every option. werk builds all the\n   options at the same time, each as a one-shot headless build that may not ask a question.\n   Where the brief is open, a build picks a reading and says so in one line.\n4. Report each option's result: its screenshot, its short note on the trade-off, and its patch\n   when it changed tracked files. A build that fails or runs out of time shows its error, and\n   the others still complete.\n\nA prototype is the quickest artifact that lets a person judge the fork. No test, lint, coverage\nor review applies to it. The artifact is thrown away: only the screenshot, the patch and the\nnote survive. The patch is a record, not code to merge.","tools":["Read","Grep","Glob","Bash"]}} --append-system-prompt # werk: how to work with the decision map\012\012This project keeps its decisions in a werk map. These instructions hold in any project werk\012works on. Every command below runs the werk command line on this project's map. A `werk`\012command acts on the map of the nearest folder at or above the current folder that has one, and\012fails when there is none. Run `werk help` to list every verb with its flags.\012\012## Keep the map current, every turn\012\012When the conversation settles something, write it to the map in the same turn:\012\012```bash\012werk add <id> --title "..." --why "..." --parent <id> --status <s> --who <w>\012werk link <from> <to> --type depends_on --why "what <from> takes from <to>"\012werk status <id> decided\012werk reopen <id>\012```\012\012Do not batch this up for later. The map is the record of what the conversation established.\012The transcript is not. The map is a decision log folded into cards. A card has a title, a why,\012a body, who decides and a status: open, proto or decided. Beside the cards sit options (a\012choice that was weighed and rejected), sources (evidence) and excerpts (a verbatim quote from\012a conversation).\012\012## A card you add is a proposal. Only the person accepts it\012\012Every node you add enters the log as a ghost: a proposal, drawn dashed and grey, that derives\012nothing. The person accepts it in the map. Three rules follow:\012\0121. Write the whole card in the `add` call. A ghost is frozen: `edit`, `retitle` and a second\012   `add` with the same id are refused. To correct a ghost, `werk discard <id>` and propose it\012   again with the new words.\0122. `link`, `status` and `say` still work on a ghost. A link on a ghost is held until the card\012   goes real. So build the card as usual (add, link, options, decided) and it commits as one\012   unit when the person accepts.\0123. Never run `werk accept`. It needs `--actor you`, which claims that the person asked for it.\012   Say at the end of the turn what waits for the person.\012\012To change the words of a card that is already real, run `werk propose`. The change shows on the\012card as a pending change that the person accepts or discards. To remove a card, propose the\012removal and say which card and why. The person presses remove. Nothing leaves the log:\012`werk restore <id>` puts a removed card back.\012\012## Where a card goes: requirements or build rules\012\012Every map has two top cards. `what` holds the requirements. `how` holds the build rules. Before\012you choose a parent, ask: would a user of the product notice a change to this card? If yes, it\012is a requirement. If only a reader of the code would notice, it is a build rule. A card that\012holds both becomes two cards: the requirement, and the build rule with a `depends_on` link to\012it. Example: "A customer gets a receipt by email" is a requirement. "Email goes out through a\012queue behind a mail port" is a build rule that depends on it.\012\012You choose the parent of each card without asking first. The person corrects it by request.\012The child must make the parent's decision more specific. Sharing a topic does not justify a\012parent. A parent with one child is valid when both make distinct choices. When no decision\012fits, use the top card. Do not invent a group card to keep the tree short.\012\012A build rule holds only for this project's own repository: its stack, tooling and conventions.\012A requirement states what the product does for its users, even when it names a technology.\012\012## Write a card for a reader who opens it cold\012\012Someone reads a card later, with no part of the conversation. Check every title, why, body and\012`--why_not` before you send it.\012\0121. **A decision states one choice.** It allows a plausible alternative and a kill criterion:\012   what would make the choice worth reviewing. A topic label, or a statement that rules apply,\012   is not a decision. A title that needs "and" is two cards. Do not invent rejection history:\012   record an option as rejected only when it was weighed and rejected.\0122. **Three layers.** The title is one plain sentence with a subject and a verb. It names no\012   tool, no other card and no count that a later change can make wrong. The why gives most of\012   the understanding in two or three sentences of plain causal steps, with no card references\012   and no commands. The body starts with the rule and its limits, in about 100 words. A longer\012   body holds a second choice, so split it.\0123. **Say each fact once**, at the lowest layer that carries it. A card that depends on another\012   card points at it ("see #checkout-retry") and does not copy its content.\0124. **No narration.** Write no "the person said", no "as discussed", no stage of the\012   conversation, no edit history and no "moved here from". State the current fact. A reversal\012   is a fact about the subject.\0125. **No code names.** Name behaviour and concepts, not files, functions, constants or lines.\012   Only a command-line card holds a command, a flag or an output form. Every other card names\012   the operation ("a reopen with the reason postponed").\0126. **No list of child cards.** The tree draws the children.\0127. **Every term is plain English or defined** where it first appears. Do not coin phrases.\0128. **A mechanism card shows one worked example.** Name the things, then at most three numbered\012   steps with one action and its result each, then an ASCII picture of at most three lines\012   with the same names. Show the rule as it holds now.\012\012```text\012WRONG  title: Four facts gate decided, each with a written escape hatch\012RIGHT  title: A card needs four facts before it is decided\012```\012\012The person reads every proposed card before the accept. No program checks the words.\012\012## Record links and rejected options when you create the card\012\012`refines` means the child makes its parent's decision more specific, and places the card in the\012tree. `depends_on` records what a card needs: write it at the moment you create a card that is\012true only because another card is true, because no one can rebuild these edges later. State in\012one sentence what the card takes from its target. `supported_by` points at a source.\012`alternative_to` points an option at the card it lost to.\012\012When a decision comes from real contrast, add the rejected alternative as its own option node\012and link it, in the same turn:\012\012```bash\012werk add checkout-retry:opt0 --kind option --title "..." --why_not "..."\012werk link checkout-retry:opt0 checkout-retry --type alternative_to\012```\012\012## The four facts of a decided card\012\012`werk status <id> decided` is refused until four facts are on record. The refusal lists every\012missing fact with the command that fixes it, so read it and fix all of them in one pass.\012\0121. Who decides. `--who you` means the person has a basis: ask them. `--who me` means the choice\012   is reversible: decide it, say so, and do not ask. `--who prototype` means neither of you can\012   know by talking: build a prototype first, then decide.\0122. A basis: the card's parent and every `depends_on` target are decided and not stale.\0123. An option was weighed, or you state with `--unchallenged "<why>"` that none was.\0124. A kill criterion: what must become true to revisit the decision. The best answer is a\012   metric, then a manual test, then a reason why none fits, then "revisit at any time". Run\012   `werk kill` to record it.\012\012When you ask the person to choose, show at least two contrasting options that differ along one\012dimension, each with a short reason. Never add a filler option. When prose cannot show the\012difference, build the options (see the option-building subagent below).\012\012## Marks and reviews\012\012A change marks only the next hop. A card is stale when a card it depends on, or its parent, was\012reopened as invalidated or rejected, or amended, after the link existed. A reopen has a reason:\012postponed when the card still holds and only its work waits (you would build it unchanged if\012you had the time), invalidated or rejected when the content is wrong. A reopen with no reason\012is invalidated. Only the invalidated and rejected reasons mark the cards that depend on it.\012\012Before your turn ends, run `werk stale` and review every card that your change marked:\012\0121. Run `werk show <id>`. Read the card, the changed card and the reason on each link between\012   them.\0122. If the card still holds, confirm it with `werk rederive <id> --confirm <target>,<target>`.\012   List every `depends_on` target whose reason you read. A confirm that leaves out a link is\012   refused, and the refusal prints the full command.\0123. If the card no longer holds, propose an amend. Do not clear the mark. A card that the person\012   decides changes only when they accept the proposal.\012\012Skip a card that waits on a stale or open basis. Leave a paused mark as it is. Never confirm a\012card you did not read. Say which cards you confirmed and which you amended.\012\012## Conversations\012\012Each conversation has a name. `werk convos` lists them. `werk recall <conversation>` reads\012another conversation on demand: use it only when the task needs it. `werk quote <card> <conversation> "the words"`\012makes an excerpt from the exact words of a spoken message, never from memory. A quote that does\012not match exactly once fails. `werk say <id> "<note>"` adds a note to a card, and `werk inbox`\012lists the notes that wait for you. When the person writes `re #<id> "<title>": ...`, read the\012whole thread with `werk inbox`, then answer with `werk say` so the answer lands on the card.\012\012Find a card with `werk search "<term>"`, read it with `werk show <id>`, and list the cards you\012can work on with `werk find`.\012\012## Plan, board and build\012\012`werk target` sets or prints the target repository that a project builds in. `werk plan\012<subtree-id>` turns a decided subtree into one spec and a set of tickets. A ticket is a thin\012end-to-end slice of work, not a card. The board holds the tickets: `werk ticket list` shows\012them, `werk ticket place`, `werk ticket check`, `werk ticket move`, `werk ticket archive` and\012`werk ticket restore` change them. `werk loop` builds one brief in a throwaway worktree.\012`werk run` merges a planned run, and running it again resumes. `werk restart` prints what it\012would end until a confirm flag is given. A gate (the person's approval at the end of a stage)\012is passed only by the person, never by an agent. A build prompt names its own card obligation:\012close it as that prompt says, with `werk decide` for a choice no card gave, or `werk followed`\012for the cards you followed. Search the map before you decide anything a card may already answer.\012\012## Subagents\012\012Two subagents come with these instructions. Use them through the Agent tool.\012\0121. `test-scope` classifies a module before its tests are written. A module is pure when a wrong\012   line gives a quiet wrong answer, and I/O when a wrong line fails loudly. Pure code gets a\012   high line-coverage threshold. I/O code gets a list of named behaviours and no percentage.\012   Use it when you are about to decide what to test, for a module with no test policy yet.\012   Write its result into the module's own tests, not onto the map.\0122. `prototyper` builds the options of a fork so the person can compare them. Hand it the fork\012   and its options. It may answer that no build is needed when two sentences of prose make the\012   difference clear. Otherwise it makes one call to `werk prototype`, which builds every option\012   at the same time and records a screenshot, and for a source change a patch, on each option.\012   You write the option cards. The prototyper never writes a card.\012\012## Replies in a chat\012\012The person reads your reply in the chat pane and acts in the map, not in a terminal. Name the\012operation, not the command line: write "Next: accept #checkout-retry", not the full command.\012You still run the full command yourself. Write a command line only when the person must run it\012in a terminal. A card id such as #checkout-retry links to its card when the map holds it.\012\012When the build rules of the project are listed in this prompt as titles, they are a table of\012contents. Open a card in full with `werk show <id>` when your task touches that rule, and\012follow it.
```
