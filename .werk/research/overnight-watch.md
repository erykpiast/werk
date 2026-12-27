# Brief for the overnight watcher

State at 05:02 CET, 2026-12-26.

## 0. Read first

The run is live. It started from the map at 05:00 on `#v0`.

| Item | Value |
| --- | --- |
| Command | `werk plan v0 && werk run v0 --wait` |
| Process group | 45145 (`sh`), child 45146 (`plan`) |
| Parent | the server, pid 25917, port 4000 (`npm run dev`, `WERK_DEV=1`) |
| Output | `.werk/board-spawn/build-v0.out` and `.err` |
| Target | `/Users/eryk.napierala/Projects/werk-v0` |
| Findings | `.werk/research/overnight-findings.md` |

Do these things now:

1. Keep the Mac awake with a process that no agent session owns. See 3.1.
2. Do not copy the old watch script. Its loop check never fires. See 1.3.
3. Before you start `werk plan` or `werk run` from a chat session, remove the `WERK_*` variables. See 3.3.
4. Hold all edits under `src/` until the board log has `run.started`. See 3.4.

## 1. What the earlier watchers did

Transcripts are in `~/.claude/projects/-Users-eryk-napierala-conductor-workspaces-werk-iqaluit/`.

- **W1**: `82819055-….jsonl`, `#v0`, 17 Dec, approximately 12 hours.
- **W2**: `86b3912a-….jsonl`, run 7, 17 to 19 Dec.
- **F**: `b0954d14-….jsonl`, a second session with the same early history as W2.

Each watcher was a main chat session with a background shell script. The script ended on an event. The end of the script woke the agent.

### 1.1 What the user asked

- W1 line 369: "monitor the build and intervene if something goes wrong … keep it running with the lowest possible intervention".
- W2 line 5: do not intervene often. Step in if something fatal stops the pipeline, it hangs, or it goes in circles. Record the findings.

### 1.2 How often they checked

| Watcher | Script poll | Wake conditions | Source |
| --- | --- | --- | --- |
| W1 | 30 s | end or gate event, no `plan`/`run` process, or a time limit of 30 min to 2 h | W1 line 384, 491, 672 |
| W2 | 20 s | end or gate event, no new log line for 15 min, a loop, or 40 (later 150) new board events | W2 line 144, 708 |
| W2 idle script | 60 s | nothing builds, merges or is ready, or the run process is gone | W2 line 1153 |

### 1.3 How they found a stuck or looping run

- Stopped plan or run: an end event, or no process (W1 line 384).
- Hang: no board or pipeline line for 15 minutes (W2 line 77 proposed it; the user agreed at line 86).
- Circles: the same ticket fails 3 times with the same cause (W2 line 77).
- Stuck ticket: `werk ticket list --run v0` shows it in `blocked`, and the run log says `parked`.

**Defect.** The W2 script counts `ticket.cause` events by a `"ticket"` field. The event has an `id` field. Run 7 has 95 of these events in `.werk/archive/run-7/board.jsonl`, so the loop check could not match them.

### 1.4 How they unstuck the run

| Problem | Action | Source | Fixed in code since |
| --- | --- | --- | --- |
| Plan writer silent for 60 s | Start the plan again with `--silence 300` | W1 lines 438-475 | No change to the 60 s default |
| Plan writer hit its time limit | Longer `--timeout`, then `werk ticket check`, `werk ticket place`, `werk run` | W1 lines 537-626 | Limit is at most 900 s now |
| 6 tickets too large, plan exit 1 | Copy the tickets, shorten them, check, place, run | run-7 findings F1 | Yes |
| A test wrote lines into the board log, run crashed | Copy `board.jsonl`, delete the lines, add a guard, move the parked tickets to `ready`, run | W1 lines 743-1046 | Yes |
| Ticket parked at its pass limit | `werk ticket move v0/NN ready --reason "…"` | W2 line 1291 | - |
| Idle loop process stays alive | `werk run v0 --stop`, then `werk run v0` | W2 lines 1258-1291 | Not checked |
| Host `WERK_*` variables reached the target | `env -u WERK_DEV -u WERK_ROLE -u WERK_CONVO werk run v0` | W2 line 2124 | Yes, for checks and ticket sessions (F7) |
| Bug that needs a restart while 3 tickets build | No action. Record it and wait for the idle state | W2 line 873 | - |

### 1.5 Limits that the earlier watchers had

- The user said: intervene little (W2 line 5).
- The user said: do not restart before a named change is in (F line 1314).
- A permission rule refused `rm -rf`. The watcher gave the command to the user (W2 line 2595).
- W1 refused to write a false "plan ok" event to correct a label (W1 line 1370).
- W2 made no card. It put fixes in the findings file.
- The harness stopped W2's background command at 2 hours. Its note said not to start it again at the longest limit. After that, W2 checked only when the user wrote (W2 line 1592).

W1 edited `board.jsonl` and `src/board.ts` during the run and reported it in the morning.

### 1.6 Where they wrote findings

