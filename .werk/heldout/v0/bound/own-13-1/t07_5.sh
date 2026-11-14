#!/bin/sh
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
MAIN="$TMP/p/server/cli/main.ts"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
a=$(curl -fsS "http://127.0.0.1:$PORT/api/status"); echo "$a"
echo "$a" | grep -q '"project":"p"' || fail "status lacks project name"
port1=$PORT
sed -i.bak 's/status: "ok"/status: "edited-by-test"/' server/routes/status.ts
grep -q edited-by-test server/routes/status.ts || fail "edit did not apply"
b=$(curl -fsS "http://127.0.0.1:$port1/api/status"); echo "$b"
echo "$b" | grep -q edited-by-test || fail "answer does not show the edit"
pa=$(echo "$a" | sed -n 's/.*"pid":\([0-9]*\).*/\1/p'); pb=$(echo "$b" | sed -n 's/.*"pid":\([0-9]*\).*/\1/p')
[ "$pa" = "$pb" ] || fail "pid changed $pa -> $pb"
