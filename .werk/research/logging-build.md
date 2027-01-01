# The journal in the prototype (Option A)

Next: restart `npm run dev`, then read `.werk/journal/journal.jsonl`.

Until the restart, the live server writes only command, request and reload lines. The running chat agents are old objects, so they write no full transcript.

## What is built

| Place under `.werk/journal/` | Holds |
|---|---|
| `journal.jsonl` | one line for each operation, pipeline move, process start and exit, request, restart and error |
| `chats/<name>.jsonl` | the full stream of one chat agent, with its subagents |
| `detail/<day>/` | each value over 2,000 characters, and the output of processes |
| `sessions/<id>/` | copies of the subagent transcripts of a pipeline session |
| `overwritten/` | an earlier transcript, kept before a session with the same name starts |

The code is in `src/journal.ts`, `src/journal-redact.ts`, `src/journal-process.ts`, `src/journal-cli.ts` and `src/journal-http.ts`.

Gaps from the audit that are now closed:

- A run that crashes writes `run.ended` with the cause. The server writes it for a run that was killed.
- A stop says who asked for it.
- Run output is appended, with times. A new start deletes nothing.
- A stopped or broken pass, session or check gets an end line in the pipeline log.
- The server records each request that changes something, each failed request, and errors with their stack.
- A run records its limits and its `WERK_` variables.
- Each agent session records its prompt. Chat agents record model and effort.
- Chat tool inputs and results are kept whole.
- Each started process records its exit, its signal and its cost, and keeps all of its `stderr`.
- A failed write prints a warning, is counted, and leaves a `journal.lost` line.

## What is not logged

- Status probes (`ps`, `lsof`, `du`, `sysctl`, the connection probe) and the browser `open` command.
- Read-only Git calls in the rework, replay, project, monitor and plan code.
- Server reads that work, and streamed text fragments.
- The end of a plan process or a server that gets `SIGKILL`.
- Secrets in an unknown form. werk removes only known key forms. Old transcripts under `.werk/runs/` stay as they are.

## Size

These are estimates from the current data. No data is deleted or rotated.

| Part | Growth |
|---|---|
| `journal.jsonl` | about 170 bytes for a line, so a few MB for each busy day |
| `chats/` | at most the size of the Claude Code session files: they grew by about 720 MB in 7 days |
| `detail/` | a second copy of each check output and process output |
| `.werk/runs/` | under 1% more, for the added time on each transcript line (today 2.6 GB of `.jsonl`) |

`.werk/` is 12 GB today. A size limit is a later decision.

## Cards that the design touches

| Card | Fact |
|---|---|
| `#prin-log-journal` (proposed) | The design agrees. One difference: the full chat transcript is a second file, because the chat log cuts results. |
| `#chat-log` | The card says "each tool call with its input". The tracked chat log still cuts both. The full copy is local. |
| `#chat-context-clear` | The card says a clear deletes nothing. The `/api/context/clear` route deletes the chat log. The page does not call it. I did not change it. |
| `#how-arch-streams` | No conflict: the card rejects one stream for features, and no program reads the journal. |
| `#ms-store-no-moves` | No conflict: the journal holds a pointer to each event, not a copy. |

## Minor decisions I took

- The journal folder holds its own `.gitignore` with `*`. The root `.gitignore` lists it too, and also `subagents.jsonl`.
- werk does not make a `.werk` folder to write the journal.
- Images stay whole in the transcripts.
- The diagram agents and the mark reviewer now use stream output, so their tool calls are kept.
- The cause of a crash (500 characters, secrets removed) goes into `board.jsonl`, which Git tracks.

I changed two existing tests on purpose: the diagram agent arguments, and the text of a stopped run.

## Checks

Results are from copies of the tree with these changes. The Flow work was still in progress.

| Check | Result |
|---|---|
| `make typecheck`, `make lint` | pass |
| Unit tests | 2724 pass, 1 fail |
| Coverage gate | pass, 104 pure files |
| End-to-end tests | 80 pass, 1 fail |

- The unit failure is `no test sets a time limit of its own` (`run.test.ts:272`). It also fails without these changes.
- The end-to-end failure is in `e2e/assistant.e2e.ts`. It also fails without these changes, and passed on a second run with them.
- A hot reload from the old code to the new code kept a test server alive.
- No check used a real agent. The stream output of the diagram agents and the mark reviewer is tested with a fake only.

## Rules for the map

These rules add detail to `#prin-log-journal`.

1. **werk writes one append-only journal, in time order, with a short timed line for each command, change, pipeline move, process start and exit, restart, error, and each server request that changes something or fails.**
   - Reason: after a failure, one file shows what happened first. Each line also names its process, run and agent.
   - Rejected: errors go only to the output of the program.
2. **The journal points to the file or log that holds the full content, and moves each long value into a file of its own.**
   - Reason: the journal stays small enough to read.
   - Rejected: every message and tool call goes into the one journal.
3. **werk keeps the prompt, model, effort, messages, tool calls and tool results of every agent and subagent whole, also where the shown chat cuts them.**
   - Reason: a cut input or result hides the cause of a failure.
   - Rejected: the files of the agent program are the only full copy, and that program deletes them.
4. **The journal and all full agent content stay in local files that version control cannot see, with known secret forms removed before each write.**
   - Reason: a repository can be public, and a tool result can hold a secret.
   - Rejected: version control tracks the journal as it tracks the pipeline log.
5. **Every run, pass, session, check and process that starts gets an end with its cause, and whoever finds a dead run writes the end for it.**
   - Reason: a start with no end does not say if the work failed, stopped or still runs. A stop also names who asked for it.
   - Rejected: none was weighed.
6. **werk never overwrites or deletes a record, and keeps the whole error output of each process it starts.**
   - Reason: the output of the last crash is the evidence, and a new start must not remove it.
   - Rejected: none was weighed.
7. **A failed journal write never stops the work, and werk says it at once and adds a line that counts the lost lines.**
   - Reason: the record serves the work, and a silent gap reads as "nothing happened".
   - Rejected: none was weighed.
8. **No part of werk computes its state from the journal.**
   - Reason: the journal can then change its lines or lose one without an effect on the product.
   - Rejected: one ordered stream that the features read (see `#how-arch-streams`).