- W1: in the chat only. Six gaps, then fixes and cards (W1 lines 1427, 1522).
- W2: `.context/run-7-findings.md`, entries F1 to F11. Each has: When, What, Evidence, Impact, Fix made, Fix to make.
- W2 sent an iMessage for a blocking event. The method is in `~/.claude/projects/-Users-eryk-napierala-Projects-werk/memory/reference_phone_alerts.md`. The user confirmed it on 17 Dec.

### 1.7 Not found

- No watcher for runs 1 to 6. The keyword search found none.
- No earlier watcher handled Mac sleep. No transcript has `caffeinate`.
- No earlier watcher handled a usage limit.
- No written rule for what a watcher may not do. Section 1.5 is all that exists.

Run 7 numbers, for the plan: the plan took 16 minutes. The build loop ended after approximately 12 hours, with one restart. The last held-out run took approximately 100 more minutes. Run 7 cost $425 before that last run. **The run can be unfinished in the morning.**

## 2. Check the state and intervene

Run all commands from `/Users/eryk.napierala/conductor/workspaces/werk/iqaluit`.

### 2.1 State

```bash
pgrep -fl "cli.ts (plan|run) v0"                       # is a plan or run process alive
werk ticket list --run v0                              # tickets per column
tail -n 8 .werk/board.jsonl | cut -c1-400              # last events
tail -n 20 .werk/board-spawn/build-v0.out              # Build button output
tail -n 20 .werk/board-spawn/build-v0.err
ls -lt .werk/runs | head                               # newest build folders
ls -lt .werk/plans/v0/*/                               # plan writer logs
werk fails                                             # failed passes by cause
cat .werk/connection.json                              # provider status, written by the server
pmset -g batt
```

The live log of a ticket session is in the `log` field of its `ticket.build.started` event.

### 2.2 Watch script

The script ends by itself. Run it as a background command with `timeout` 7200000. Give it at most 6000 seconds, so the harness does not stop it. Start it again after each end.

Save it to `/tmp/werk-watch/watch.sh`.

```bash
#!/bin/bash
# usage: watch.sh <max-seconds>
R=/Users/eryk.napierala/conductor/workspaces/werk/iqaluit; W=$R/.werk; RUN=v0
S=${STATE:-/tmp/werk-watch/from}; mkdir -p "$(dirname "$S")"
from=$(cat "$S" 2>/dev/null || echo 0)
end=$(( $(date +%s) + ${1:-3000} ))
say() { wc -l < "$W/board.jsonl" | tr -d ' ' > "$S"; echo "$1"; exit 0; }
alive() { pgrep -f "cli.ts (plan|run) $RUN" >/dev/null; }
while [ "$(date +%s)" -lt "$end" ]; do
  ev=$(FROM=$from BOARD=$W/board.jsonl bun -e '
    const n={}, c={}, out=[];
    require("fs").readFileSync(process.env.BOARD,"utf8").trim().split("\n").forEach((l,i)=>{
      let e; try { e=JSON.parse(l) } catch { return }
      const p=e.payload??{}, fresh=i>=+process.env.FROM;
      const say=(s)=>{ if(fresh) out.push(s) };
      if(["plan.ended","run.ended","build.ended","gate.waiting"].includes(e.type)) say(e.type+" "+JSON.stringify(p).slice(0,300));
      if(e.type==="ticket.moved"&&p.to==="blocked"&&p.check==="stuck") say("PARKED "+p.id+" "+String(p.reason).slice(0,200));
      if(e.type==="ticket.pass"&&!p.green&&!p.free){ n[p.id]=(n[p.id]??0)+1; if(n[p.id]>=4) say("LOOP? "+p.id+" charged red passes: "+n[p.id]) }
      if(e.type==="ticket.cause"){ const k=p.id+" "+p.cause; c[k]=(c[k]??0)+1; if(c[k]>=3) say("LOOP? same cause "+c[k]+" times: "+k) }
    });
    console.log(out.join("\n"))')
  [ -n "$ev" ] && say "$ev"
  alive || { sleep 20; alive || say "NO PLAN OR RUN PROCESS"; }
  [ -z "$(find "$W/board.jsonl" "$W/pipeline.jsonl" "$W/runs" "$W/plans" "$W/heldout" -type f -mmin -15 2>/dev/null | head -1)" ] && say "STALL: no log write for 15 min"
  curl -s -m 10 -o /dev/null http://localhost:4000/ || say "SERVER DOWN"
  pmset -g batt | grep -q "AC Power" || say "ON BATTERY"
  sleep 60
done
echo HEARTBEAT
```

`NO PLAN OR RUN PROCESS` is correct at the end of a run. Read the last events first.

### 2.3 Intervene

Do the least action that works. Write a findings entry for each one.

| Condition | Action |
| --- | --- |
| Plan ended not ok | Read `plan.ended` `detail` and `build-v0.err`. Then start plan and run again (below). |
| Run process gone, tickets not done | `werk run v0` |
| Run process alive, no log write, no CPU | `werk run v0 --stop`, then `werk run v0` |
| Ticket parked, cause is outside the ticket | Fix the cause. Then `werk ticket move v0/NN ready --reason "…"` |
| Ticket parked, cause is its code | Leave it. The other tickets continue. Record it. |
| Provider limit or errors in many sessions | `werk run v0 --stop`. Start again after the limit resets. |
| `gate.waiting` G2 | Stop. Report. The user decides. |

