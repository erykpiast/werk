#!/bin/sh
# 13.4: no signal without a write; unknown address answers 404; server output never shows the token.
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
tok=$(curl -s "http://127.0.0.1:$PORT/" | sed -n 's#.*<meta name="werk-token" content="\([^"]*\)".*#\1#p')
[ -n "$tok" ] || fail "no token in meta tag"
curl -sN "http://127.0.0.1:$PORT/api/live" >"$TMP/s1" 2>&1 &
PIDS="$PIDS $!"
i=0; while [ $i -lt 50 ]; do grep -q connected "$TMP/s1" 2>/dev/null && break; sleep 0.1; i=$((i+1)); done
grep -q connected "$TMP/s1" || fail "page did not connect"
sleep 3
grep -q 'event:' "$TMP/s1" && { cat "$TMP/s1"; fail "signal arrived with no write"; }
nf=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/no/such/address")
[ "$nf" = 404 ] || fail "unknown address got $nf, want 404"
grep -q "$tok" "$TMP/log" && fail "server output shows the token"
exit 0
