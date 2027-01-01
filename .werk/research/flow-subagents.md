# Subagents in the Flow chats list

Topic t5. Built 2026-12-31.

## What the list shows

- One row for each `Agent` call of the assistant, and of its subagents. The row has a
  `subagent` mark, the topic, the description and the state (`running` or `done`).
- A row is named `assistant/<run>`. `src/subagent-runs.ts` makes the runs.
- `running` comes from the background task list of the live agent. A task is matched to a
  run by its description, because werk keeps no task id for a call.
- A nested run with lines is `running` while its parent runs and writes nothing after it.
- New lines: the server watches `subagents.jsonl` and sends a `subagents` event.
  The panel then reads the lines after its last one. The page does not poll.

## Real records at build time: 102 runs, 43 with a log

| Runs | Why there is no log |
| --- | --- |
| 49 | The run is older than `subagents.jsonl` (first line 2026-12-26 23:10 UTC). 12 of these are nested. |
| 10 | Nested runs that a subagent started in the background. The CLI sends werk none of their lines. |
| 0 | Lost at a server restart. The file stays. A restart stops a running subagent, and its row shows `done`. |

## Choice for the owner

Claude Code keeps its own transcript of each subagent under `~/.claude/projects/`. It
could fill the 59 empty logs for about 30 days. werk does not read it: the format is not
documented. See `.werk/research/subagent-logs.md`.

## Not done

- No link from an `Agent` call line in the chat to the run.
- A subagent that waits for a permission shows `running`, not `waiting`.
- Subagents of normal tabs have no rows. Their lines stay in the chat log.

## Checks

- `make typecheck`, `make lint`: pass.
- Unit suite in a copy: 2694 pass, 3 fail. Two failures need `.werk/log.jsonl`, and they
  pass with it. `no test sets a time limit of its own` fails on `src/run.test.ts:272`,
  which this change does not touch.
- Coverage gate: 102 of 102 pure files at 90% or more.
- Browser tests: 81 pass. After the last page fixes, 18 related ones pass again.
- Hot reload from the old code to the new code works with no restart.

## The red line beside a run of calls

- Cause: a run with one failed call got a red line along its full height.
- Now: the line is red only while the run is closed. Open, only the failed call is red.
  This holds in the chat pane and in the Flow panel.
- The run's header is correct by `#chat-tool-collapse`: the latest call and the count.
  `SubagentHandback` is the call that sends the final report.
- Found, not changed: results of parallel calls show under the last call. werk keeps no
  call id on a result line. The log also lacks the text of the final report.
- `e2e/assistant.e2e.ts:150` and `chat-pane-refused` fail at times, also without this change.
