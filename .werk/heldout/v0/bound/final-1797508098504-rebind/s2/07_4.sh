#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
cat >"$SCRATCH/script.json" <<'JSON'
{"roles":{"chat":{"replies":[
 [{"event":{"type":"system","subtype":"init","session_id":"sess-1"}},{"event":{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"one"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}],
 [{"stderr":"Error: the backend is unavailable"},{"crash":1}],
 [{"stderr":"Error: the backend is unavailable"},{"crash":1}],
 [{"event":{"type":"system","subtype":"init","session_id":"sess-1"}},{"event":{"type":"assistant","message":{"id":"c","content":[{"type":"text","text":"back again"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}]
]}}}
JSON
use_script "$SCRATCH/script.json"
serve_bg "$SCRATCH/s1.log"
r=$(ctl send "$PORT" "first"); case $r in 200*) ;; *) fail "send 1: $r";; esac
ctl wait "$PORT" 1 || fail "turn 1 did not end"
[ "$(cat .werk/chat/chat.session)" = "sess-1" ] || fail "no stored sess-1"
stop_serve
serve_bg "$SCRATCH/s2.log"
r=$(ctl send "$PORT" "Check the plan"); case $r in 200*) ;; *) fail "send 2: $r";; esac
out=$(ctl wait "$PORT" 99); echo "wait: $out"
case $out in *'dead={"error"'*) ;; *) fail "the agent did not die with its error: $out";; esac
[ -f .werk/chat/chat.session ] || fail "the stored session was removed by another error"
[ "$(cat .werk/chat/chat.session)" = "sess-1" ] || fail "the stored session changed: $(cat .werk/chat/chat.session)"
echo "after the error the stored session is still sess-1"
stop_serve
serve_bg "$SCRATCH/s3.log"
r=$(ctl send "$PORT" "Check the plan again"); case $r in 200*) ;; *) fail "send 3: $r";; esac
ctl wait "$PORT" 2 || fail "turn after restart did not end"
recs=$(records)
last=$(jsq "$recs" 'x.filter(r=>r.kind==="launch").length-1')
echo "launch count index of last: $last; resume of it: $(resume_of "$recs" "$last")"
[ "$(resume_of "$recs" "$last")" = "sess-1" ] || fail "restart did not resume sess-1"
echo PASS
