#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
start_serve "$WORK" "$SCR/first.log"
FIRST_SERVE=$SERVE_PID; FIRST_CORE=$CORE_PID; FIRST_PORT=$PORT
(cd "$WORK" && exec bun "$ROOT/core/program/src/cli.ts" serve >"$SCR/second.log" 2>&1) &
second=$!
PIDS="$PIDS $second"
wait_gone $second 100 || fail "the second serve did not exit in 10 seconds"
wait $second; rc=$?
cat "$SCR/second.log"
[ $rc -ne 0 ] || fail "the second serve exited 0"
grep -q "$FIRST_PORT" "$SCR/second.log" || fail "the message does not name the port $FIRST_PORT"
grep -q "$FIRST_CORE" "$SCR/second.log" || fail "the message does not name the process id $FIRST_CORE"
answers $FIRST_PORT || fail "the first server does not answer"
kill -INT $FIRST_SERVE
wait_gone $FIRST_SERVE 100 || fail "the first serve did not stop on an interrupt"
wait_gone $FIRST_CORE 50 || fail "the first server process did not stop"
start_serve "$WORK" "$SCR/third.log"
answers $PORT || fail "the new server does not listen"
echo PASS
