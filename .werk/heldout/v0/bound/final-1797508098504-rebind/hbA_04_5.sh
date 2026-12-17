#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
start_serve "$WORK" "$SCR/first.log"
PARENT=$SERVE_PID; CHILD=$CORE_PID; P=$PORT
[ "$(ps -o ppid= -p $CHILD | tr -d ' ')" = "$PARENT" ] || fail "the server is not a child of the serve command"
kill -KILL $PARENT
n=0; while alive $CHILD && [ $n -lt 20 ]; do n=$((n + 1)); sleep 0.05; done
alive $CHILD && fail "the child process still runs one second after its parent was killed"
answers $P && fail "the server still answers on $P"
start_serve "$WORK" "$SCR/second.log"
grep -qi "another werk server" "$SCR/second.log" && fail "refused"
answers $PORT || fail "new server does not listen"
echo PASS