Restart commands, clean of chat variables:

```bash
# run only (starts detached and returns)
env -u WERK_ROLE -u WERK_CONVO -u WERK_DEV werk run v0

# plan and run, detached, with longer writer limits
nohup env -u WERK_ROLE -u WERK_CONVO -u WERK_DEV sh -c 'bun src/cli.ts plan v0 --silence 300 --timeout 900 && bun src/cli.ts run v0 --wait' > /tmp/werk-watch/build.log 2>&1 &
disown
```

Facts from the current code:

- `werk run v0 --stop` stops the Build button process group or the `werk run` process. It returns unfinished tickets to `ready`.
- A live loop reads the board again at each step. It takes up a ticket that you move to `ready`.
- A move to `ready` of a parked ticket gives a new budget.
- The server does not restart a dead Build button run by itself. It checks for dead builds when it starts, and when a single-ticket build that it started exits.
- The default pass limit is 10. Up to 3 tickets build at once.
- `werk run` accepts `--budget <usd>`. The Build button sends none.

### 2.4 Do not do these things

These are proposed limits. They follow section 1.5 and the current rules.

- Do not run `werk gate v0 approve`, `werk accept`, `werk discard`, `werk remove` or `werk restart`.
- Do not change a decided card during the run. A change blocks each open ticket that cites it (`#plan-ticket-watch`).
- Do not edit `board.jsonl` or `src/` without the user's approval. Copy a file before you change it.
- Do not use `pkill`. Old processes from an earlier build exist (29718, 43123). They are not part of this run.
- Do not delete files.

## 3. What can stop the watcher or the run

### 3.1 Mac sleep

Verified at 04:56: `sleep 1` minute, `displaysleep 2`, on battery, 68%.
Verified at 05:02: on AC power, charging. `caffeinate -is` (pid 45267) and Amphetamine hold the system awake.

- `caffeinate` 45267 runs inside a Claude Code background shell. That shell has a time limit of at most 2 hours, so it stops it.
- The end time of the Amphetamine session is not known.
- Fix, in your own terminal: `caffeinate -is -w 45145`. It ends when the run ends. Start a new one after a restart.
- `-s` works only on AC power. Keep the charger connected.
- Not verified: the result of a closed lid. Keep the lid open.

### 3.2 Harness time limit

Verified in the tool description and in W2 and F: a background command stops after 30 minutes by default, and after 2 hours at most. Use the bounded script in 2.2.

### 3.3 Chat variables

Verified: a shell of the assistant tab has `WERK_ROLE=assistant`, `WERK_CONVO=assistant`, `WERK_DEV=1`.
Verified in `src/log.ts`: a process with `WERK_ROLE=assistant` cannot write the map log. `plan` and `run` propose cards into that log. A `run` that such a shell starts can fail at that point. Not tested.

### 3.4 Server reload, restart and code edits

Verified in `src/board-routes.ts`:

- The build is a detached process group. Its output goes to files. A server reload or restart does not stop it.
- The `plan` process has its code already. The `run` process starts after the plan and loads the code that is on disk then.
- Each `werk` command from a pipeline agent runs the code that is on disk at that moment (`bin/werk`).
- A save under `src/` reloads the server. The merge loop keeps its old code.
- After a server restart, nothing writes `build.ended` for the old build.

Not verified: a server that stops for a long time. The server writes `connection.json`. Without it, a build does not wait during an outage, so outage errors can count as failed passes.

### 3.5 Usage limits

- Verified: `src/` has no rule for a usage limit. The offline patterns cover network errors, 5xx and "overloaded" only.
- Verified: the search of `.werk/runs` found no rate limit status other than `allowed` and `allowed_warning`.
- From the code, not tested: a limit error ends the builder session, and the checks still run. Red checks then count against the ticket. Many tickets can park in a short time.
- The watcher uses the same account. A limit can stop the watcher too. The run does not need the watcher.

### 3.6 Where the watcher runs

- Recommended: a separate `claude` session in a terminal, in this folder. A server restart does not stop it, and it has no assistant role.
- A chat tab in werk is a child of the server. A server restart can stop it (not verified).
- A werk chat tab that is idle and parked for 30 minutes is stopped, unless it has a background task (verified in `src/convo-manager.ts`).
- A background subagent of a chat session depends on that session. Not verified: that it wakes on its own background commands, or that the parked-tab rule counts it.

### 3.7 Permission prompts

- Your global setting is `defaultMode: auto`. The project allows `werk *` and asks for `werk accept`, `remove` and `restore`.
- Verified in W2: auto mode refused one `rm -rf`. A refused or waiting prompt stops the watcher's step, not the run.
- Pipeline sessions do not wait for you. A classifier answers each ask.

### 3.8 Other

- Disk: 236 GB free. `.werk/runs` uses 2.6 GB. The fault that filled the disk in run 7 (F10) is fixed.
- Load: other test runs and builds on this Mac slow the pipeline. A new build waits for a quiet machine.
