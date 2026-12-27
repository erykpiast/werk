# Where the user reads subagent logs

Topic t5, items 4 and 5. Checked with Claude Code 2.1.355 on the uncommitted working tree.

## Recommendation

Use pills for the runs that are active now. Use a run list for history and search.
Both open the same read-only log panel on the map side. Do not add agent tabs.

1. Pills (mockup C) replace the comma list above the composer.
2. A click on a pill opens the log panel from mockup A, not the sheet from mockup C.
   The sheet covers the chat. The panel keeps the chat visible.
3. The run list gets its own view, `Agents`, with keyword search and topic filters.
4. The `Agent` call line and the late result line in the chat link to the same panel.

The user proposed a table under `Flow`. That changes a decided card. #ui-flow gives Flow
to map cards, and it sends runs and conversations to Measure (#ui-measure). A separate
view changes neither card. A table under Flow is possible if the user accepts that change.

## What is possible (verified)

### Sources

| Source | What it holds | Live | After the session ends |
| --- | --- | --- | --- |
| `~/.claude/projects/<cwd>/<session>/subagents/agent-<id>.jsonl` | prompt, text, tool calls, results, time, usage | yes | yes |
| `agent-<id>.meta.json`, beside it | description, type, model, call id, parent agent, depth, `finished` | yes | yes |
| stream output of the agent that werk runs | subagent messages and task events | yes | no, unless werk stores it |
| `/tmp/claude-<uid>/.../tasks/<id>.output` | a symbolic link to the transcript | yes | `/tmp` is temporary |
| `.werk/conversations/<name>/chat.jsonl` | leaked tool lines, with no agent name | yes | yes |

- **Live read.** The transcript of one running agent (this research) was 0.1 s old at the read.
- **After the session.** Files from 2026-12-15, the oldest here, are still on disk.
- **Retention.** Claude Code deletes transcripts after `cleanupPeriodDays`, 30 days by
  default. The text is in the installed program. The user settings file does not set it.
- **No thinking text.** 1466 thinking blocks on disk are all empty. The stream is the same.
  A log shows the prompt, text, tool calls, results and the final report.
- **werk already reads these files.** The cost code reads the `subagents` folder.

### Stream events

A probe ran one Haiku agent with one background subagent, and recorded the stream.

| Event | Fields that a view needs |
| --- | --- |
| `assistant`, `user` of a subagent | `parent_tool_use_id`, `agent_id`, `subagent_type`, `task_description` |
| `task_started` | `task_id`, `tool_use_id`, `description`, `prompt`, `spawn_depth`, `task_type` |
| `task_progress` | `total_tokens`, `tool_uses`, `duration_ms`, `last_tool_name`, a text such as `Running Echo step-one` |
| `task_notification` | `status`, `output_file`, `summary` |
| `background_tasks_changed` | the full list, with `task_type` `local_agent` for a subagent |

- `task_id`, `agent_id` and the file name are the same value.
- A subagent sends no partial `stream_event`. The log grows one block at a time, not one token.

### The leak (item 1) and this view use the same events

- 648 of 683 tool lines in the assistant chat log belong to subagents.
- werk does not read `parent_tool_use_id` today.
- Route these events to the run log. Do not only drop them.
- Shell commands of subagents also make `task_notification` events. Commands of this
  research show in the assistant chat as `◀ <description>` lines. The log had 181 late
  lines, and 11 had a topic. The leak fix must filter these too.
- Pills must show only `local_agent` tasks. Show shell tasks as a number.

### Size

| Scope | Runs | Size on disk |
| --- | --- | --- |
| this assistant session, one day | 17 | 31 MB |
| this checkout, since 2026-12-15 | 88 | 121 MB |
| all werk folders, since 2026-12-15 | about 265 | 263 MB |

One run has a median of 0.8 to 0.9 MB, and a maximum of 4.2 MB. Only about 1/5 of the bytes
are message content. A full parse and keyword search of 121 MB took 0.35 s in Python.
An index for search is not necessary. An index of titles from the meta files took 0.01 s.
The panel must load a long log in pages.

### How a run maps to a topic

1. The assistant starts each `description` with `[tN]`. 14 of 17 runs have it.
2. The other 3 are nested runs. They take the topic of `parentAgentId`.
3. The slug comes from the `topic` field of the chat log. The meta file has the number only.
4. A run from a normal tab has no topic. Group it by conversation and card.

The topic number is per conversation. A filter across conversations needs both values.

## Data design

1. Read the log content from the Claude Code transcript. It is complete, it includes
   nested runs, and it shows runs from before this feature.
2. Read the live state from the stream events that werk already receives.
3. Write one small record per run in `.werk`: id, conversation, session, topic, card,
   title, type, start, end, status, tools, tokens. The list then survives the 30 days.
4. Show `running` only when the conversation has a live agent and its last task list
   holds the id. Else a killed agent looks active for all time. `finished` in the meta
   file is not documented. Use it only for old runs.

Three limits:

- The transcript format is not documented. A new Claude Code version can change it.
- The record needs the conversation id from werk. 3 of 14 sessions with subagents here
  are not named by a conversation session file.
- Some runs are in `subagents/workflows/`. Read the folder with all its subfolders.

A log holds raw command output, which can include secrets. Serve it on the local server only.

## Three designs

| | A: run table and panel | B: read-only tabs | C: pills and sheet |
| --- | --- | --- | --- |
| Shows active runs at a glance | no, open the view | yes | yes |
| Finds old runs | yes | no, only open tabs | yes, in a narrow list |
| Keyword search and topic filter | both | none | search in the list |
| Width to read a log | about 560 px | about 400 px | about 400 px |
| Chat while you read | visible | replaced | composer only |
| With many runs | the table scrolls | labels are cut at 4 tabs | 2 rows, then `+N` |
| Cards that change | a new view, or #ui-flow | #chat-tabs-strip, #chat-tabs-park | #chat-background-agents |

### A: run table and log panel

`subagent-logs/a-flow-table/list.png` and `log.png`. The mockup puts the table in `Flow`.
The same table and panel work as an `Agents` view.

### B: read-only tabs in violet

`subagent-logs/b-agent-tabs/strip.png` and `log.png`. With 3 running tabs and 1 finished
tab at the default width, the labels read `t4 chai` and `t5 pe`, and the `main` tab is out
of view (`strip-wide.png` shows a wider pane). The assistant session started 5 runs at
one time. This design fails at that number.

### C: status line pills

`subagent-logs/c-status-pills/pills.png`, `log.png` and `list.png`.

## The status line (item 5)

Each pill can show these values. All come from verified events:

- topic colour and number
- title
- elapsed time, tool count and tokens
- the current step, from `task_progress`

A click opens the log. A finished pill can show a check mark for a short time. The late
result line keeps the link after that. A stop button on a pill is not verified.

## Build order

1. Send subagent events to a run record instead of the chat. Do this with the leak fix.
2. Add the log panel and the pills.
3. Add the `Agents` view with search and topic filters.

## Not verified

- Stream events of nested runs and workflow runs. The probe had one level.
- A request from werk that stops one subagent.
- What a fork of a session does with the subagent files.
- A werk restart while subagents run.
- The mockups use a data sample. Their status and time values are only examples.
