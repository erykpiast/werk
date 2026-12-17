# Helpers of the steps of v0/20: build rules in a copy of the base, a one-reply script, and the launch record of the chat agent.
. "$(dirname "$0")/chat_lib.sh"
SHIPPED_TEXT="$ROOT/core/program/agents/instructions.md"
# rule <id> <title> <parent>: a decided card with its four facts.
rule() {
  ok add "$1" --title "$2" --why "A reason for $1." --parent "$3" --who me --unchallenged "no other way was weighed"
  ok accept "$1" --actor you
  ok kill "$1" --form revisit --text "revisit at any time"
  ok status "$1" decided
}
# one_reply_script [extra steps json]: the script of one chat reply, in $SCRATCH/script.json.
one_reply_script() {
  printf '{"roles":{"chat":{"replies":[[%s{"event":{"type":"system","subtype":"init","session_id":"s20"}},{"event":{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"ok"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}]]}}}' "$1" >"$SCRATCH/script.json"
  use_script "$SCRATCH/script.json"
}
# send_hello: opens the chat on the home card, sends a message, waits for the end of the turn.
send_hello() {
  r=$(ctl send "$PORT" "hello" what); case $r in 200*) ;; *) fail "send: $r";; esac
  ctl wait "$PORT" 1 || fail "the turn did not end"
}
# flag_of <flag>: the value after a flag in the args of the first launch record.
flag_of() { bun -e 'const l=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)).find(r=>r.kind==="launch");const a=l.args;const i=a.indexOf(process.argv[2]);process.stdout.write(i<0?"":a[i+1])' "$SCRIPT.launches.jsonl" "$1" 2>/dev/null; }
has_flag() { bun -e 'const l=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)).find(r=>r.kind==="launch");process.exit(l.args.includes(process.argv[2])?0:1)' "$SCRIPT.launches.jsonl" "$1" 2>/dev/null; }
