#!/bin/sh
# 13.1: a request with Host evil.example is refused; a loopback Host is served.
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
bad=$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.example' "http://127.0.0.1:$PORT/")
[ "$bad" = 403 ] || fail "evil host got $bad, want 403"
bad2=$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.example' "http://127.0.0.1:$PORT/api/status")
[ "$bad2" = 403 ] || fail "evil host read of status got $bad2"
for h in "127.0.0.1:$PORT" "localhost:$PORT"; do
  ok=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $h" "http://127.0.0.1:$PORT/")
  [ "$ok" = 200 ] || fail "host $h got $ok, want 200"
done
