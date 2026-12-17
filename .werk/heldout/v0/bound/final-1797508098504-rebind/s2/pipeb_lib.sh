# Shared fixture of the pipeb steps (source it after nothing else: `. "$(dirname "$0")/pipeb_lib.sh"`).
# A run project: the base project, a decided card `app` under `what`, a target git repository, ticket files,
# a fake-agent script keyed by role, and helpers that read the board, the launch records and the target history.
. "$(dirname "$0")/lib.sh"

# pb_init: copies the base into $SCRATCH/proj, puts a `werk` shim and the fake `claude` first on PATH, sets the run environment.
pb_init() {
  SUB=${1:-app}; PB_CITES=${2:-$SUB}
  newproj proj; PROJ=$SCRATCH/proj
  mkdir -p "$SCRATCH/bin" "$SCRATCH/ports"
  printf '#!/bin/sh\nexec bun "%s" "$@"\n' "$CLI" >"$SCRATCH/bin/werk"; chmod +x "$SCRATCH/bin/werk"
  export PATH="$SCRATCH/bin:$FAKE_BIN:$PATH"
  export WERK_FAKE_SCRIPT="$SCRATCH/script.json"
  export WERK_TREE_PORT_FIRST=$WERK_PORT_FIRST WERK_TREE_PORT_LAST=$WERK_PORT_LAST WERK_TREE_PORT_SIZE=10 WERK_TREE_PORTS_DIR="$SCRATCH/ports"
  export WERK_MACHINE_LOAD=0 WERK_PROBE_URL=off
  cd "$PROJ"
  TICKETS="$PROJ/.werk/plan/$SUB/tickets"; mkdir -p "$TICKETS"
  printf '## User stories\n\n1. As a person, I want it.\n' >"$PROJ/.werk/plan/$SUB/spec.md"
  ok add "$SUB" --title "${PB_TITLE:-The subtree $SUB exists}" --why "The product needs it." --parent what --status open --who me
  ok accept "$SUB" --actor you
  ok kill "$SUB" --form revisit --text "revisit at any time"
  ok status "$SUB" decided --actor you
}

# pb_card <id> <title> [parent]: a second decided card, under the subtree card by default.
pb_card() {
  ok add "$1" --title "$2" --why "It matters." --parent "${3:-$SUB}" --status open --who me
  ok accept "$1" --actor you
  ok kill "$1" --form revisit --text "revisit at any time"
  ok status "$1" decided --actor you
}

# pb_target <name>=<recipe> ...: a target repository on main with a Makefile of those targets, set as the project's target.
pb_target() {
  TARGET="$SCRATCH/target"; mkdir -p "$TARGET"
  git -C "$TARGET" init -q -b main
  : >"$TARGET/Makefile"
  for t in "$@"; do printf '%s:\n\t@%s\n\n' "${t%%=*}" "${t#*=}" >>"$TARGET/Makefile"; done
  printf 'target\n' >"$TARGET/README"
  tg add -A; tg commit -q -m start
}
tg() { git -C "$TARGET" -c user.name=t -c user.email=t@t "$@"; }
pb_set_target() { ok target "$TARGET"; }

