#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
cat >"$SCRATCH/script.json" <<'JSON'
{"roles":{"chat":{"replies":[
 [{"event":{"type":"system","subtype":"init","session_id":"sess-1"}},{"event":{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"one"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}],
 [{"stderr":"No conversation found with session id: sess-1"},{"crash":1}],
 [{"wait":2500},{"event":{"type":"system","subtype":"init","session_id":"sess-2"}},
  {"event":{"type":"stream_event","event":{"type":"message_start","message":{"id":"b"}}}},
  {"event":{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text"}}}},
  {"event":{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"fresh reply"}}}},
  {"event":{"type":"assistant","message":{"id":"b","content":[{"type":"text","text":"fresh reply"}]}}},
  {"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}]
]}}}
JSON
use_script "$SCRATCH/script.json"
serve_bg "$SCRATCH/s1.log"
r=$(ctl send "$PORT" "first"); case $r in 200*) ;; *) fail "send 1: $r";; esac
ctl wait "$PORT" 1 || fail "turn 1 did not end"
[ "$(cat .werk/chat/chat.session)" = "sess-1" ] || fail "no stored sess-1"
stop_serve
serve_bg "$SCRATCH/s2.log"
ctl sse "$PORT" "$SCRATCH/sse.txt" & SSEPID=$!; PIDS="$PIDS $SSEPID"
sleep 0.5
r=$(ctl send "$PORT" "Check the plan"); case $r in 200*) ;; *) fail "send 2: $r";; esac
# the stored session is cleared while the new agent has not named its session (it waits 2.5 s)
i=0; while [ "$(jsq "$(records)" 'x.filter(r=>r.kind==="launch").length')" -lt 3 ] 2>/dev/null; do i=$((i+1)); [ $i -lt 150 ] || fail "no third launch"; sleep 0.1; done
if [ -f .werk/chat/chat.session ]; then fail "the stored session was not cleared: $(cat .werk/chat/chat.session)"; fi
echo "stored session file is gone while the new agent starts"
ctl wait "$PORT" 2 || fail "turn 2 did not end"
recs=$(records)
echo "resume of launches: $(resume_of "$recs" 0) $(resume_of "$recs" 1) $(resume_of "$recs" 2)"
[ "$(resume_of "$recs" 1)" = "sess-1" ] || fail "launch 2 did not resume sess-1"
[ "$(resume_of "$recs" 2)" = "none" ] || fail "launch 3 is not a new session"
# the same message is sent again
n=$(jsq "$recs" 'x.filter(r=>r.kind==="message"&&r.text.includes("Check the plan")).length')
[ "$n" = "2" ] || fail "the message 'Check the plan' reached the agent $n times, not 2"
[ "$(cat .werk/chat/chat.session)" = "sess-2" ] || fail "stored session is not sess-2 after the reply"
sleep 0.3
grep -A1 '^event: chat' "$SCRATCH/sse.txt" | grep '^data:' | grep -q 'fresh reply' || fail "the reply of the new session did not stream on the event stream"
read=$(ctl read "$PORT" chat)
printf '%s' "$read" | grep -q '"text":"fresh reply"' || fail "chat.read lacks the reply of the new session"
printf '%s' "$read" | grep -q '"dead":null' || fail "conversation is dead: $read"
echo PASS
