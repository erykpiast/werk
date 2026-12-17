#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
printf '{"roles":{"chat":{"replies":[[{"event":{"type":"system","subtype":"init","session_id":"s"}},{"event":{"type":"result","subtype":"success"}}]]}}}' >"$SCRATCH/script.json"
use_script "$SCRATCH/script.json"
mkdir -p .werk/chat/a
LINE='{"speaker":"person","at":"2026-01-01T00:00:00Z","session":"s","kind":"spoken","text":"DECOY-SECRET"}'
echo "$LINE" > .werk/chat/a/b.jsonl
echo "$LINE" > '.werk/chat/..x...jsonl'
echo "$LINE" > .werk/chat/.hidden.jsonl
echo "$LINE" > .werk/decoy.jsonl
serve_bg "$SCRATCH/s1.log"
check() { # check <label> <response>
  echo "$1 -> $2"
  case $2 in 400*) ;; *) fail "$1: not refused with a 400";; esac
  case $2 in *'"ok":false'*'"code":"bad-request"'*) ;; *) fail "$1: no bad-request refusal";; esac
  case $2 in *DECOY-SECRET*) fail "$1: the response holds the decoy file";; esac
  case $2 in *'conversation name'*) ;; *) fail "$1: the refusal does not speak of the conversation name";; esac
}
check "read a/b" "$(ctl post "$PORT" chat.read '{"conversation":"a/b"}')"
check "read ..x.." "$(ctl post "$PORT" chat.read '{"conversation":"..x.."}')"
check "read ../decoy" "$(ctl post "$PORT" chat.read '{"conversation":"../decoy"}')"
check "send .hidden" "$(ctl post "$PORT" chat.send '{"conversation":".hidden","message":"hello"}')"
check "send a/b" "$(ctl post "$PORT" chat.send '{"conversation":"a/b","message":"hello"}')"
sleep 1
[ ! -f "$SCRIPT.launches.jsonl" ] || fail "an agent started: $(cat "$SCRIPT.launches.jsonl" | cut -c1-200)"
[ ! -d "$SCRIPT.claims" ] || fail "an agent claimed a launch"
echo "no agent started"
# a good name still works (the refusal is about the name)
r=$(ctl read "$PORT" chat); case $r in 200*) ;; *) fail "a plain name is refused: $r";; esac
echo PASS
