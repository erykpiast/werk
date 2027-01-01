# What the prototype and v0 do not log

Rule: log every operation, every pipeline transition, every agent message and every tool call, so that a person can read a failed run afterwards.

Date: 31 December. Prototype: the working tree of this folder, and its records of run `v0` under `.werk/`. v0: `werk-v0` at `6a4f17f6`, code only (it has no run records). I started no server, run or agent.

## Answer

- **Both fail the rule.** Both lose errors. An error that only goes to the console is not a record.
- **The prototype** keeps a run output file, but it has no times, and one kind of it is overwritten. Its chat log cuts tool calls.
- **v0** keeps better chat and step records. It has no run output file at all, and it never records agent thinking. The earlier claim "v0 has no run log" is correct.
- The card `#prin-log` states the rule. It is still a proposal. It is not in the map until you accept it.

A line in a file stays after a restart or a dead process. Console output and memory do not stay. Neither code base calls `fsync`, so a power loss can lose the last lines.

## Table

"Full" means on disk with no known gap. "Part" means on disk with a gap. "No" means not on disk.

| Event kind | Prototype | v0 |
|---|---|---|
| Map operations (successful) | Full. `log.jsonl`, in Git | Full. `log.jsonl`, in Git |
| Refused or failed operations | No. The caller sees them | No. The caller sees them |
| Server requests that change something | Part. Only their effect in a log. No request log | Part. The same |
| Server errors (HTTP 500) | No. Console, message with no stack | No. Console. Lost if a command started the server |
| Pipeline transitions | Part. `board.jsonl`, `pipeline.jsonl`. Some ends are missing | Part. Board log (in `.git/werk/`), `pipeline.jsonl`. No full commit ids |
| Run loop and worker errors, crashes | Part. `runs/run-<id>.log` or `board-spawn/*.err` | No. Console of the server only |
| Run narrative (what the loop does and why) | Part. Same files, no times | No file. Only what a step or board event holds |
| Agent messages, pipeline | Full for the main agent, with thinking. `runs/`, local | Part. Text only, no thinking. `transcripts/`, local |
| Agent messages, chat | Full text of the main agent. `conversations/`, in Git here | Full text of the main agent. `chats/`, local |
| Tool calls, pipeline (input and result) | Full. `runs/` | Full, with `ok`. `transcripts/` |
| Tool calls, chat | Part. Input is one line of 80 characters. Result is cut at 4,000 | Full input and result. No `ok` or error mark |
| Subagent activity | Part. Tool calls. No subagent text in build logs | Part. Tool calls only. Some background calls are dropped |
| Session prompt, model, effort | Part. Prompt only for build sessions. Model is in the transcript | No prompt, no model (the stale-card reviewer logs its prompt) |
| Checks | Full output, after the check ends | Full output, after the check ends |
| Merges and Git commands | Part. Result and commit. No Git command log | Part. Result and a short commit id in a move reason. No Git command log |
| Gate and person actions | Part. Accept, moves, gate pass, chat answers | Part. The same, with a better actor record |
| Costs | Part. Misses mark review, titles and samples. Diagram cost only when an agent gives it | Part. Sessions in `pipeline.jsonl`. Chat cost only as text in the chat log |
| Restarts and dead processes | Part. A dead build says `died`. No server start or stop | Part. The same |

## Gaps, worst first

### Prototype

The five worst:

1. **A dead run loop leaves no end and no cause.** `werk run` has no handler that writes `run.ended` after a crash (`src/run.ts`, `src/cli.ts` near line 2034). In your board log, the `run.started` of 29 December 17:32 UTC has no `run.ended`. All 6 `stopped` ends have no `detail`, so they do not say who stopped the run or why.
2. **The run output is weak.** `run-v0.log` has 3,249 lines and no line starts with a time. It appends all restarts into one file. The Build button writes `board-spawn/<id>.out` and `.err` with mode `w`, so the next start deletes the last crash (`src/board-routes.ts` lines 372 and 469).
3. **The server keeps nothing.** Requests, errors, starts, stops and hot reloads go to the terminal or nowhere (`src/server.ts` near line 575). Errors keep the message and lose the stack.
4. **Run settings are not recorded.** `run.started` holds the process id and the code version only. In run 9, a server restart dropped `--check-timeout 450` to 300 seconds, and no werk record shows it.
5. **The chat log cuts tool calls.** `label()` keeps one line of 80 characters of the input (`src/agent.ts` line 1426). 837 of 2,853 tool results in the assistant log are cut at 4,000 characters. The full copy is only in the files of Claude Code, which it deletes after 30 days by default. The card `#chat-log` says "each tool call with its input".

Also:

- 13 of 370 passes have a start and no end. A stopped or failed pass leaves the loop before it writes the end (`src/build.ts`).
- Held-out, plan, monitor and overseer sessions keep no prompt. Only build sessions write `*.prompt.md`.
- The `stderr` of a pipeline agent is kept only on a bad exit code, and only the last 2,000 characters.
- The diagram agents and the mark reviewer run with `--no-session-persistence`. They keep a result, and no tool calls.
- A permission question that ends with no answer is not in `asks.jsonl`. The `/api/context/clear` route deletes a chat log (the page does not call it).

