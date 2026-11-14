#!/bin/sh
# 13.2: a write to the test-only write route needs the token from the page's meta tag.
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
tok=$(curl -s "http://127.0.0.1:$PORT/" | sed -n 's#.*<meta name="werk-token" content="\([^"]*\)".*#\1#p')
[ -n "$tok" ] || fail "no token in meta tag"
no=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$PORT/api/test-write")
[ "$no" = 403 ] || fail "write without token got $no, want 403"
yes=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "x-werk-token: $tok" "http://127.0.0.1:$PORT/api/test-write")
[ "$yes" = 200 ] || fail "write with token got $yes, want 200"
