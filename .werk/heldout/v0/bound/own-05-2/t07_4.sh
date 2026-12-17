#!/bin/sh
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
pid=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' .werk/serve.lock)
kill -9 "$SPID" "$pid" 2>/dev/null
[ -f .werk/serve.lock ] || fail "lock was removed by the kill (cannot test takeover)"
start_serve "$TMP/log2"
wait_port "$TMP/log2" || fail "new server did not listen"
grep -qi "another werk server" "$TMP/log2" && fail "refused with running-server message"
curl -fsS "http://127.0.0.1:$PORT/api/status" >/dev/null || fail "new server does not answer"
