#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
reply() { # reply <session> <text>
  printf '[{"event":{"type":"system","subtype":"init","session_id":"%s"}},{"event":{"type":"assistant","message":{"id":"m","content":[{"type":"text","text":"%s"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}]' "$1" "$2"
}
printf '{"roles":{"chat":{"replies":[%s,%s,%s]}}}' "$(reply sess-1 one)" "$(reply sess-1 two)" "$(reply sess-2 three)" >"$SCRATCH/script.json"
use_script "$SCRATCH/script.json"
sessfile=.werk/chat/chat.session
# first message
serve_bg "$SCRATCH/s1.log"
r=$(ctl send "$PORT" "first"); case $r in 200*) ;; *) fail "send 1: $r";; esac
ctl wait "$PORT" 1 || fail "turn 1 did not end"
[ "$(cat $sessfile)" = "sess-1" ] || fail "stored session is not sess-1: $(cat $sessfile 2>&1)"
# restart, same flags
stop_serve
serve_bg "$SCRATCH/s2.log"
r=$(ctl send "$PORT" "second"); case $r in 200*) ;; *) fail "send 2: $r";; esac
ctl wait "$PORT" 2 || fail "turn 2 did not end"
recs=$(records)
l2=$(resume_of "$recs" 1)
echo "launch 2 resume: $l2"
[ "$l2" = "sess-1" ] || fail "the second agent did not start with --resume sess-1 (got $l2)"
# lines of the second message carry sess-1
bun -e 'const ls=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x));
const n=ls.filter(l=>l.kind==="spoken"&&(l.text==="second"||l.text==="two"));
console.log(JSON.stringify(n.map(l=>[l.text,l.session])));
if(n.length!==2||n.some(l=>l.session!=="sess-1")){console.log("FAIL: new lines do not carry sess-1");process.exit(1)}' .werk/chat/chat.jsonl 2>/dev/null || fail "session of the new lines after restart"
# restart with the fresh flag
stop_serve
serve_bg "$SCRATCH/s3.log" --fresh
r=$(ctl send "$PORT" "third"); case $r in 200*) ;; *) fail "send 3: $r";; esac
ctl wait "$PORT" 3 || fail "turn 3 did not end"
recs=$(records)
l3=$(resume_of "$recs" 2)
echo "launch 3 resume: $l3"
[ "$l3" = "none" ] || fail "the fresh agent did not start a new session (resume=$l3)"
bun -e 'const ls=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x));
const n=ls.filter(l=>l.kind==="spoken"&&(l.text==="third"||l.text==="three"));
console.log(JSON.stringify(n.map(l=>[l.text,l.session])));
if(n.length!==2||n.some(l=>l.session!=="sess-2")){console.log("FAIL: new lines do not carry sess-2");process.exit(1)}' .werk/chat/chat.jsonl 2>/dev/null || fail "session of the new lines after fresh"
echo PASS