# pb_ticket <file> <title> <touches> <blocked_by> [cites] [check...]: writes a ticket file (the format that the product reads).
pb_ticket() {
  f=$1; title=$2; touches=$3; blocked=$4; cites=$5; shift 5
  [ $# -gt 0 ] || set -- test
  {
    printf 'title: %s\ncites: %s\nblocked_by: %s\nstories: 1\ntouches: %s\n\n## What to build\n\n%s\n\n## Acceptance criteria\n\n- [ ] %s works.\n\n## Checks\n\n' "$title" "$cites" "$blocked" "$touches" "${PB_WHAT:-Build $title.}" "$title"
    for c in "$@"; do printf -- '- `make %s`\n' "$c"; done
  } >"$TICKETS/$f"
}

# Script building. A script is a JSON file; reply pieces are JSON step objects.
# pb_result [usd]: a result step.  pb_edit <path> <content>: an edit step.  pb_say <text>: a text block.  pb_run <shell>: a run step.  pb_wait <ms>.
pb_result() { printf '{"event":{"type":"result","subtype":"success","is_error":false,"total_cost_usd":%s,"duration_ms":10}}' "${1:-0.25}"; }
pb_edit() { jq -nc --arg p "$1" --arg c "$2" '{edit:{path:$p,content:$c}}'; }
pb_say() { jq -nc --arg t "$1" '{event:{type:"assistant",message:{id:"m1",content:[{type:"text",text:$t}]}}}'; }
pb_run() { jq -nc --arg c "$1" '{run:$c}'; }
pb_wait() { printf '{"wait":%s}' "$1"; }
# pb_reply <step>...: one reply, a JSON list of steps.
pb_reply() { printf '['; sep=; for s in "$@"; do printf '%s%s' "$sep" "$s"; sep=,; done; printf ']'; }
# pb_role <role> <reply>...: "role":{"replies":[...]}
pb_role() { r=$1; shift; printf '"%s":{"replies":[' "$r"; sep=; for x in "$@"; do printf '%s%s' "$sep" "$x"; sep=,; done; printf ']}'; }
# verdict lines of a grader: pb_verdict <item> <score> [extra json fields]
pb_verdict() { jq -nc --arg i "$1" --argjson s "$2" '{item:$i,score:$s,gap:(if $s<3 then "a gap" else "" end)}'; }
pb_grade_pass() { pb_reply "$(pb_say "$(pb_verdict criterion-1 5; for c in $(echo "$PB_CITES" | tr ',' ' '); do pb_verdict "card:$c" 5; done; pb_verdict scope 5)")" "$(pb_result 0.1)"; }
pb_quiet() { pb_reply "$(pb_say 'Nothing to report.')" "$(pb_result 0.1)"; }
# pb_many <reply> <n>: n copies of a reply, as arguments joined by commas.
pb_join() { out=; for x in "$@"; do out="$out${out:+,}$x"; done; printf '%s' "$out"; }
pb_many() { out=; i=0; while [ $i -lt $2 ]; do out="$out${out:+,}$1"; i=$((i + 1)); done; printf '%s' "$out"; }
# pb_join <reply>...: replies joined by commas.  pb_script <joined builder replies>: writes the script with builder replies given as arguments, a passing grader, and quiet reviewers.
# Extra roles go through PB_EXTRA_ROLES (a comma-led string of "role":{...} members).
pb_script() {
  {
    printf '{"roles":{'
    printf '"builder":{"replies":[%s]}' "$1"
    printf ',"grader":{"replies":[%s]}' "$(pb_many "$(pb_grade_pass)" 30)"
    if [ -n "$PB_REVIEWER1" ]; then printf ',"reviewer":{"replies":[%s,%s]}' "$PB_REVIEWER1" "$(pb_many "$(pb_quiet)" 30)"
    else printf ',"reviewer":{"replies":[%s]}' "$(pb_many "$(pb_quiet)" 30)"; fi
    printf ',"visual-judge":{"replies":[%s]}' "$(pb_many "$(pb_quiet)" 30)"
    printf '%s' "$PB_EXTRA_ROLES"
    printf '}}'
  } >"$WERK_FAKE_SCRIPT"
  jq -e . "$WERK_FAKE_SCRIPT" >/dev/null || fail "script is not valid JSON"
}

# Board reads over HTTP: PB_URL from the lock of the core. pb_board prints the board JSON.
pb_url() { [ -f "$PROJ/.werk/core.json" ] || fail "no core lock"; echo "http://127.0.0.1:$(sed -E 's/.*"port":([0-9]+).*/\1/' "$PROJ/.werk/core.json")"; }
pb_api() { body=${2:-'{}'}; curl -s -X POST -H 'content-type: application/json' -d "$body" "$(pb_url)/api/$1" | jq -c '.result // .'; }
pb_board() { pb_api board.list; }
# pb_col <ticket id>: the column of a ticket.
pb_col() { pb_board | jq -r --arg id "$1" '.tickets[]|select(.id==$id)|.column'; }
# pb_until <what> <timeout s> <command...>: polls (a user watching the board) until the command succeeds.
pb_until() {
  what=$1; secs=$2; shift 2; n=0
  while ! "$@" >/dev/null 2>&1; do
    n=$((n + 1)); [ $n -le $((secs * 10)) ] || fail "timed out waiting for $what"; sleep 0.1
  done
}
# Launch records of the fake agent: one JSON object a line.
pb_records() { cat "$WERK_FAKE_SCRIPT.launches.jsonl" 2>/dev/null; }
# pb_prompts <role>: the prompt texts of the launches of a role, one JSON string a line.
pb_prompts() { pb_records | jq -c --arg r "$1" 'select(.kind=="message" and .role==$r)|.text'; }
pb_mainlog() { tg log --first-parent --format=%s main; }

# pb_builder_script <shell text>: writes $SCRATCH/b.sh, which every builder launch runs in its worktree (the agent's own environment holds WERK_SESSION).
# The script gets T (the ticket word, e.g. app-01) and P (the pass number). G is the folder of the gate files.
pb_builder_script() {
  G="$SCRATCH/gates"; mkdir -p "$G"
  {
    printf 'X="%s"\nG="%s"\nS="$WERK_SESSION"\nT=$(echo "$S" | cut -d. -f3)\nP=$(echo "$S" | sed -E "s/.*\\.p([0-9]+)$/\\1/")\n' "$SCRATCH" "$G"
    printf 'gate() { while [ ! -f "$G/$1" ]; do sleep 0.1; done; }\n'
    printf '%s\n' "$1"
  } >"$SCRATCH/b.sh"
}
# pb_builders <n>: a script whose builder replies (n of them) run b.sh and end the turn.
pb_builders() { pb_script "$(pb_many "$(pb_reply "$(pb_run "sh $SCRATCH/b.sh")" "$(pb_result 0.25)")" "${1:-12}")"; }
# pb_open <file>: lets a gate go.
pb_open() { : >"$G/$1"; }
# pb_ended: succeeds when the first run has ended.
pb_ended() { pb_board | jq -e '.runs[0].endedAt != null' >/dev/null; }

# Held-out helpers. pb_author <step text with newlines> [cards]: a step-author reply that writes one step.
pb_author_reply() { pb_reply "$(pb_say "$1
Cards: ${2:-$PB_CITES}")" "$(pb_result 0.1)"; }
# pb_bound_reply <id> <check shell> [<id> <check shell>]...: a binder reply that writes setup.sh, run.sh and one <id>.check.sh for each step (the test copies the base
# and runs the check shell in the copy) and reports each step as bound.
pb_bound_reply() {
  parts="$(pb_edit held-out/setup.sh "${PB_SETUP:-mkdir -p \"\$WERK_HELD_BASE/project\"
git -C \"\$WERK_HELD_BASE/project\" init -q
}"),$(pb_edit held-out/run.sh 'sh "$(dirname "$0")/$1.check.sh"
')"
  report=
  while [ $# -ge 2 ]; do
    id=$1; look=$2; shift 2
    parts="$parts,$(pb_edit "held-out/$id.check.sh" "work=\$(mktemp -d)
cp -R \"\$WERK_HELD_BASE\" \"\$work/copy\"
test -d \"\$work/copy/project/.git\" || { echo \"the copy has no repository\"; exit 2; }
$look
")"
    report="$report$(printf '{"step":"%s","status":"bound","note":"n"}' "$id")
"
  done
  printf '[%s,%s,%s]' "$parts" "$(pb_say "$report")" "$(pb_result 0.2)"
}
# pb_held [ticket]: the held lines of a ticket on the board.
pb_held() { pb_board | jq -c --arg id "${1:-app/01}" '[.tickets[]|select(.id==$id)|.held//[]|.[]|[.step,.result]]'; }
pb_waitfor() { what=$1; shift; n=0; while ! "$@" >/dev/null 2>&1; do n=$((n + 1)); [ $n -le ${PB_WAIT:-900} ] || fail "timed out: $what ($(pb_board | jq -c '[.tickets[]|[.id,.column,.passes]]'))"; sleep 0.1; done; }
pb_launches() { pb_records | jq -c --arg r "$1" 'select(.kind=="launch" and .role==$r)' | wc -l | tr -d ' '; }

# pb_post <op> <json>: a write call over HTTP with the token of the served page (what a page does).
pb_post() {
  u=$(pb_url); tok=$(curl -s "$u/" | sed -n 's/.*<meta name="werk-token" content="\([A-Za-z0-9]*\)".*/\1/p')
  curl -s -X POST -H 'content-type: application/json' -H "x-werk-token: $tok" -d "$2" "$u/api/$1" | jq -c '.result // .'
}
