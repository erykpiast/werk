#!/bin/sh
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
out=$(werk serve --port 0 2>&1); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "second exit $rc, want 1"
echo "$out" | grep -q "$PORT" || fail "message lacks port $PORT"
pid=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' .werk/serve.lock)
[ -n "$pid" ] || fail "no pid in lock"
echo "$out" | grep -q "$pid" || fail "message lacks pid $pid"
curl -fsS "http://127.0.0.1:$PORT/api/status" >/dev/null || fail "first server does not answer"