### v0

The five worst:

1. **Errors have no file.** A worker crash goes to its `stderr`, then to `console.error` of the server (`pipeline/server/src/merge-runs.ts`). A server that a command starts has a `stderr` pipe that nobody reads after the start (`core/program/src/command-core.ts`). The run stays open with a dead process id.
2. **The run loop writes no narrative.** Warnings such as `run monitor: ...`, a failed digest and a failed move go only to `console.error` (`pipeline/worker/src/`).
3. **Agent thinking is never recorded, and the prompt is not recorded.** The runner drops `delta` events, which hold the thinking (`pipeline/agents/src/runner.ts`). The harness has no other thinking event. So you cannot see why an agent did something.
4. **A lost transcript line is silent.** The runner sets `logError` when a write fails. No worker reads it.
5. **Overseer classifier calls are not recorded.** Their `record` function does nothing (`runner.ts`, `classify`). The watched transcript gets their cost and the action taken. The question and the answer are lost.

Also:

- Step ends hold no full commit id. You cannot tell which code a pass or a check ran on.
- Model, effort, harness and the run budget are not in any record.
- Subagent text is dropped. Background subagent calls after the end of a turn are dropped (`adapters/harness-claude-code/src/index.ts`).
- The `stderr` of an agent that ends normally is dropped.
- A chat tool result has no success mark, so a failed call looks like a good one.

## Size and rotation

Neither code base rotates, limits or deletes any log.

**Prototype, measured:**

- `.werk/` is 12 GB. `runs/` is 5.7 GB: screenshots about 3 GB, `.jsonl` logs about 2.5 GB. `archive/` is 5.7 GB.
- `live.jsonl` files are 1.2 GB. They copy the session logs of the same folder.
- `pipeline.jsonl` is 4.4 MB and `board.jsonl` is 1.9 MB. Each board or map write reads the whole file.

**v0, from the code, not measured:**

- Each write to `pipeline.jsonl` or `log.jsonl` writes the whole file again (`adapters/log-store-file`).
- Each transcript line first reads and replays all of `pipeline.jsonl` (`running()` in `pipeline/logic/src/operations.ts`).
- It then reads the whole transcript file (`adapters/detail-files-local`). The cost grows with the square of the length. More logging on this path makes runs slower.

## Secrets and Git

No code removes secrets before it writes. Tool results go to the logs as they are.

**Prototype repository (public on GitHub).** Git tracks:

- `log.jsonl`, `board.jsonl`, `pipeline.jsonl`, `map-requests.jsonl`.
- 316 `conversations/*/chat.jsonl` files. They are pushed.
- `asks.jsonl`, `chat.jsonl` and `fold-times.jsonl`, although `.gitignore` names them. They were added earlier.
- The board logs and other records under `archive/`. The run transcripts are not tracked.

`conversations/assistant/subagents.jsonl` is new and not ignored, so the next `git add` of that folder adds it.

I searched the tracked `.werk/` files for common key forms. I found no Anthropic, GitHub, AWS or Slack key and no private key. I found:

- One string in the form of a Google key, in `conversations/chat-no-prompts-2/chat.jsonl` line 111. It is in a tool result that lists processes, so it looks like the key of another application. Check it.
- One work email address, and your home folder path 18,595 times.

**v0.** Its ignore file lets Git see only `log.jsonl` and `pipeline.jsonl`. Chats, transcripts, the board log and asks stay local. The repository has no remote. `pipeline.jsonl` does hold review findings and held-out step text.

## Proposal

Build it in v0.

### Option A (recommended): one journal, plus the detail files

```
core call ───┐
process start/exit/stderr ─┼─▶ .werk/journal.jsonl (local) ──refers to──▶ transcripts/ checks/ chats/
run loop notes ─┘
```

Keep the current logs. Add one local journal for everything that they do not hold. Write it at two places, so that no feature can forget it:

1. **Core call** (`core/interface`): one line for each command, with actor, session, time, and result, refusal or error with stack.
2. **Runner port** (`adapters/runner-local`): one line for each process start and exit, with arguments, code and signal. The parent sends `stderr` to a file, not to a pipe.

Then close the gaps in the transcripts:

3. Add the prompt, model, effort and thinking. Copy the subagent files of Claude Code at the end of a session.
4. Add the full commit id to each pass, check and merge end. Report `logError` in the journal.

Rules for every line: time, run, step and process id. Append only, with no rewrite of the file. Written during the work. Never tracked by Git. Known key forms removed before the write.

Trade-off: a reader uses two places, the journal and the detail files. The ids join them. The change is small, and it agrees with `#ms-store-detail`.

### Option B: one log for everything

Every message and tool call also goes into the one journal.

Trade-off: one file in time order answers every question. But it grows by gigabytes per run. The current v0 log store cannot hold it, because it rewrites the file on each write. It also contradicts `#ms-store-detail`.

### Decide with either option

- **How long to keep.** For example: keep the journal, keep transcripts of the last 10 runs, delete screenshots first.
- **Chat logs in the public repository.** Stop tracking them, or accept that every tool result is public.

Next: accept `#prin-log`, then choose option A or B.
