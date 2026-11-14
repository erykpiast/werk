#!/bin/sh
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
pid=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' .werk/serve.lock)
kill -9 "$SPID"
sleep 1
if kill -0 "$pid" 2>/dev/null; then fail "server process $pid still alive 1 s after the parent died"; fi
start_serve "$TMP/log2"
wait_port "$TMP/log2" || fail "new server did not listen"
grep -qi "another werk server" "$TMP/log2" && fail "refused because of a lock"
exit 0
