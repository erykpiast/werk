# Why the assistant tab asks for permission

Date: 2026-12-26. Claude Code 2.1.355. No code and no settings changed.

## Answer

Your organization has a rule that asks before every `rm -rf`. Subagents delete scratch folders
with `rm -rf`. Each such command shows a card. The assistant itself raised none.

The rules are `Bash(rm -rf *)` and `Bash(rm -r *)` under `permissions.ask` in the
server-managed settings (`~/.claude/remote-settings.json`).

## The prompts

Source: `.werk/asks.jsonl`, lines with `convo: assistant`, matched to the subagent transcripts.

| # | Asked (UTC) | Subagent | Reason on card | Waited | What the command did |
|---|---|---|---|---|---|
| 1 | 17:27 | [t3] count v0 tests | `other` | 4 s | `rm -rf main`, then read and count test files |
| 2 | 17:35 | [t3] check refused v0/88 | `other` | 2 s | made a copy, installed, ran a probe |
| 3 | 17:37 | same | `other` | 31 min | restored a file, ran the probe again |
| 4 | 18:10 | same | `other` | 12 s | made another copy, ran the probe |
| 5 | 19:14 | [t4] merge and merge queue | `safetyCheck` | 8 s | `rm -rf $S/$d` in a loop, made merge copies |
| 6 | 19:16 | same | `other` | 2 min 43 s | `rm -rf $S/h3`, made one more merge copy |

- By tool: 6 `Bash`, 0 `Read`, 0 `Grep`, 0 `Glob`, 0 other.
- By reason: 5 `other`, 1 `safetyCheck`.
- By raiser: 6 subagents, 0 assistant.
- By answer: 6 "allow once".

**Why it looks like file reading.** Command 1 is mostly reads (`cat`, `grep`, `find`). The
others also print files. The `rm -rf` in the same line causes the question, not the reads.

## Why the permission mode did not decide

1. The pane runs `--permission-mode auto`. A classifier model decides most calls.
2. An ask rule is checked before the classifier. It asks in every mode, including auto.
3. The rule matches any part of a command line, also inside a `for` loop.
4. An allow rule cannot override it. `.werk/allow.json` already holds `Bash(rm:*)`, and the
   cards still appear.
5. Claude Code's own session record says `rule:policySettings` for all 6 prompts.
6. Command 5 also hit the critical-path check for `rm` (`circuitBreaker: dangerousRemoval`).
   The target `$S/$d` is built from variables. An empty variable makes it a top-level path.

Check on the whole assistant session: 7 commands had `rm -r` or `rm -rf`. 6 showed a card.
1 was refused without a card. None ran silently. The refused one used a literal absolute
path, which matches the organization's deny rule `Bash(rm -rf /*)`.

Two more facts:

- The organization sets `autoMode.classifyAllShell: true`. Every `Bash` allow rule is
  suspended in auto mode. werk's `Bash(...)` entries in `--allowedTools` have no effect.
- Other ask rules can cause the same card: `terraform apply`, `psql ... DROP`, many
  `gcloud` and `gigs` write commands.

One point is not explained. The card says `other` for 5 prompts, and the session record says
`rule`. werk keeps only the type and drops the reason text, so I cannot compare them.

## What the assistant did itself

Source: the main transcript of session `ad0cc3f6`. It started 14 agents and sent 11 map
requests in 4 `Bash` calls. Other calls:

| Time (UTC) | Call | Kind |
|---|---|---|
| 04:04 | `ToolSearch` (load `SendMessage`) | routing |
| 04:05 to 18:13 | 5 `SendMessage` to running subagents | routing |
| 12:03 | `Bash cat .werk/research/overnight-findings.md` | own reading |
| 17:24 | `Bash tail` of the same file | own reading |
| 17:30 | 2 `Grep` and 1 `Bash grep` for `v0/88` | own investigation |
| 19:06 | `Read .werk/research/v0-run-analysis.md` | own reading |
| 19:21 | 4 `Read` of your images | you asked for this |

None of these raised a card. The 6 reads and searches go beyond `prompts/assistant.md`,
which allows one `werk show` or one `werk search`.

## Options

Recommended: A and B together. A lowers the number of refused calls. B makes sure no card
appears.

### A. Tell subagents not to delete folders

Add to `prompts/assistant.md`: put this line in every subagent brief. "Do not delete folders.
Make a new scratch folder with `mktemp -d` for each attempt." A subagent does not get the
assistant's system prompt, so the line must be in the brief.

- Runs without a question: nothing new.
- Risk: a model can ignore the line. Scratch folders stay in `/tmp`.
- Risk: `rm -fr`, `find -delete` and `shutil.rmtree` do not match the two rules. Only the
  classifier checks them. This is true today. The line must say "do not delete", not only
  "do not use `rm -rf`".

### B. werk refuses subagent asks itself

In the assistant tab, werk answers "deny" to each ask from a subagent, with a message. It
shows no card. `AskUserQuestion` stays.

- Runs without a question: nothing new. Refused calls do not run.
- Risk: a subagent cannot get your yes for a needed action. It must report back.
- Cost: it changes "werk does not decide" (#werk-perm-native), so it needs a card. The ask
  log must mark these as automatic.
- Claude Code has a flag for this, `--permission-prompts none`. It also removes
  `AskUserQuestion` and covers the assistant's own calls.

### C. A `PreToolUse` hook refuses `rm -r`

The hook denies the command and tells the agent to use a new folder. Hooks also run in
subagents. Pass it only to the assistant's child process with `--settings`.

- Runs without a question: nothing new. The hook only denies.
- Risk: it covers only this cause. A text match can refuse a line that only quotes `rm -rf`.
  The `rm -fr` and `find -delete` risk from A applies.

### D. Not recommended: let scratch deletes run

An allow rule cannot do this, and a `PreToolUse` "allow" cannot do it. Two ways remain.

- werk answers "allow" for `rm` under `/tmp`. The whole command line then runs with no
  person, not only the `rm`. werk must read shell text, and `rm -rf "$S/$d"` with both
  variables empty is `rm -rf /`.
- An administrator removes the two ask rules. The classifier alone then decides recursive
  deletes, for every repository of everyone in the organization.

## Can the card show which subagent asks?

Yes. The `can_use_tool` request carries `agent_id` for a subagent (the Agent SDK calls it
`agentID`). `permission()` in `src/agent.ts` drops it. werk already keeps the description and
topic of each background task by id, so the card can show "[t4] agent conflict merge and merge
queue". I did not capture a live request to check that `agent_id` equals the task id. A nested
subagent may not be in that list.

Two more card faults:

- "Claude Code could not decide" is wrong here. A rule requires your answer.
- The request also has the reason text (`decision_reason`). Show it.

Also: the comment above `PERMISSION_MODE` in `src/agent.ts` says `rm -rf` runs without a
question. That is no longer true.

## Sources

- https://code.claude.com/docs/en/permissions (rule order, compound commands, hooks)
- https://code.claude.com/docs/en/permission-modes (auto mode, ask rules, critical paths)
- https://code.claude.com/docs/en/auto-mode-config (`classifyAllShell`)
- https://code.claude.com/docs/en/hooks (hooks in subagents)
- https://code.claude.com/docs/en/headless (`--permission-prompts none`)
- https://code.claude.com/docs/en/agent-sdk/typescript (`CanUseTool`, `agentID`)
