#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
start_serve "$WORK" "$SCR/first.log"
kill -KILL $CORE_PID $SERVE_PID
wait_gone $CORE_PID 30 || fail "the server did not die"
[ -f "$WORK/.werk/core.json" ] || fail "the lock is gone: the server cleaned up"
DEAD=$CORE_PID
grep -q "\"pid\":$DEAD" "$WORK/.werk/core.json" || fail "the lock does not name the dead process"
start_serve "$WORK" "$SCR/second.log"
grep -q "refus\|already" "$SCR/second.log" && fail "the start was refused: $(cat "$SCR/second.log")"
[ "$CORE_PID" != "$DEAD" ] || fail "lock still names the dead process"
answers $PORT || fail "the server does not listen on $PORT"
echo PASS
